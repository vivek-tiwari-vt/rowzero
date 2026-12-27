"""Repeated checks, the pick and `train_job` (spec 6.4). Everything that learns does so inside its fold."""

import asyncio
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import KFold, RepeatedKFold, RepeatedStratifiedKFold

from app.schemas.workshop import Exam, Family, Finding, Job, MadeUpReport, MapPoint, Score, Verdict
from app.services.gpu_client import GpuClient
from app.services.workshop import made_up
from app.services.workshop.clean import RARE_ROWS, clean, exam_copy
from app.services.workshop.exam import (
    answered,
    built_in_answers,
    fingerprint,
    macro_f1,
    sit,
    sitting,
    verdict,
)
from app.services.workshop.models import (
    NAME_FAMILIES,
    NUMBER_FAMILIES,
    READERS,
    SEED,
    UNUSUAL_FAMILIES,
    Blend,
    Model,
    Nvidia,
    Trained,
    engines_of,
    reader_name,
    timed_answers,
)
from app.services.workshop.pool import MAX_NAMES, Pool, Row, Task, prepare
from app.services.workspaces import Rejected

MIN_ROWS = 12
FOLDS = 5
ROUNDS = 2
SIMPLER_WITHIN = 1.0
MIN_GAIN = 2.0
MIN_CHECK_ROWS = 25
BLEND_OF = 3
ORDER: tuple[Family, ...] = (
    "nvidia_tabular",
    "stand_in",
    "logistic",
    "ridge",
    "random_forest",
    "extra_trees",
    "boosted_trees",
    "neighbours",
    "blend",
    "nearest_rows",
    "local_density",
    "isolation_forest",
)
Progress = Callable[[int, int, Family, Job], None]


@dataclass
class FamilyResult:
    family: Family
    without_made_up: Score
    with_made_up: Score | None
    engines: set[str] = field(default_factory=set)
    uses_made_up: bool = False

    @property
    def check(self) -> Score:
        return self.with_made_up if self.uses_made_up else self.without_made_up


@dataclass
class JobResult:
    """One job, trained and examined. `recipe` with `rows` and `answers` is enough for `fit_model`."""

    job: Job
    target: str
    rows: list[Row]
    answers: list[Any]
    findings: list[Finding]
    made_up: MadeUpReport | None
    map: list[MapPoint]
    families: list[FamilyResult]
    family: Family
    uses_made_up: bool
    check: Score
    training_rows: int
    recipe: dict[str, Any]
    model: Model
    exam: Exam | None
    exam_answers: list[Any]
    verdict: Verdict | None
    fingerprint: str


def summed(scores: list[float]) -> Score:
    low, high = np.percentile(scores, [10, 90])
    value = float(np.mean(scores))
    return Score(value=value, low=min(float(low), value), high=max(float(high), value))


def pick(families: list[FamilyResult]) -> FamilyResult:
    """Prefer simplicity within one point, but never let that put augmentation above a better real fit."""
    top = max(f.check.value for f in families)
    best_real = max(f.without_made_up.value for f in families)
    close = [
        f
        for f in families
        if f.check.value >= top - SIMPLER_WITHIN and (not f.uses_made_up or f.check.value > best_real)
    ]
    return min(close, key=lambda f: ORDER.index(f.family))


def helps_in_round(classes: list[str], truth: list, real: list, augmented: list, gains: list[float]) -> bool:
    """Paired out-of-fold answers from one round. Repeats never count as extra evidence."""
    if len(truth) < MIN_CHECK_ROWS or len(gains) != FOLDS:
        return False
    if sum(gain > 0 for gain in gains) <= FOLDS // 2 or np.mean(gains) < MIN_GAIN:
        return False
    if not classes:
        # A score clipped at zero can hide a large miss on a single order.
        return bool(np.abs(np.subtract(truth, augmented)).sum() < np.abs(np.subtract(truth, real)).sum())
    counts = Counter(truth)
    if any(counts[name] < RARE_ROWS for name in classes):
        return False

    def found(said: list) -> Counter:
        return Counter(t for t, s in zip(truth, said, strict=True) if t == s)

    # On identical test rows, fewer correct answers for a class means lower recall.
    return found(augmented) >= found(real)


