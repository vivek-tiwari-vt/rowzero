"""Where the workshop's rows come from. Reads only."""

import json
import math
from collections import Counter
from dataclasses import dataclass, replace
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AnchorRow, Policy, StreamDecision, Workspace, WorkspaceRow
from app.schemas.gpu import MIN_ANCHORS, GPUContextBundle
from app.schemas.profile import SchemaProfile
from app.schemas.workshop import Job, Origin
from app.services.context_bundle import build_bundle, feature_kinds
from app.services.workspaces import Rejected, enabled_anchors, ending, replayed_rows, rows_of

MAX_LEARN_ROWS = 400
MIN_ANSWERS = 20
MAX_NAMES = 10
MIN_PER_NAME = 3
CORRECTIONS = ("confirm", "override")
TRIAL_SHARE = 5
MAX_TRIAL = 40


@dataclass(frozen=True)
class Row:
    """One row to learn from. `values` holds the policy's feature columns; `label` is the problem."""

    values: dict[str, Any]
    label: str | None
    amount: float | None
    origin: Origin
    source_id: str


@dataclass
class Pool:
    """Everything one workspace offers. `exam` rows are never learned from; `bundle` is the built-in live model."""

    workspace: Workspace
    policy: Policy
    kinds: dict[str, str]
    descriptions: dict[str, str]
    rows: list[Row]
    exam: list[WorkspaceRow]
    bundle: GPUContextBundle | None


@dataclass
class Task:
    """One job over a pool. `answers` line up with `rows`; None means the row has no answer for this job."""

    job: Job
    target: str
    pool: Pool
    kinds: dict[str, str]
    numeric: bool
    classes: list[str]
    rows: list[Row]
    answers: list[Any]
    exam_answers: list[Any]

    @property
    def trained_kinds(self) -> dict[str, str]:
        """What a trained model reads: everything but free text."""
        return {name: kind for name, kind in self.kinds.items() if kind != "free_text"}


def number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float | str):
        return None
    try:
        read = float(value)
    except ValueError:
        return None
    return read if math.isfinite(read) else None


