"""The exam (spec 6.4): rows no model was trained or picked on, scored the way the Arena scores."""

import hashlib
from collections import Counter
from typing import Any

import numpy as np
from sklearn.metrics import f1_score

from app.schemas.workshop import Exam, Verdict
from app.services.arena_runner import LaneRun, confusion_matrix, lane_metrics
from app.services.gpu_client import GpuClient
from app.services.own_ai.scoring import macro_by_draw
from app.services.scoring import Meter, score_features
from app.services.workshop.pool import Pool, Task

RESAMPLES = 2000
BETTER = 0.8
FINDS = 0.3


def sitting(task: Task) -> tuple[list[int], list[Any]]:
    """Which exam rows have an answer for this job, and those answers."""
    rows = [i for i, answer in enumerate(task.exam_answers) if answer is not None]
    return rows, [task.exam_answers[i] for i in rows]


def answered(task: Task, answers: np.ndarray) -> list[Any]:
    """Model output as the answers themselves: class names, or numbers."""
    if task.numeric:
        return [float(a) for a in answers]
    return [task.classes[i] for i in answers.argmax(axis=1)]


def fingerprint(answers: list[Any]) -> str:
    """A hash of a model's answers to all of `pool.exam`, numbers rounded: equal after a faithful refit.

    Every model has one, with or without a sitting; only a pool with no exam rows gives nothing to tell apart.
    """
    rounded = [a if isinstance(a, str) else f"{float(a):.4f}" for a in answers]
    return hashlib.sha256("\x1f".join(rounded).encode()).hexdigest()


def macro_f1(truth: list[str], said: list[str]) -> float:
    return float(f1_score(truth, said, labels=sorted(set(truth)), average="macro", zero_division=0)) * 100


def sit(task: Task, answers: np.ndarray, ms_per_row: float, learned: list[Any]) -> Exam:
    """`answers` are the model's for the rows `sitting` names; `learned` the answers it was trained on."""
    rows, truth = sitting(task)
    said = answered(task, answers)
    if task.numeric:
        middle = float(np.median(learned))
        miss = float(np.mean(np.abs(np.array(truth) - said)))
        usual = float(np.mean(np.abs(np.array(truth) - middle)))
        score = max(0.0, 100 * (1 - miss / usual)) if usual else 0.0
        return Exam(rows=len(rows), score=score, simple_guess=0.0, average_miss=miss, ms_per_row=ms_per_row)
    common = Counter(learned).most_common(1)[0][0]
    exam = Exam(
        rows=len(rows),
        score=macro_f1(truth, said),
        simple_guess=macro_f1(truth, [common] * len(truth)),
        found_by_problem={
            name: sum(s == name for s, t in zip(said, truth, strict=True) if t == name) / count
            for name, count in Counter(truth).items()
        },
        confusion=confusion_matrix(truth, said, task.classes) if set(truth) <= set(task.classes) else None,
        ms_per_row=ms_per_row,
    )
    if task.job != "problem":
        return exam
    policy = task.pool.policy
    safe = [i for i, name in enumerate(task.classes) if name in policy.safe_classes]
    run = LaneRun(
        predicted=said,
        confidence=np.clip(answers.max(axis=1), 0, 1).tolist(),
        p_safe=answers[:, safe].sum(axis=1).tolist(),
        latency_ms=[ms_per_row] * len(said),
    )
    money = lane_metrics(
        "rowzero_gpu", "", run, [task.pool.exam[i] for i in rows], task.pool.workspace, policy, None
    )
    return exam.model_copy(
        update={
            "caught_usd": money.exposure_caught_usd,
            "missed_usd": money.exposure_missed_usd,
            "false_alarms": money.false_alarms,
            "honesty_gap": money.ece,
        }
    )


def resampled_scores(truth: list[Any], said: list[Any], picks: np.ndarray, numeric: bool) -> np.ndarray:
    """One score per row of `picks` (higher is better): macro-F1, or minus the average miss."""
    if numeric:
        return -np.abs(np.array(said, dtype=float) - np.array(truth, dtype=float))[picks].mean(axis=1)
    return macro_by_draw(dict(enumerate(truth)), dict(enumerate(said)), picks)


def verdict(truth: list[Any], new: list[Any], live: list[Any], numeric: bool) -> Verdict:
    """The new model against the live one on the same rows, over 2,000 paired resamples.

    `chance_better` is the share of resamples with a strictly higher score. A tie counts for neither."""
    picks = np.random.default_rng(0).integers(len(truth), size=(RESAMPLES, len(truth)))
    ours, theirs = (resampled_scores(truth, said, picks, numeric) for said in (new, live))
    chance = float(np.mean(ours > theirs + 1e-9))
    chance_worse = float(np.mean(theirs > ours + 1e-9))
    lost = []
    if not numeric:
        for name, count in Counter(truth).items():
            found = [sum(s == t == name for s, t in zip(said, truth, strict=True)) for said in (new, live)]
            if found[1] / count >= FINDS and found[0] == 0:
                lost.append(name)
    outcome = "better" if chance >= BETTER else "worse" if chance_worse >= BETTER else "same"
    return Verdict(outcome=outcome, chance_better=chance, lost_problems=sorted(lost))


def finish_alone(judged: Verdict | None) -> bool:
    """Whether a run that may finish by itself puts this model live without asking."""
    return judged is not None and judged.outcome == "better" and not judged.lost_problems


async def built_in_answers(gpu: GpuClient, pool: Pool, numeric: bool) -> list[Any] | None:
    """What the built-in live NVIDIA model says on the exam rows: the problem, or the middle amount."""
    if pool.bundle is None or not pool.exam:
        return None
    rows = [row.masked_payload for row in pool.exam]
    scores = await score_features(gpu, pool.bundle, rows, Meter(), persist=False)
    if not numeric:
        return [score.predicted_class for score in scores]
    if any(score.quantiles is None for score in scores):
        return None
    return [score.quantiles["p50"] for score in scores]
