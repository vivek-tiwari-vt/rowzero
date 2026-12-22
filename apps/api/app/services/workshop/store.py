"""The workshop's memory: data versions, models, which one is live, and one answer from any of them."""

import csv
import io
import time
import uuid
from collections import Counter, defaultdict
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import DataVersion, TrainedModel, Workspace
from app.schemas.workshop import (
    DataOut,
    DataVersionOut,
    GoLive,
    JobBoard,
    ModelOut,
    ModelsOut,
    PredictOut,
)
from app.services.access import Viewer
from app.services.activity import _cell, record, utc
from app.services.gpu_client import GpuClient
from app.services.workshop import live
from app.services.workshop.checks import JobResult
from app.services.workshop.models import READERS
from app.services.workshop.pool import Pool, collect, learnable_columns
from app.services.workspaces import Conflict, NotFound, Rejected, active_policy


async def next_number(session: AsyncSession, table: type, *where: Any) -> int:
    return (await session.scalar(select(func.max(table.number)).where(*where)) or 0) + 1


async def save_run(
    session: AsyncSession, workspace: Workspace, pool: Pool, results: list[JobResult]
) -> list[TrainedModel]:
    """One data version and one tested model for each job. The first result is the one the version describes.

    The caller commits.
    """
    first = results[0]
    positions = {id(row): i for i, row in enumerate(pool.rows)}
    by_problem: dict[str, Counter] = defaultdict(Counter)
    for row in first.rows:
        if row.label:
            by_problem[row.label][row.origin] += 1
    data = DataVersion(
        id=uuid.uuid4(),
        workspace_id=workspace.id,
        number=await next_number(session, DataVersion, DataVersion.workspace_id == workspace.id),
        rows=[asdict(row) for row in pool.rows],
        removed=sum(f.rows for f in first.findings if f.action == "removed"),
        report={
            "kept": len(first.rows),
            "kept_rows": [positions[id(row)] for row in first.rows],
            "by_origin": Counter(row.origin for row in first.rows),
            "by_problem": by_problem,
            "findings": [f.model_dump(mode="json") for f in first.findings],
            "made_up": first.made_up.model_dump(mode="json") if first.made_up else None,
            "map": [point.model_dump(mode="json") for point in first.map],
        },
    )
    session.add(data)
    await session.flush()
    models = []
    for result in results:
        row = TrainedModel(
            id=uuid.uuid4(),
            created_at=datetime.now(UTC),
            workspace_id=workspace.id,
            data_version_id=data.id,
            job=result.job,
            target=result.target,
            number=await next_number(
                session,
                TrainedModel,
                TrainedModel.workspace_id == workspace.id,
                TrainedModel.job == result.job,
                TrainedModel.target == result.target,
            ),
            family=result.family,
            recipe=result.recipe | {"kept": [positions[id(r)] for r in result.rows]},
            uses_made_up=result.uses_made_up,
            status="tested",
            results={
                "training_rows": result.training_rows,
                "check": result.check.model_dump(),
                "exam": result.exam.model_dump(mode="json") if result.exam else None,
                "verdict": result.verdict.model_dump() if result.verdict else None,
                "families": [
                    {"family": f.family, "score": f.check.value, "engines": sorted(f.engines)}
                    for f in result.families
                ],
            },
            fingerprint=result.fingerprint,
        )
        session.add(row)
        models.append(row)
    await session.flush()
    return models


async def go_live(session: AsyncSession, actor: Viewer, workspace: Workspace, body: GoLive) -> None:
    """Puts a model to work, or with no id gives the job back to the built-in model. The caller commits.

    The NVIDIA model reads one set of rows, so putting one live sends an NVIDIA model of another data
    version, live for another job, back to `past`.
    """
    job = (
        TrainedModel.workspace_id == workspace.id,
        TrainedModel.job == body.job,
        TrainedModel.target == body.target,
    )
    chosen = None
    if body.model_id is not None:
        chosen = await session.scalar(select(TrainedModel).where(TrainedModel.id == body.model_id, *job))
        if chosen is None:
            raise NotFound(f"No model of this job has the id {body.model_id}.")
    demoted = await session.execute(
        update(TrainedModel)
        .where(*job, TrainedModel.status == "live", TrainedModel.id != body.model_id)
        .values(status="past")
    )
    changed = demoted.rowcount
    if chosen is not None:
        try:
            promoted = await session.execute(
                update(TrainedModel)
                .where(TrainedModel.id == chosen.id, TrainedModel.status != "live")
                .values(status="live", went_live_at=datetime.now(UTC))
            )
        except IntegrityError:
            await session.rollback()
            raise Conflict("Another model went live for this job just now.") from None
        changed += promoted.rowcount
        # A column model never answers orders, so what it reads is nobody else's concern.
        if chosen.family in READERS and chosen.job in ("problem", "amount"):
            others = await session.execute(
                update(TrainedModel)
                .where(
                    TrainedModel.workspace_id == workspace.id,
                    TrainedModel.status == "live",
                    TrainedModel.family.in_(READERS),
                    TrainedModel.job.in_(("problem", "amount")),
                    TrainedModel.data_version_id != chosen.data_version_id,
                )
                .values(status="past")
                .returning(TrainedModel.job, TrainedModel.target, TrainedModel.number)
            )
            for other in others.all():
                live.record_step_down(session, actor, workspace, *other)
    if changed:
        record(
            session,
            "model_went_live",
            actor,
            workspace,
            job=body.job,
            target=body.target,
            family=chosen.family if chosen else None,
            number=chosen.number if chosen else None,
        )


