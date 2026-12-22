"""The workflow engine (spec 7): a run is a row, each step one async function `step(context) -> facts`.

The row is saved after every step and published as `workflow_step`. Asking a person is a state of the row,
not a waiting task. A kind joins by putting a `Kind` into `REGISTRY`.
"""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from time import perf_counter
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import AnchorRow, StreamDecision, User, Workflow, WorkflowRun, Workspace
from app.schemas.accounts import Permission
from app.schemas.record import Actor
from app.schemas.workflows import (
    STEPS,
    WorkflowAnswer,
    WorkflowKind,
    WorkflowOut,
    WorkflowRunOut,
    WorkflowSettings,
    WorkflowStart,
    WorkflowStep,
    WorkflowStepName,
    WorkflowUpdate,
)
from app.services.access import SYSTEM, Viewer, is_public
from app.services.activity import record, utc
from app.services.deliveries import Sender
from app.services.gpu_client import GpuClient, WorkerRejected, WorkerUnavailable
from app.services.health import Health
from app.services.tracing import describe, recorder
from app.services.workshop.pool import CORRECTIONS
from app.services.workspaces import Conflict, NotFound, Rejected

UNFINISHED = ("running", "needs_you")
PROGRESS_EVERY_S = 0.25
RESTARTED = "The server restarted."
logger = logging.getLogger(__name__)

Step = Callable[["Context"], Awaitable[dict[str, Any]]]


@dataclass(frozen=True)
class Kind:
    """One workflow. `steps` holds a function for every name in `STEPS[kind]`.

    A step in `resumable` is run again after a restart if it had stored facts with `Context.save`.
    Without `general` the general run address refuses the kind.
    """

    steps: dict[WorkflowStepName, Step]
    permission: Permission
    defaults: WorkflowSettings = field(default_factory=WorkflowSettings)
    resumable: frozenset[WorkflowStepName] = frozenset()
    general: bool = True


REGISTRY: dict[WorkflowKind, Kind] = {}


class NeedsYou(Exception):
    """A step raises this to stop and ask; `facts` say what a yes would do."""

    def __init__(self, facts: dict[str, Any]) -> None:
        super().__init__("needs you")
        self.facts = facts


class Stopped(Exception):
    """The row was stopped or removed from outside while the run was working."""


@dataclass
class Context:
    """What a step works with.

    `state` is stored on the run and lasts; `memory` is gone after a restart or once the run has asked.
    """

    engine: "Engine"
    run_id: uuid.UUID
    kind: WorkflowKind
    workspace_id: uuid.UUID
    slug: str
    actor: Viewer
    settings: WorkflowSettings
    args: dict[str, Any]
    state: dict[str, Any]
    steps: list[WorkflowStep]
    memory: dict[str, Any] = field(default_factory=dict)
    step: WorkflowStep | None = None
    published: float = 0.0
    stopped: bool = False

    def check_stopped(self) -> None:
        """For a step's loop: ends the work once a person has stopped the run."""
        if self.stopped:
            raise Stopped

    def facts(self, name: WorkflowStepName) -> dict[str, Any]:
        return next(s.facts for s in self.steps if s.name == name)

    def approved(self) -> bool:
        """Whether a person has said yes to this step."""
        return self.state.get("approved") == self.step.name

    async def workspace(self, session: AsyncSession) -> Workspace:
        workspace = await session.get(Workspace, self.workspace_id)
        if workspace is None:
            raise NotFound("The business was removed.")
        return workspace

    def progress(self, facts: dict[str, Any]) -> None:
        """Shows figures of the running step to whoever watches, a few times a second at most.

        Raises `Stopped` once a person has stopped the run, which unwinds the work that reports here."""
        self.check_stopped()
        self.step.facts = dict(facts)
        if perf_counter() - self.published >= PROGRESS_EVERY_S:
            self.published = perf_counter()
            self.engine.show_progress(self)

    async def save(self, facts: dict[str, Any]) -> None:
        """Stores figures of the running step now, such as the id a restart picks it up by."""
        self.step.facts = dict(facts)
        await self.engine.save(self)


