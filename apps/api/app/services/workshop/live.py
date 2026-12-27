"""The live models (spec 6.5): orders, what-ifs and sweeps are answered by them.

A model is never read from a file: it is fitted from its data version and its recipe, and kept in memory.
"""

import copy
import logging
import time
from collections.abc import Iterable
from dataclasses import dataclass, replace
from typing import Any

import numpy as np
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AnchorRow, DataVersion, Policy, TrainedModel, Workspace
from app.schemas.gpu import GPUBatchScoreResponse, GPUContextBundle, GPURowScore
from app.services.access import SYSTEM, Viewer
from app.services.activity import record
from app.services.context_bundle import build_bundle, feature_kinds
from app.services.gpu_client import GpuClient, WorkerRejected, WorkerUnavailable
from app.services.tracing import recorder
from app.services.workshop.checks import enlarged, fit_model
from app.services.workshop.exam import answered, fingerprint
from app.services.workshop.models import READERS, Blend, Model, Nvidia, engines_of, reader_name
from app.services.workshop.pool import CORRECTIONS, Pool, Row, Task, collect, key, prepare
from app.services.workspaces import enabled_anchors, live_bundle

ORDER_JOBS = ("problem", "amount", "new_kind")
logger = logging.getLogger(__name__)


@dataclass
class Fitted:
    """A stored model, fitted again and ready to answer."""

    family: str
    number: int
    task: Task
    model: Model
    recipe: dict[str, Any]
    differs: bool = False
    """The refit answered the exam differently; written to the record once the model is live."""

    @property
    def readers(self) -> set[str]:
        """The reading models this one is built on: what a blend stored about who answered its contest."""
        return set(self.recipe.get("members", ())) & set(READERS)

    @property
    def label(self) -> str:
        return f"trained:{self.family}:v{self.number}"


# shortcut: kept for the life of the process, by model id; drop the least used if memory ever matters.
_fitted: dict[Any, Fitted] = {}


def odd_score(raw: float, line: float, threshold: float) -> float:
    """A detector's oddness on the 0 to 1 scale of the policy: `line` lands exactly on `threshold`."""
    if line <= 0:
        return 1.0 if raw > 0 else 0.0
    share = max(raw, 0.0) / line
    score = threshold * share if share <= 1 else threshold + (1 - threshold) * (1 - 1 / share)
    return float(min(max(score, 0.0), 1.0))


def span(said: float, miss: list[float]) -> tuple[float, float]:
    """The low and high ends around an answer, from how far out-of-fold answers missed."""
    return min(said + miss[0], said), max(said + miss[1], said)


def stored_rows(data: DataVersion) -> list[Row]:
    return [Row(**row) for row in data.rows]


async def refit(
    session: AsyncSession, pool: Pool, row: TrainedModel, gpu: GpuClient
) -> tuple[Fitted, list[Row], list[Any]]:
    """The model of a stored row, with the rows and answers it learned from."""
    data = await session.get(DataVersion, row.data_version_id)
    every = stored_rows(data)
    kept = [every[i] for i in row.recipe["kept"]]
    pool = replace(pool, rows=kept)
    task = prepare(pool, row.job, row.target)
    answers = task.answers
    # No connection waits for the scoring engine: the caller has nothing that may still be undone.
    await session.commit()
    model = await fit_model(task, kept, answers, row.recipe, gpu)
    return Fitted(row.family, row.number, task, model, row.recipe), kept, answers


def unasked(model: Model) -> Model:
    """The model with no memory of who answered it before, to see who answers this time."""
    if isinstance(model, Blend):
        return Blend([unasked(member) for member in model.members])
    if isinstance(model, Nvidia):
        model = copy.copy(model)
        model.engines = set()
    return model


def another_engine(model: Fitted, asked: Model) -> bool:
    """Whether a member of a blend was answered by another engine than the one its contest was held with."""
    engines = engines_of(asked)
    return bool(engines) and {reader_name(engines)} != model.readers