def enlarged(
    task: Task, rows: list[dict], answers: list[Any], most: int, *, distinct: bool = True
) -> tuple[list, list]:
    """Real rows, then up to `most` made-up ones per problem, made from these rows only."""
    more, their_answers = made_up.make(
        task.kinds, rows, answers, task.numeric, exam_copy(task), most, distinct=distinct
    )
    return rows + more, answers + their_answers


async def build(family: Family, task: Task, gpu: GpuClient, rows: list[dict], answers: list[Any]) -> Model:
    if family in READERS:
        return Nvidia(gpu, task, rows, answers)
    return await asyncio.to_thread(Trained, family, task.trained_kinds, rows, answers, task.classes)


async def fit_model(task: Task, rows: list[Row], answers: list[Any], recipe: dict, gpu: GpuClient) -> Model:
    """The model a recipe names, fitted from its rows: the same rows and recipe give the same model.

    `task` takes the recipe's classes, so its answers are read in the order the model was trained with."""
    task.classes = recipe["classes"]
    real = [row.values for row in rows]
    if task.job == "new_kind":
        return await asyncio.to_thread(Trained, recipe["family"], task.trained_kinds, real, None, [])
    if recipe["made_up"]:
        most = recipe.get("most", made_up.most_per_problem(answers, task.numeric))
        real, answers = await asyncio.to_thread(
            enlarged, task, real, answers, most, distinct=recipe.get("distinct", False)
        )
    if recipe["family"] == "blend":
        return Blend([await build(family, task, gpu, real, answers) for family in recipe["members"]])
    return await build(recipe["family"], task, gpu, real, answers)


async def checked(
    task: Task,
    rows: list[dict],
    answers: list[Any],
    gpu: GpuClient,
    progress: Progress | None,
    most: int,
) -> tuple[list[FamilyResult], list[Family], dict[Family, list[float]]]:
    """Every family's repeated checks, the blend's members, and (for numbers) each family's misses.

    The model read over HTTP is named after the engine that answered all its checks, and left out when
    that engine changed."""
    if task.numeric:
        splitter = RepeatedKFold(n_splits=FOLDS, n_repeats=ROUNDS, random_state=SEED)
        folds = list(splitter.split(rows))
        first_round = FOLDS
        families = list(NUMBER_FAMILIES)
    else:
        first_round = max(2, min(FOLDS, min(Counter(answers).values())))
        splitter = RepeatedStratifiedKFold(n_splits=first_round, n_repeats=ROUNDS, random_state=SEED)
        folds = list(splitter.split(rows, answers))
        families = list(NAME_FAMILIES)
    plan = [(family, len(folds)) for family in families] + [("nvidia_tabular", first_round)]
    # A live reading model has no made-up rows for "how much", so none are tried on it.
    real_only = {"nvidia_tabular"} if task.job == "amount" else set()
    total = sum(count * (2 if most and family not in real_only else 1) for family, count in plan)
    done = 0
    engines: set[str] = set()
    out: dict[tuple[Family, bool], list[np.ndarray]] = {}
    scores: dict[tuple[Family, bool], list[float]] = {}
    misses: dict[tuple[Family, bool], list[float]] = {}

    def judge(variant: tuple[Family, bool], fold: int, said: np.ndarray) -> None:
        train, test = folds[fold]
        truth = [answers[i] for i in test]
        out.setdefault(variant, []).append(said)
        if task.numeric:
            wrong = np.array(truth, dtype=float) - said
            usual = np.abs(np.array(truth) - np.median([answers[i] for i in train])).mean()
            score = max(0.0, 100 * (1 - np.abs(wrong).mean() / usual)) if usual else 0.0
            misses.setdefault(variant, []).extend(wrong.tolist())
        else:
            score = macro_f1(truth, answered(task, said))
        scores.setdefault(variant, []).append(score)

    for fold, (train, test) in enumerate(folds):
        learn = [rows[i] for i in train]
        learned = [answers[i] for i in train]
        ask = [rows[i] for i in test]
        batches = {False: (learn, learned)}
        if most:
            batches[True] = await asyncio.to_thread(enlarged, task, learn, learned, most)
        for family, count in plan:
            if fold >= count:
                continue
            for with_made_up, batch in batches.items():
                if with_made_up and family in real_only:
                    continue
                model = await build(family, task, gpu, *batch)
                judge((family, with_made_up), fold, await model.answers(ask))
                engines |= engines_of(model)
                done += 1
                if progress:
                    progress(done, total, family, task.job)

    def result(family: Family) -> FamilyResult:
        baseline = scores[family, False]
        extra = scores.get((family, True))
        result = FamilyResult(family, summed(baseline), summed(extra) if extra else None)
        if not extra:
            return result
        for start in range(0, len(extra), first_round):
            batch = slice(start, start + first_round)
            truth = [answers[i] for _, test in folds[batch] for i in test]
            real, augmented = (
                answered(task, np.concatenate(out[family, made][batch])) for made in (False, True)
            )
            gains = [a - b for a, b in zip(extra[batch], baseline[batch], strict=True)]
            if not helps_in_round(task.classes, truth, real, augmented, gains):
                return result
        result.uses_made_up = True
        return result

    name = reader_name(engines)
    results = [result(family) for family, _ in plan if family != "nvidia_tabular" or name]
    used = {r.family: r.uses_made_up for r in results}
    members: list[Family] = []
    if not task.numeric:
        leaders = sorted(results, key=lambda r: (-r.check.value, ORDER.index(r.family)))[:BLEND_OF]
        members = [r.family for r in leaders]
        for made in (False, True) if most else (False,):
            for fold in range(min(len(out[family, made]) for family in members)):
                judge(("blend", made), fold, np.mean([out[family, made][fold] for family in members], axis=0))
        results.append(result("blend"))
    chosen_misses = {f: values for (f, made), values in misses.items() if f in used and made == used[f]}

    def named(family: Family) -> Family:
        return name if family == "nvidia_tabular" and name else family

    for found in results:
        if found.family == "nvidia_tabular" or (found.family == "blend" and "nvidia_tabular" in members):
            found.engines = set(engines)
        found.family = named(found.family)
    return results, [named(m) for m in members], {named(f): v for f, v in chosen_misses.items()}