def model_out(row: TrainedModel, data_number: int) -> ModelOut:
    return ModelOut(
        id=row.id,
        job=row.job,
        target=row.target,
        number=row.number,
        family=row.family,
        uses_made_up=row.uses_made_up,
        status=row.status,
        data_number=data_number,
        training_rows=row.results["training_rows"],
        check=row.results["check"],
        exam=row.results["exam"],
        verdict=row.results["verdict"],
        created_at=utc(row.created_at),
        went_live_at=utc(row.went_live_at) if row.went_live_at else None,
    )


async def models_out(session: AsyncSession, workspace: Workspace) -> ModelsOut:
    """One board per job, the standard jobs first, best check first within each."""
    policy = await active_policy(session, workspace)
    found = await session.execute(
        select(TrainedModel, DataVersion.number)
        .join(DataVersion, DataVersion.id == TrainedModel.data_version_id)
        .where(TrainedModel.workspace_id == workspace.id)
        .order_by(TrainedModel.created_at.desc())
    )
    boards: dict[tuple[str, str], list[ModelOut]] = {("problem", policy.target_column): []}
    if policy.regression_column:
        boards["amount", policy.regression_column] = []
    boards["new_kind", policy.target_column] = []
    for row, data_number in found:
        boards.setdefault((row.job, row.target), []).append(model_out(row, data_number))
    return ModelsOut(
        boards=[
            JobBoard(
                job=job,
                target=target,
                live_id=next((m.id for m in models if m.status == "live"), None),
                models=sorted(models, key=lambda m: -m.check.value),
            )
            for (job, target), models in boards.items()
        ],
        learnable_columns=learnable_columns(await collect(session, workspace, policy)),
    )


async def data_out(session: AsyncSession, workspace: Workspace) -> DataOut:
    pool = await collect(session, workspace, await active_policy(session, workspace))
    versions = list(
        await session.scalars(
            select(DataVersion)
            .where(DataVersion.workspace_id == workspace.id)
            .order_by(DataVersion.number.desc())
        )
    )
    seen = {row["source_id"] for row in versions[0].rows} if versions else set()
    return DataOut(
        available=Counter(row.origin for row in pool.rows),
        exam_rows=len(pool.exam),
        new_since_last=sum(row.source_id not in seen for row in pool.rows),
        versions=[
            DataVersionOut(
                id=v.id,
                number=v.number,
                created_at=utc(v.created_at),
                removed=v.removed,
                **{name: value for name, value in v.report.items() if name != "kept_rows"},
            )
            for v in versions
        ],
    )


def data_csv(data: DataVersion) -> str:
    """The rows a version learned from, without those its checks removed, as they are stored: personal
    details were replaced on the way in."""
    rows = [data.rows[i] for i in data.report["kept_rows"]]
    columns = list(dict.fromkeys(name for row in rows for name in row["values"]))
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([_cell(name) for name in columns] + ["problem", "amount", "origin"])
    for row in rows:
        cells = [row["values"].get(name) for name in columns]
        cells += [row["label"], row["amount"], row["origin"]]
        writer.writerow([c if isinstance(c, int | float) else _cell(c) for c in cells])
    return out.getvalue()


async def predict(
    session: AsyncSession,
    workspace: Workspace,
    row: TrainedModel,
    values: dict[str, Any],
    gpu: GpuClient,
) -> PredictOut:
    """One tested model's answer for one row, already masked."""
    policy = await active_policy(session, workspace)
    model = await live.fitted(session, workspace, policy, row, gpu)
    if missing := sorted(set(model.task.kinds) - set(values)):
        raise Rejected(f"The row is missing these columns: {missing}.")
    await session.commit()
    started = time.perf_counter()
    [said] = await model.model.answers([values])
    ms = (time.perf_counter() - started) * 1000
    out: dict[str, Any] = {"model_id": row.id, "ms": ms}
    if row.job == "new_kind":
        out["answer"] = live.odd_score(float(said), model.recipe["line"], policy.ood_threshold)
    elif model.task.numeric:
        out["answer"] = float(said)
        out["low"], out["high"] = live.span(float(said), model.recipe["miss"])
    else:
        out["answer"] = model.task.classes[int(said.argmax())]
        out["chances"] = dict(zip(model.task.classes, said.tolist(), strict=True))
    return PredictOut(**out)