async def fitted(
    session: AsyncSession, workspace: Workspace, policy: Policy, row: TrainedModel, gpu: GpuClient
) -> Fitted:
    """From memory, else fitted now and held against its exam answers. Stores nothing."""
    if found := _fitted.get(row.id):
        return found
    pool = await collect(session, workspace, policy)
    found, _, _ = await refit(session, pool, row, gpu)
    if pool.exam:
        output = await found.model.answers([exam.masked_payload for exam in pool.exam])
        said = output.tolist() if row.job == "new_kind" else answered(found.task, output)
        found.differs = fingerprint(said) != row.fingerprint and not another_engine(found, found.model)
        if found.differs:
            logger.warning("A refitted model answers differently: job %s", row.job)
    _fitted[row.id] = found
    return found


async def reader_bundle(
    session: AsyncSession, workspace: Workspace, policy: Policy, row: TrainedModel
) -> GPUContextBundle:
    """What a live NVIDIA model reads: its data version's rows, plus corrections made since.

    A correction replaces the version's row of the same values, and keeps that row's amount."""
    data = await session.get(DataVersion, row.data_version_id)
    every = stored_rows(data)
    kept = [every[i] for i in row.recipe["kept"]]
    column = policy.regression_column
    kinds = feature_kinds(workspace, policy)
    known = {r.source_id for r in every}
    newer = [
        a
        for a in await enabled_anchors(session, workspace)
        if a.source in CORRECTIONS and str(a.id) not in known
    ]
    amounts = {key(r.values, kinds): r.amount for r in kept if column and r.amount is not None}
    replaced = {key(a.row_payload, kinds) for a in newer}
    kept = [r for r in kept if key(r.values, kinds) not in replaced]

    def anchor(values: dict[str, Any], label: str, rationale: str | None = None) -> AnchorRow:
        return AnchorRow(
            row_payload=values, assigned_label=label, operator_rationale=rationale, is_enabled=True
        )

    def with_amount(values: dict[str, Any], amount: float | None) -> dict[str, Any]:
        return values if amount is None else values | {column: amount}

    anchors = [
        anchor(with_amount(r.values, r.amount if column else None), r.label)
        for r in kept
        if r.label is not None
    ]
    if row.recipe.get("made_up"):
        pool = replace(await collect(session, workspace, policy), rows=kept)
        task = prepare(pool, row.job, row.target)
        real = [r.values for r in kept]
        more, labels = enlarged(
            task, real, task.answers, row.recipe["most"], distinct=row.recipe.get("distinct", False)
        )
        anchors += [
            anchor(values, label)
            for values, label in zip(more[len(real) :], labels[len(real) :], strict=True)
        ]
    anchors += [
        anchor(
            with_amount(a.row_payload, amounts.get(key(a.row_payload, kinds))),
            a.assigned_label,
            a.operator_rationale,
        )
        for a in newer
    ]
    return build_bundle(workspace, policy, anchors)