async def check_new_kind(
    task: Task, rows: list[dict], problems: list[str], progress: Progress | None
) -> tuple[list[FamilyResult], dict[Family, list[float]]]:
    """Hide one problem at a time: how often its rows look odder than known rows the detector did not see.

    Also returns each family's oddness of those known rows."""
    counts = Counter(problems)
    hidden = [name for name, count in counts.items() if count >= 3 and len(rows) - count >= FOLDS]
    if len(counts) < 2 or not hidden:
        raise Rejected(
            f"Telling a new kind apart needs a problem with 3 rows and {FOLDS} rows of other problems."
        )
    total = len(hidden) * FOLDS * len(UNUSUAL_FAMILIES)
    done = 0
    scores: dict[Family, list[float]] = {}
    usual: dict[Family, list[float]] = {}
    for name in hidden:
        known = [row for row, problem in zip(rows, problems, strict=True) if problem != name]
        unseen = [row for row, problem in zip(rows, problems, strict=True) if problem == name]
        for train, test in KFold(FOLDS, shuffle=True, random_state=SEED).split(known):
            ask = [known[i] for i in test] + unseen
            is_new = [0] * len(test) + [1] * len(unseen)
            for family in UNUSUAL_FAMILIES:
                learn = [known[i] for i in train]
                model = await asyncio.to_thread(Trained, family, task.trained_kinds, learn, None, [])
                oddness = await model.answers(ask)
                scores.setdefault(family, []).append(100 * roc_auc_score(is_new, oddness))
                usual.setdefault(family, []).extend(oddness[: len(test)].tolist())
                done += 1
                if progress:
                    progress(done, total, family, task.job)
    return [FamilyResult(family, summed(values), None) for family, values in scores.items()], usual