def reason_of(error: Exception) -> str:
    if isinstance(error, NotFound | Conflict | Rejected):
        return str(error)[:200]
    if isinstance(error, WorkerUnavailable):
        return "No GPU worker answered."
    if isinstance(error, WorkerRejected):
        return f"The GPU worker refused the request: {error.for_record}."[:200]
    return describe(error)


def run_out(row: WorkflowRun, slug: str, viewer: Viewer, name: str | None = None) -> WorkflowRunOut:
    return WorkflowRunOut(
        id=row.id,
        kind=row.kind,
        workspace_slug=slug,
        trigger=row.trigger,
        started_by=Actor(
            kind=row.actor_kind,
            name=name,
            is_you=viewer.user is not None and row.user_id == viewer.user.id,
        ),
        status=row.status,
        started_at=utc(row.created_at),
        finished_at=utc(row.finished_at) if row.finished_at else None,
        trace_id=row.trace_id,
        steps=row.steps,
    )


class Engine:
    """Every run of this process. One run per business at a time, and one training in the whole process."""

    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        gpu: GpuClient,
        streams: Any,
        sender: Sender,
        health: Health,
        ceiling_usd: float,
    ) -> None:
        self.sessions = sessions
        self.gpu = gpu
        self.streams = streams
        self.sender = sender
        self.health = health
        self.ceiling_usd = ceiling_usd
        self.training = asyncio.Semaphore(1)
        self.claiming = asyncio.Lock()
        self.tasks: dict[uuid.UUID, asyncio.Task] = {}
        # The steps of runs at work, which are ahead of their rows while a step reports progress.
        self.working: dict[uuid.UUID, Context] = {}

    async def close(self) -> None:
        for task in list(self.tasks.values()):
            task.cancel()
        await asyncio.gather(*self.tasks.values(), return_exceptions=True)

    async def settings_of(
        self, session: AsyncSession, workspace: Workspace, kind: WorkflowKind
    ) -> tuple[bool, WorkflowSettings]:
        row = await session.scalar(
            select(Workflow).where(Workflow.workspace_id == workspace.id, Workflow.kind == kind)
        )
        if row is None:
            return True, REGISTRY[kind].defaults
        return row.is_on, WorkflowSettings.model_validate(row.settings)

    def kind_of(self, kind: WorkflowKind) -> Kind:
        found = REGISTRY.get(kind)
        if found is None or not found.general:
            raise Rejected("Start it from your own AI.")
        return found

    async def update(
        self,
        session: AsyncSession,
        actor: Viewer,
        workspace: Workspace,
        kind: WorkflowKind,
        body: WorkflowUpdate,
    ) -> None:
        """The caller commits."""
        self.kind_of(kind)
        row = await session.scalar(
            select(Workflow).where(Workflow.workspace_id == workspace.id, Workflow.kind == kind)
        )
        if row is None:
            row = Workflow(workspace_id=workspace.id, kind=kind)
            session.add(row)
        row.is_on = body.is_on
        row.settings = body.settings.model_dump()
        record(session, "workflow_changed", actor, workspace, workflow=kind, is_on=body.is_on)

    async def outputs(
        self, session: AsyncSession, workspace: Workspace, rows: list[WorkflowRun], viewer: Viewer
    ) -> list[WorkflowRunOut]:
        ids = {row.user_id for row in rows if row.user_id}
        users = await session.scalars(select(User).where(User.id.in_(ids)))
        # A name is given only for a member of the viewer's own team.
        names = {u.id: u.name for u in users if viewer.team and u.team_id == viewer.team.id}
        out = []
        for row in rows:
            made = run_out(row, workspace.slug, viewer, names.get(row.user_id))
            if (context := self.working.get(row.id)) and row.status == "running":
                made.steps = [step.model_copy() for step in context.steps]
            out.append(made)
        return out

    async def runs(
        self, session: AsyncSession, workspace: Workspace, viewer: Viewer, limit: int = 50
    ) -> list[WorkflowRunOut]:
        """Newest first."""
        rows = await session.scalars(
            select(WorkflowRun)
            .where(WorkflowRun.workspace_id == workspace.id, WorkflowRun.own_ai_id.is_(None))
            .order_by(WorkflowRun.created_at.desc(), WorkflowRun.id)
            .limit(limit)
        )
        return await self.outputs(session, workspace, list(rows), viewer)

    async def listing(self, session: AsyncSession, workspace: Workspace, viewer: Viewer) -> list[WorkflowOut]:
        out = []
        for kind, found in REGISTRY.items():
            if not found.general:
                continue
            is_on, settings = await self.settings_of(session, workspace, kind)
            mine = (WorkflowRun.workspace_id == workspace.id, WorkflowRun.kind == kind)
            last = await session.scalar(
                select(WorkflowRun).where(*mine).order_by(WorkflowRun.created_at.desc()).limit(1)
            )
            out.append(
                WorkflowOut(
                    kind=kind,
                    is_on=is_on,
                    settings=settings,
                    runs=await session.scalar(select(func.count()).select_from(WorkflowRun).where(*mine)),
                    last_run=(await self.outputs(session, workspace, [last], viewer))[0] if last else None,
                )
            )
        return out

    async def seen(self, session: AsyncSession, workspace_id: uuid.UUID) -> dict[str, int]:
        """What the after-corrections and after-orders starts count from."""
        corrections = await session.scalar(
            select(func.count())
            .select_from(AnchorRow)
            .where(AnchorRow.workspace_id == workspace_id, AnchorRow.source.in_(CORRECTIONS))
        )
        orders = await session.scalar(
            select(func.count())
            .select_from(StreamDecision)
            .where(StreamDecision.workspace_id == workspace_id)
        )
        return {"corrections": corrections, "orders": orders}

    async def start(
        self,
        workspace: Workspace,
        kind: WorkflowKind,
        trigger: str,
        actor: Viewer,
        body: WorkflowStart | None = None,
        now: datetime | None = None,
    ) -> uuid.UUID:
        """Claims the business and begins. Conflict while another run of it is unfinished."""
        self.kind_of(kind)
        body = body or WorkflowStart()
        async with self.claiming, self.sessions() as session:
            busy = await session.scalar(
                select(WorkflowRun.id)
                .where(
                    WorkflowRun.workspace_id == workspace.id,
                    WorkflowRun.own_ai_id.is_(None),
                    WorkflowRun.status.in_(UNFINISHED),
                )
                .limit(1)
            )
            if busy:
                raise Conflict("A run of this business is not finished. Let it finish, or answer it.")
            _, settings = await self.settings_of(session, workspace, kind)
            if body.finish_alone is not None:
                settings = settings.model_copy(update={"finish_alone": body.finish_alone})
            row = WorkflowRun(
                id=uuid.uuid4(),
                created_at=now or datetime.now(UTC),
                workspace_id=workspace.id,
                kind=kind,
                trigger=trigger,
                actor_kind=actor.kind,
                user_id=actor.user.id if actor.user else None,
                status="running",
                settings={
                    "settings": settings.model_dump(),
                    "args": body.model_dump(include={"job", "target"}, exclude_none=True),
                    "state": {},
                    "seen": await self.seen(session, workspace.id),
                },
                steps=[WorkflowStep(name=n, status="waiting").model_dump(mode="json") for n in STEPS[kind]],
                trace_id=uuid.uuid4().hex,
            )
            session.add(row)
            record(session, "workflow_started", actor, workspace, trace_id=row.trace_id, workflow=kind)
            await session.commit()
        self.launch(row.id, actor)
        return row.id

    def launch(self, run_id: uuid.UUID, actor: Viewer) -> None:
        task = asyncio.create_task(self.execute(run_id, actor))
        self.tasks[run_id] = task

        def forget(done: asyncio.Task) -> None:
            if self.tasks.get(run_id) is done:
                del self.tasks[run_id]
                self.working.pop(run_id, None)

        task.add_done_callback(forget)

    async def context(self, session: AsyncSession, row: WorkflowRun, actor: Viewer) -> Context:
        workspace = await session.get(Workspace, row.workspace_id)
        return Context(
            engine=self,
            run_id=row.id,
            kind=row.kind,
            workspace_id=workspace.id,
            slug=workspace.slug,
            actor=actor,
            settings=WorkflowSettings.model_validate(row.settings["settings"]),
            args=row.settings["args"],
            state=dict(row.settings["state"]),
            steps=[WorkflowStep.model_validate(step) for step in row.steps],
        )

    def show_progress(self, context: Context) -> None:
        """Publishes the run as last saved, with the running step's figures of this moment."""
        out = context.memory["out"]
        out.steps = [step.model_copy() for step in context.steps]
        self.streams.publish(context.slug, "workflow_step", out)

    async def save(self, context: Context, status: str = "running", line: str | None = None) -> None:
        """Writes the run, with a record line in the same transaction, then publishes it."""
        async with self.sessions() as session:
            row = await session.get(WorkflowRun, context.run_id)
            if row is None or row.status != "running":
                raise Stopped
            row.steps = [step.model_dump(mode="json") for step in context.steps]
            row.settings = row.settings | {"state": dict(context.state)}
            row.status = status
            if status not in UNFINISHED:
                row.finished_at = datetime.now(UTC)
            if line:
                workspace = await context.workspace(session)
                record(
                    session,
                    line,
                    context.actor,
                    workspace,
                    trace_id=row.trace_id,
                    workflow=row.kind,
                )
            await session.commit()
            context.memory["out"] = run_out(row, context.slug, SYSTEM)
        self.streams.publish(context.slug, "workflow_step", context.memory["out"])

    async def execute(self, run_id: uuid.UUID, actor: Viewer) -> None:
        async with self.sessions() as session:
            row = await session.get(WorkflowRun, run_id)
            if row is None:
                return
            context = await self.context(session, row, actor)
            trace_id = row.trace_id
        self.working[run_id] = context
        try:
            with recorder.run("workflow", part="api", workspace_id=context.workspace_id) as run:
                run.trace.id = trace_id
                run.set(workflow=context.kind)
                finished = await self.steps(context)
            if finished and (then := context.state.get("then")):
                await self.follow(context.workspace_id, then)
        except Stopped:
            logger.info("A workflow run was stopped from outside")
        except Exception:
            logger.exception("A workflow run could not be stored")

    async def steps(self, context: Context) -> bool:
        kind = REGISTRY[context.kind]
        for step in context.steps:
            if step.status in ("done", "skipped"):
                continue
            context.step = step
            step.status, step.error = "running", None
            step.started_at = step.started_at or datetime.now(UTC)
            await self.save(context)
            before, started = step.ms or 0.0, perf_counter()
            try:
                with recorder.step("workflow_step", part="api") as timed:
                    timed.set(step=step.name)
                    facts = await kind.steps[step.name](context)
            except NeedsYou as ask:
                step.status, step.facts = "needs_you", ask.facts
                step.ms = before + (perf_counter() - started) * 1000
                context.state.pop("approved", None)
                await self.save(context, "needs_you", "workflow_needs_you")
                return False
            except Stopped:
                raise
            except Exception as error:
                if not isinstance(error, NotFound | Conflict | Rejected | WorkerUnavailable):
                    logger.exception("A workflow step failed: %s", step.name)
                step.status, step.error = "failed", reason_of(error)
                step.ms = before + (perf_counter() - started) * 1000
                skip_waiting(context.steps)
                await self.save(context, "failed", "workflow_failed")
                return False
            step.status, step.facts = "done", facts
            step.ms = before + (perf_counter() - started) * 1000
            await self.save(context)
        await self.save(context, "done", "workflow_finished")
        return True

    async def follow(self, workspace_id: uuid.UUID, kind: WorkflowKind) -> None:
        """Starts the run another run asked for, if the business has that workflow on."""
        async with self.sessions() as session:
            workspace = await session.get(Workspace, workspace_id)
            if workspace is None or not (await self.settings_of(session, workspace, kind))[0]:
                return
        try:
            await self.start(workspace, kind, "workflow", SYSTEM)
        except Conflict:
            logger.info("The follow-up run was not started: another run is unfinished")

    async def answer(
        self,
        session: AsyncSession,
        actor: Viewer,
        row: WorkflowRun,
        workspace: Workspace,
        body: WorkflowAnswer,
    ) -> None:
        """Continues or stops a run that needs a person; a no also stops one at work.

        The second of two answers is a Conflict."""
        answerable = ("needs_you",) if body.go else UNFINISHED
        claimed = await session.execute(
            update(WorkflowRun)
            .where(WorkflowRun.id == row.id, WorkflowRun.status.in_(answerable))
            .values(status="running")
            .execution_options(synchronize_session=False)
        )
        if not claimed.rowcount:
            raise Conflict("This run is not waiting for an answer.")
        await session.refresh(row)
        steps = [WorkflowStep.model_validate(step) for step in row.steps]
        asking = next((step for step in steps if step.status in ("needs_you", "running")), None)
        state = row.settings["state"] | {"answer": body.model_dump()}
        if body.go:
            asking.status = "waiting"
            state["approved"] = asking.name
        else:
            if context := self.working.get(row.id):
                context.stopped = True
            if asking:
                asking.status = "skipped"
            skip_waiting(steps)
            row.status, row.finished_at = "stopped", datetime.now(UTC)
            record(session, "workflow_finished", actor, workspace, workflow=row.kind, stopped=True)
        row.steps = [step.model_dump(mode="json") for step in steps]
        row.settings = row.settings | {"state": state}
        await session.commit()
        self.streams.publish(workspace.slug, "workflow_step", run_out(row, workspace.slug, SYSTEM))
        if body.go:
            self.launch(row.id, actor)

    async def recover(self) -> None:
        """At start-up: a run that was at work is failed, unless its step can be picked up again."""
        async with self.sessions() as session:
            rows = list(await session.scalars(select(WorkflowRun).where(WorkflowRun.status == "running")))
            again = []
            for row in rows:
                steps = [WorkflowStep.model_validate(step) for step in row.steps]
                kind = REGISTRY.get(row.kind)
                at = next((step for step in steps if step.status == "running"), None)
                if kind and at and at.name in kind.resumable and at.facts:
                    again.append(row.id)
                    continue
                if at:
                    at.status, at.error = "failed", RESTARTED
                skip_waiting(steps)
                row.steps = [step.model_dump(mode="json") for step in steps]
                row.status, row.finished_at = "failed", datetime.now(UTC)
                workspace = await session.get(Workspace, row.workspace_id)
                record(session, "workflow_failed", SYSTEM, workspace, workflow=row.kind, restarted=True)
            await session.commit()
        for run_id in again:
            self.launch(run_id, SYSTEM)

    async def due(self, now: datetime) -> None:
        """For the heartbeat: starts the workflows whose corrections, orders or hours have come."""
        async with self.sessions() as session:
            workspaces = list(await session.scalars(select(Workspace).order_by(Workspace.slug)))
        for workspace in workspaces:
            for kind, found in REGISTRY.items():
                if not found.general:
                    continue
                async with self.sessions() as session:
                    trigger = await self.trigger(session, workspace, kind, now)
                if trigger is None:
                    continue
                try:
                    await self.start(workspace, kind, trigger, SYSTEM, now=now)
                except (Conflict, NotFound):
                    logger.info("A due workflow waits: %s", kind)

    async def trigger(
        self, session: AsyncSession, workspace: Workspace, kind: WorkflowKind, now: datetime
    ) -> str | None:
        is_on, settings = await self.settings_of(session, workspace, kind)
        if not is_on:
            return None
        last = await session.scalar(
            select(WorkflowRun)
            .where(WorkflowRun.workspace_id == workspace.id, WorkflowRun.kind == kind)
            .order_by(WorkflowRun.created_at.desc())
            .limit(1)
        )
        current = await self.seen(session, workspace.id)
        for name, after in (("corrections", settings.after_corrections), ("orders", settings.after_orders)):
            before = last.settings["seen"][name] if last else 0
            # Fewer than last time means they were cleared: count from the start again.
            if after and current[name] - (before if current[name] >= before else 0) >= after:
                return name
        hours = settings.every_hours
        # Demo businesses run on a schedule for nobody: only by button.
        if hours and not is_public(workspace):
            if last is None or (now - utc(last.created_at)).total_seconds() >= hours * 3600:
                return "schedule"
        return None


def skip_waiting(steps: list[WorkflowStep]) -> None:
    for step in steps:
        if step.status == "waiting":
            step.status = "skipped"
