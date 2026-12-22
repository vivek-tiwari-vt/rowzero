"""Repeated checks, the pick and `train_job` (spec 6.4). Everything that learns does so inside its fold."""

import asyncio
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import KFold, RepeatedKFold, RepeatedStratifiedKFold

from app.schemas.workshop import Exam, Family, Finding, Job, MadeUpReport, MapPoint, Score, Verdict
from app.services.gpu_client import GpuClient
from app.services.workshop import made_up
from app.services.workshop.clean import clean, exam_copy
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
    SEED,
    UNUSUAL_FAMILIES,
    Blend,
    Model,
    Nvidia,
    Trained,
    timed_answers,
)
from app.services.workshop.pool import MAX_LEARN_ROWS, Pool, Row, Task, prepare
from app.services.workspaces import Rejected

MIN_ROWS = 12
FOLDS = 5
ROUNDS = 2
SIMPLER_WITHIN = 1.0
BLEND_OF = 3
ORDER: tuple[Family, ...] = (
    "nvidia_tabular",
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

    @property
    def uses_made_up(self) -> bool:
        return self.with_made_up is not None and self.with_made_up.value > self.without_made_up.value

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
    """The highest average; within one point the family that comes first in ORDER."""
    top = max(f.check.value for f in families)
    close = [f for f in families if f.check.value >= top - SIMPLER_WITHIN]
    return min(close, key=lambda f: ORDER.index(f.family))


def enlarged(task: Task, rows: list[dict], answers: list[Any]) -> tuple[list, list]:
    """Real rows first, then made-up ones, within what the NVIDIA model reads."""
    more, their_answers = made_up.make(task.kinds, rows, answers, task.numeric, exam_copy(task))
    return (rows + more)[:MAX_LEARN_ROWS], (answers + their_answers)[:MAX_LEARN_ROWS]


async def build(family: Family, task: Task, gpu: GpuClient, rows: list[dict], answers: list[Any]) -> Model:
    if family == "nvidia_tabular":
        return Nvidia(gpu, task, rows, answers)
    return await asyncio.to_thread(Trained, family, task.trained_kinds, rows, answers, task.classes)


async def fit_model(task: Task, rows: list[Row], answers: list[Any], recipe: dict, gpu: GpuClient) -> Model:
    """The model a recipe names, fitted from its rows: the same rows and recipe give the same model."""
    real = [row.values for row in rows]

    async def member(family: Family, with_made_up: bool) -> Model:
        learn, learned = (real, answers)
        if with_made_up:
            learn, learned = await asyncio.to_thread(enlarged, task, real, answers)
        return await build(family, task, gpu, learn, learned)

    if recipe["family"] == "blend":
        return Blend([await member(family, made) for family, made in recipe["members"]])
    if task.job == "new_kind":
        return await asyncio.to_thread(Trained, recipe["family"], task.trained_kinds, real, None, [])
    return await member(recipe["family"], recipe["made_up"])


async def checked(
    task: Task,
    rows: list[dict],
    answers: list[Any],
    gpu: GpuClient,
    progress: Progress | None,
) -> tuple[list[FamilyResult], dict[Family, list[tuple[str, bool]]], dict[Family, list[float]]]:
    """Every family's repeated checks, the blend's members, and (for numbers) each family's misses."""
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
    total = sum(count for _, count in plan) * 2
    done = 0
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
        batches = {
            False: (learn, learned),
            True: await asyncio.to_thread(enlarged, task, learn, learned),
        }
        for family, count in plan:
            if fold >= count:
                continue
            for with_made_up, batch in batches.items():
                model = await build(family, task, gpu, *batch)
                judge((family, with_made_up), fold, await model.answers(ask))
                done += 1
                if progress:
                    progress(done, total, family, task.job)

    results = [
        FamilyResult(family, summed(scores[family, False]), summed(scores[family, True]))
        for family, _ in plan
    ]
    used = {r.family: r.uses_made_up for r in results}
    members: dict[Family, list[tuple[str, bool]]] = {}
    if not task.numeric:
        leaders = sorted(results, key=lambda r: (-r.check.value, ORDER.index(r.family)))[:BLEND_OF]
        chosen = [(r.family, used[r.family]) for r in leaders]
        members["blend"] = chosen
        for fold in range(min(len(out[variant]) for variant in chosen)):
            judge(("blend", False), fold, np.mean([out[variant][fold] for variant in chosen], axis=0))
        results.append(FamilyResult("blend", summed(scores["blend", False]), None))
    chosen_misses = {f: values for (f, made), values in misses.items() if made == used[f]}
    return results, members, chosen_misses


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
) -> JobResult:
    """Clean, check every family, pick, fit the winner and have it sit the exam.

    `live` is the live model's answer for every row of `pool.exam`; for the problem job it defaults to the
    built-in NVIDIA model's. `progress(done, total, family, job)` is called on the event loop.
    Raises `Rejected` when the rows are too few.
    """
    task = prepare(pool, job, target)
    kept, answers, findings = await asyncio.to_thread(clean, task)
    if len(kept) < MIN_ROWS:
        raise Rejected(f"Training needs at least {MIN_ROWS} usable rows; {len(kept)} are left after checks.")
    if not task.numeric and len(set(answers)) < 2:
        raise Rejected("Training needs rows of at least two different answers.")
    rows = [row.values for row in kept]
    problems = [row.label or "" for row in kept]

    members: dict[Family, list[tuple[str, bool]]] = {}
    misses: dict[Family, list[float]] = {}
    if job == "new_kind":
        families, usual = await check_new_kind(task, rows, answers, progress)
    else:
        families, members, misses = await checked(task, rows, answers, gpu, progress)
    winner = pick(families)
    recipe: dict[str, Any] = {"family": winner.family, "made_up": winner.uses_made_up, "seed": SEED}
    if winner.family == "blend":
        recipe["members"] = [list(member) for member in members["blend"]]
        recipe["made_up"] = any(made for _, made in members["blend"])
    uses_made_up = recipe["made_up"]
    if job == "new_kind":
        # The line above which an order is odder than 95% of known ones.
        recipe["line"] = float(np.percentile(usual[winner.family], 95))
    if task.numeric:
        recipe["miss"] = np.percentile(misses[winner.family], [10, 90]).tolist()
    model = await fit_model(task, kept, answers, recipe, gpu)

    report = None
    more: list[dict] = []
    more_answers: list[Any] = []
    if job != "new_kind":
        more, more_answers = await asyncio.to_thread(
            made_up.make, task.kinds, rows, answers, task.numeric, exam_copy(task)
        )
        # A blend was not checked with and without, so its batch is judged by its leading member.
        judged_by = winner
        if winner.family == "blend":
            judged_by = next(f for f in families if f.family == members["blend"][0][0])
        if more:
            report = await asyncio.to_thread(
                made_up.report,
                task.trained_kinds,
                rows,
                more,
                judged_by.without_made_up.value,
                judged_by.with_made_up.value,
                uses_made_up,
            )
    added = more if uses_made_up else []
    added_problems = ([""] * len(added)) if task.numeric else more_answers[: len(added)]
    points = await asyncio.to_thread(
        made_up.flat_map,
        task.trained_kinds,
        rows + added,
        problems + added_problems,
        [row.origin for row in kept] + ["made_up"] * len(added),
    )

    exam, said, judged = None, [], None
    # Every exam row is answered, for the fingerprint; only those with an answer for this job are marked.
    everything: list[Any] = []
    if pool.exam:
        output, ms = await timed_answers(model, [row.masked_payload for row in pool.exam])
        everything = output.tolist() if job == "new_kind" else answered(task, output)
    sat, truth = sitting(task)
    # No exam for "new_kind": no row says it is of a kind nobody has seen.
    if job != "new_kind" and sat:
        exam = sit(task, output[sat], ms, answers)
        said = [everything[i] for i in sat]
        if live is None and job == "problem":
            live = await built_in_answers(gpu, pool)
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
        training_rows=min(len(kept) + len(added), MAX_LEARN_ROWS),
        recipe=recipe,
        model=model,
        exam=exam,
        exam_answers=said,
        verdict=judged,
        fingerprint=fingerprint(everything),
    )