async def train_job(
    pool: Pool,
    job: Job,
    target: str,
    gpu: GpuClient,
    live: list[Any] | None = None,
    progress: Progress | None = None,
    per_problem: int | None = None,
) -> JobResult:
    """Clean, check every family, pick, fit the winner and have it sit the exam.

    `live` is the live model's answer for every row of `pool.exam`; for the problem and amount jobs it
    defaults to the built-in NVIDIA model's. `progress(done, total, family, job)` is called on the event loop.
    `per_problem` caps the made-up rows of each problem; 0 makes none.
    Raises `Rejected` when the rows are too few.
    """
    task = prepare(pool, job, target)
    if job == "column" and len(task.classes) > MAX_NAMES:
        raise Rejected(f"{target!r} has {len(task.classes)} values; at most {MAX_NAMES} can be learned.")
    kept, answers, findings = await asyncio.to_thread(clean, task)
    if len(kept) < MIN_ROWS:
        raise Rejected(f"Training needs at least {MIN_ROWS} usable rows; {len(kept)} are left after checks.")
    if not task.numeric and len(set(answers)) < 2:
        raise Rejected("Training needs rows of at least two different answers.")
    rows = [row.values for row in kept]
    problems = [row.label or "" for row in kept]

    members: list[Family] = []
    misses: dict[Family, list[float]] = {}
    # Every fold and the final fit have the same cap. Removing copies can leave fewer rows.
    most = 0 if job == "new_kind" else made_up.most_per_problem(answers, task.numeric)
    if per_problem is not None:
        most = min(most, per_problem)
    more, more_answers = [], []
    if most:
        more, more_answers = await asyncio.to_thread(
            made_up.make, task.kinds, rows, answers, task.numeric, exam_copy(task), most
        )
        if not more:
            most = 0
    if job == "new_kind":
        families, usual = await check_new_kind(task, rows, answers, progress)
    else:
        families, members, misses = await checked(task, rows, answers, gpu, progress, most)
    while True:
        winner = pick(families)
        uses_made_up = winner.uses_made_up
        recipe: dict[str, Any] = {"family": winner.family, "made_up": uses_made_up, "classes": task.classes}
        recipe["most"] = most
        if uses_made_up:
            recipe["distinct"] = True
        if winner.family == "blend":
            recipe["members"] = members
        if job == "new_kind":
            # The line above which an order is odder than 95% of known ones.
            recipe["line"] = float(np.percentile(usual[winner.family], 95))
        if task.numeric:
            recipe["miss"] = np.percentile(misses[winner.family], [10, 90]).tolist()
        model = await fit_model(task, kept, answers, recipe, gpu)
        # Every exam row is answered, for the fingerprint; only those with an answer for this job are marked.
        output, ms = None, 0.0
        if pool.exam:
            output, ms = await timed_answers(model, [row.masked_payload for row in pool.exam])
        used = engines_of(model)
        if not used or all(reader_name(used | f.engines) for f in families if f.family == winner.family):
            break
        # The engine changed between the contest and the exam: that model counts as not run.
        readers = [f for f in families if f.family in READERS]
        families = [f for f in families if f.family not in READERS and not (f.family == "blend" and readers)]

    report = None
    added: list[dict] = []
    added_answers: list[Any] = []
    if more and winner.with_made_up:
        report = await asyncio.to_thread(
            made_up.report,
            task.trained_kinds,
            rows,
            more,
            winner.without_made_up.value,
            winner.with_made_up.value,
            uses_made_up,
        )
        if uses_made_up:
            added, added_answers = more, more_answers
    # A made-up row has an answer but no problem of its own, so a job over names is drawn by its answers.
    if job == "column" and not task.numeric:
        problems, added_problems = [str(a) for a in answers], [str(a) for a in added_answers]
    elif task.numeric:
        added_problems = [""] * len(added)
    else:
        added_problems = added_answers
    points = await asyncio.to_thread(
        made_up.flat_map,
        task.trained_kinds,
        rows + added,
        problems + added_problems,
        [row.origin for row in kept] + ["made_up"] * len(added),
    )

    exam, said, judged = None, [], None
    everything: list[Any] = []
    if output is not None:
        everything = output.tolist() if job == "new_kind" else answered(task, output)
    sat, truth = sitting(task)
    # No exam for "new_kind": no row says it is of a kind nobody has seen.
    if job != "new_kind" and sat:
        exam = sit(task, output[sat], ms, answers)
        said = [everything[i] for i in sat]
        if live is None and job in ("problem", "amount"):
            live = await built_in_answers(gpu, pool, task.numeric)
        if live is not None:
            judged = verdict(truth, said, [live[i] for i in sat], task.numeric)
    return JobResult(
        job=job,
        target=target,
        rows=kept,
        answers=answers,
        findings=findings,
        made_up=report,
        map=points,
        families=families,
        family=winner.family,
        uses_made_up=uses_made_up,
        check=winner.check,
        training_rows=len(kept) + len(added),
        recipe=recipe,
        model=model,
        exam=exam,
        exam_answers=said,
        verdict=judged,
        fingerprint=fingerprint(everything),
    )