class LiveScorer:
    """`GpuClient.score` over the live models. Made once per request, so copies of one order are answered alike.

    The worker is asked only when a job has no trained model.
    """

    def __init__(self, gpu: GpuClient, policy: Policy, trained: dict[str, Fitted]) -> None:
        self.gpu, self.policy, self.trained = gpu, policy, trained

    def _needs(self, answered_jobs: Iterable[str]) -> bool:
        jobs = [job for job in ORDER_JOBS if job != "amount" or self.policy.regression_column]
        return any(job not in answered_jobs for job in jobs)

    @property
    def needs_worker(self) -> bool:
        return self._needs(self.trained)

    async def score(
        self, bundle: GPUContextBundle, rows: list[dict[str, Any]], persist: bool = True
    ) -> tuple[GPUBatchScoreResponse, str]:
        """A blend whose member another engine now answers for is left out, for this call only."""
        started = time.perf_counter()
        said: dict[str, np.ndarray] = {}
        for job, live in self.trained.items():
            part = time.perf_counter()
            model = unasked(live.model)
            output = await model.answers(rows)
            if another_engine(live, model):
                logger.warning("Another engine answers for a member of a blend: job %s", job)
                continue
            said[job] = output
            ms = (time.perf_counter() - part) * 1000
            answered_by = sorted(engines_of(model))
            recorder.add_step("model_compute", "model", ms, engine=live.label, answered_by=answered_by)
        worker, tier = await self.gpu.score(bundle, rows, persist) if self._needs(said) else (None, "trained")
        scores = [s.model_dump() for s in worker.scores] if worker else [{} for _ in rows]
        for job, output in said.items():
            self._apply(job, self.trained[job], output, scores)
        problem = self.trained["problem"] if "problem" in said else None
        response = GPUBatchScoreResponse(
            scores=[GPURowScore(**score) for score in scores],
            gpu_inference_ms=(time.perf_counter() - started) * 1000,
            gpu_device_name=worker.gpu_device_name if worker else "cpu",
            gpu_vram_allocated_mb=worker.gpu_vram_allocated_mb if worker else 0.0,
            engine_used=problem.label if problem else worker.engine_used,
            context_key=worker.context_key if worker else "trained",
            unobserved_classes=[] if problem or not worker else worker.unobserved_classes,
        )
        return response, tier

    def _apply(self, job: str, live: Fitted, output: np.ndarray, scores: list[dict[str, Any]]) -> None:
        for score, said in zip(scores, output, strict=True):
            if job == "problem":
                chances = dict.fromkeys(self.policy.class_definitions, 0.0)
                chances.update(zip(live.task.classes, np.clip(said, 0, 1).tolist(), strict=True))
                score["predicted_class"] = live.task.classes[int(said.argmax())]
                score["class_probabilities"] = chances
                score["p_safe"] = min(sum(chances.get(c, 0.0) for c in self.policy.safe_classes), 1.0)
            elif job == "amount":
                low, high = span(float(said), live.recipe["miss"])
                score["quantiles"] = {"p10": low, "p50": float(said), "p90": high}
            else:
                score["ood_score"] = odd_score(float(said), live.recipe["line"], self.policy.ood_threshold)


async def live_models(session: AsyncSession, workspace: Workspace) -> list[TrainedModel]:
    return list(
        await session.scalars(
            select(TrainedModel).where(
                TrainedModel.workspace_id == workspace.id, TrainedModel.status == "live"
            )
        )
    )


def record_step_down(
    session: AsyncSession, actor: Viewer, workspace: Workspace, job: str, target: str, number: int
) -> None:
    """The line for a job given back to the built-in model."""
    record(
        session,
        "model_went_live",
        actor,
        workspace,
        job=job,
        target=target,
        family=None,
        number=None,
        stepped_down=number,
    )


async def scorer_for(
    session: AsyncSession,
    workspace: Workspace,
    policy: Policy,
    gpu: GpuClient,
    trial: list[TrainedModel] = (),
) -> tuple[GpuClient | LiveScorer, GPUContextBundle]:
    """Who scores an order of this business now, and the bundle to hand it.

    With no live model that is the worker and the examples that are switched on. `trial` models stand in
    for the live ones of their jobs, for a try on past orders. A live model that cannot answer any more
    steps down here, and that is committed.
    """
    chosen = {row.job: row for row in await live_models(session, workspace) if row.job in ORDER_JOBS}
    chosen |= {row.job: row for row in trial if row.job in ORDER_JOBS}
    trained: dict[str, Fitted] = {}
    reader: TrainedModel | None = None
    for job, row in chosen.items():
        try:
            if job == "problem" and not set(row.recipe["classes"]) <= set(policy.class_definitions):
                raise ValueError("its problems are no longer all in the policy")
            if row.family in READERS:
                if reader is None or job == "problem":
                    reader = row
            else:
                model = await fitted(session, workspace, policy, row, gpu)
                trained[job] = model
                if model.differs and row.status == "live":
                    model.differs = False
                    record(
                        session,
                        "model_refit_differs",
                        SYSTEM,
                        workspace,
                        job=row.job,
                        target=row.target,
                        family=row.family,
                        number=row.number,
                    )
                    await session.commit()
        except (WorkerUnavailable, WorkerRejected, SQLAlchemyError):
            raise
        except Exception:
            logger.warning("A live model stepped down: job %s", job, exc_info=True)
            if row not in trial:
                row.status = "past"
                record_step_down(session, SYSTEM, workspace, row.job, row.target, row.number)
                await session.commit()
    if reader is not None:
        bundle = await reader_bundle(session, workspace, policy, reader)
    else:
        bundle = await live_bundle(session, workspace, policy)
    return (LiveScorer(gpu, policy, trained) if trained else gpu), bundle