def plain(value: Any, kind: str) -> float | str | None:
    """One cell as models and copy checks see it: 3, 3.0 and "3" are the same number; NaN is missing."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    if kind == "numeric":
        read = number(value)
        return None if read is None else round(read, 9)
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value).strip() or None


def key(values: dict[str, Any], kinds: dict[str, str]) -> tuple:
    return tuple(plain(values.get(name), kind) for name, kind in kinds.items())


async def labelled(session: AsyncSession, workspace: Workspace, split: str) -> list[WorkspaceRow]:
    return [r for r in await rows_of(session, workspace, split) if r.ground_truth_label]


async def exam_rows(session: AsyncSession, workspace: Workspace) -> list[WorkspaceRow]:
    """The labelled rows no model learns from: the holdout, else the checking rows."""
    return await labelled(session, workspace, "holdout") or await labelled(session, workspace, "validation")


async def collect(session: AsyncSession, workspace: Workspace, policy: Policy) -> Pool:
    """Examples, corrections and orders whose outcome is known, at most 400, and the exam rows."""
    kinds = feature_kinds(workspace, policy)
    profile = SchemaProfile.model_validate(workspace.schema_profile)

    def row(payload: dict[str, Any], label: str | None, amount: Any, origin: Origin, source_id: Any) -> Row:
        values = {name: payload.get(name) for name in kinds}
        return Row(values, label, number(amount), origin, str(source_id))

    def outcome(past: WorkspaceRow) -> Row:
        return row(
            past.masked_payload,
            past.ground_truth_label,
            past.ground_truth_amount,
            "known_outcome",
            past.id,
        )

    def example(anchor: AnchorRow, origin: Origin) -> Row:
        amount = anchor.row_payload.get(policy.regression_column) if policy.regression_column else None
        return row(anchor.row_payload, anchor.assigned_label, amount, origin, anchor.id)

    # Anchors seeded together share a time, so their values decide: the same data gives the same rows in order.
    anchors = sorted(
        await enabled_anchors(session, workspace),
        key=lambda a: (a.created_at, json.dumps(a.row_payload, sort_keys=True)),
    )
    # Corrections first, so that of two copies the one a person last judged stays.
    corrected = [a for a in reversed(anchors) if a.source in CORRECTIONS]
    seeded = [a for a in anchors if a.source not in CORRECTIONS]
    rows = [example(a, "correction") for a in corrected]
    rows += [example(a, "example") for a in seeded]

    holdout = await labelled(session, workspace, "holdout")
    checking = await labelled(session, workspace, "validation")
    replayed = await replayed_rows(session, workspace)
    # A correction carries no amount; the order it corrects may have a known one.
    amounts = {
        key(r.masked_payload, kinds): number(r.ground_truth_amount)
        for r in replayed.values()
        if r.ground_truth_amount is not None
    }
    rows[: len(corrected)] = [
        c if c.amount is not None else replace(c, amount=amounts.get(key(c.values, kinds)))
        for c in rows[: len(corrected)]
    ]
    decisions = await session.execute(
        select(
            StreamDecision.external_row_id,
            StreamDecision.ground_truth_label,
            StreamDecision.masked_payload,
        )
        .where(StreamDecision.workspace_id == workspace.id)
        .order_by(StreamDecision.created_at.desc(), StreamDecision.id)
    )
    # By values and ending, not by name: a demo's replay comes again under new names, and is one outcome.
    known: dict[tuple, Row] = {}
    judged: set[tuple] = set()
    for external_id, answered_label, payload in decisions:
        # A decision a person answered is already among the corrections.
        if answered_label is not None:
            judged.add(key(payload, kinds))
        if ending(None, external_id, payload, replayed):
            past = outcome(replayed[external_id])
            known.setdefault((key(payload, kinds), past.label, past.amount), past)
    outcomes = [past for (values, *_), past in known.items() if values not in judged]
    # The newest fifth is not learned from: a new model is tried on orders it has not seen.
    outcomes = outcomes[min(len(outcomes) // TRIAL_SHARE, MAX_TRIAL) :]
    if holdout:
        outcomes += [outcome(r) for r in checking]
    # A replay after a reset has no decision left to say a person judged it, so the values decide: the
    # table's old answer must not argue with the correction.
    said_by_a_person = {key(r.values, kinds) for r in rows[: len(corrected)]}
    rows += [past for past in outcomes if key(past.values, kinds) not in said_by_a_person]
    return Pool(
        workspace=workspace,
        policy=policy,
        kinds=kinds,
        descriptions={c.name: c.description for c in profile.columns if c.name in kinds},
        rows=rows[:MAX_LEARN_ROWS],
        exam=holdout or checking,
        bundle=build_bundle(workspace, policy, anchors, workspace_id=f"workshop:{workspace.slug}")
        if len(anchors) >= MIN_ANCHORS
        else None,
    )


def prepare(pool: Pool, job: Job, target: str) -> Task:
    """The inputs, answers and kinds of one job. A `column` job's target leaves the inputs."""
    policy = pool.policy
    kinds = dict(pool.kinds)
    numeric = False
    if job == "column":
        if kinds.get(target) not in ("numeric", "categorical"):
            raise Rejected(f"{target!r} is not a column that can be learned. Columns: {sorted(kinds)}.")
        kind = kinds.pop(target)
        numeric = kind == "numeric"
        answers = [plain(r.values.get(target), kind) for r in pool.rows]
        exam_answers = [plain(r.masked_payload.get(target), kind) for r in pool.exam]
    elif job == "amount":
        if policy.regression_column is None or target != policy.regression_column:
            raise Rejected("This business has no amount column of that name.")
        numeric = True
        answers = [r.amount for r in pool.rows]
        exam_answers = [number(r.ground_truth_amount) for r in pool.exam]
    else:
        if target != policy.target_column:
            raise Rejected(f"The problem column of this business is {policy.target_column!r}.")
        answers = [r.label for r in pool.rows]
        exam_answers = [r.ground_truth_label for r in pool.exam]
    if not any(kind != "free_text" for kind in kinds.values()):
        raise Rejected("A model needs at least one column of numbers or names to read.")
    if numeric:
        classes: list[str] = []
    elif job == "column":
        classes = sorted({a for a in answers if a is not None})
    else:
        classes = list(policy.class_definitions)
    return Task(job, target, pool, kinds, numeric, classes, pool.rows, answers, exam_answers)


def learnable_columns(pool: Pool) -> list[str]:
    """Columns with at least 20 answers and, for names, 2 to 10 values of at least 3 rows each."""
    columns = []
    for name, kind in pool.kinds.items():
        answers = [a for a in (plain(r.values.get(name), kind) for r in pool.rows) if a is not None]
        counts = Counter(answers)
        if kind == "free_text" or len(answers) < MIN_ANSWERS or len(counts) < 2:
            continue
        if kind == "numeric" or (len(counts) <= MAX_NAMES and min(counts.values()) >= MIN_PER_NAME):
            columns.append(name)
    return columns
