import base64
import uuid
from datetime import datetime

from sqlalchemy import ColumnElement, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    AnchorRow,
    ArenaRun,
    Base,
    DemoSeed,
    OwnAi,
    OwnExample,
    OwnModel,
    Policy,
    Row,
    Span,
    StreamDecision,
    WorkflowRun,
    Workspace,
    WorkspaceRow,
)
from app.schemas.api import (
    AnchorOut,
    ArenaRunRecord,
    DecisionOut,
    DecisionPage,
    LaneMetrics,
    PolicyOut,
    WorkspaceKpis,
    WorkspaceSummary,
)
from app.schemas.gpu import MIN_ANCHORS, GPUContextBundle
from app.services.access import Forbidden, Viewer, can_see, is_owner, is_public
from app.services.activity import utc
from app.services.context_bundle import build_bundle

RECENT_DECISIONS = 50
# Kept per number of examples, so that no point of the curve by examples can disappear.
RECENT_ARENA_RUNS = 5
# Versions of a business's rules kept beside those that something stored still names.
KEPT_POLICIES = 50
NO_ACTION = "no_action"
WAITING = "awaiting_approval"
EXECUTED = ("auto_executed", "approved")


class NotFound(LookupError):
    pass


class Conflict(RuntimeError):
    pass


class Rejected(ValueError):
    pass


async def get_workspace(session: AsyncSession, slug: str, viewer: Viewer) -> Workspace:
    workspace = await session.scalar(select(Workspace).where(Workspace.slug == slug))
    if workspace is None or not can_see(workspace, viewer):
        raise NotFound(f"No workspace has the slug {slug!r}.")
    return workspace


async def active_policy(session: AsyncSession, workspace: Workspace) -> Policy:
    policy = (
        await session.scalars(
            select(Policy)
            .where(Policy.workspace_id == workspace.id, Policy.is_active)
            .order_by(Policy.version.desc())
        )
    ).first()
    if policy is None:  # only when the business was removed after it was loaded
        raise NotFound(f"The business {workspace.slug!r} was removed.")
    return policy


async def prune_policies(session: AsyncSession, workspace: Workspace) -> None:
    """Removes old versions of the rules: all but the newest 50, the first, the one in force, and each one
    that a stored order or the demo's seed names."""
    seeded = await session.scalar(select(DemoSeed.state).where(DemoSeed.workspace_id == workspace.id))
    mine = Policy.workspace_id == workspace.id
    newest = select(Policy.id).where(mine).order_by(Policy.version.desc()).limit(KEPT_POLICIES)
    await session.execute(
        delete(Policy).where(
            mine,
            ~Policy.is_active,
            # A demo that was never laid out is put back to its first version.
            Policy.version.not_in((1, (seeded or {}).get("policy_version", 1))),
            Policy.id.not_in(newest),
            Policy.id.not_in(
                select(StreamDecision.policy_id).where(StreamDecision.workspace_id == workspace.id)
            ),
        )
    )


async def enabled_anchors(session: AsyncSession, workspace: Workspace) -> list[AnchorRow]:
    return list(
        await session.scalars(
            select(AnchorRow)
            .where(AnchorRow.workspace_id == workspace.id, AnchorRow.is_enabled)
            .order_by(AnchorRow.created_at, AnchorRow.id)
        )
    )


async def all_anchors(session: AsyncSession, workspace: Workspace) -> list[AnchorRow]:
    return list(
        await session.scalars(
            select(AnchorRow)
            .where(AnchorRow.workspace_id == workspace.id)
            .order_by(AnchorRow.created_at, AnchorRow.id)
        )
    )


def check_enough_examples(policy: Policy, enabled: list[AnchorRow]) -> None:
    """Raises Conflict, in words for a person, when the model could not learn from these examples."""
    if len(enabled) < MIN_ANCHORS:
        raise Conflict(f"The model needs at least {MIN_ANCHORS} examples. Switch another one on first.")
    column = policy.regression_column
    if column and sum(isinstance(a.row_payload.get(column), int | float) for a in enabled) < MIN_ANCHORS:
        raise Conflict(
            f"The model needs at least {MIN_ANCHORS} examples with an amount. Switch another one on first."
        )


async def live_bundle(session: AsyncSession, workspace: Workspace, policy: Policy) -> GPUContextBundle:
    return build_bundle(workspace, policy, await enabled_anchors(session, workspace))


async def rows_of(session: AsyncSession, workspace: Workspace, split: str) -> list[WorkspaceRow]:
    return list(
        await session.scalars(
            select(WorkspaceRow)
            .where(WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.split == split)
            .order_by(WorkspaceRow.position)
        )
    )


async def get_owned[T: Row](
    session: AsyncSession, table: type[T], row_id: uuid.UUID, viewer: Viewer, change: bool = False
) -> tuple[T, Workspace]:
    """A row of any table with a `workspace_id`, and its business. Not found when the viewer may not see it.

    A row with owners of its own, or of an own AI, must pass on those too. One without an owner is ready-made:
    everyone may look at it, and with `change` it is refused.
    """
    found = (
        await session.execute(
            select(table, Workspace)
            .join(Workspace, Workspace.id == table.workspace_id)
            .where(table.id == row_id)
        )
    ).first()
    if found is None or not can_see(found[1], viewer):
        raise NotFound(f"Nothing has the id {row_id}.")
    row = found[0]
    own_ai_id = getattr(row, "own_ai_id", None)
    owned = await session.get(OwnAi, own_ai_id) if own_ai_id else row
    if hasattr(row, "owner_team_id") or own_ai_id:
        is_mine = owned is not None and (viewer.kind == "system" or is_owner(owned, viewer))
        if not is_mine and not (owned is not None and is_public(owned)):
            raise NotFound(f"Nothing has the id {row_id}.")
        if change and not is_mine:
            if own_ai_id:
                raise NotFound(f"Nothing has the id {row_id}.")
            raise Forbidden("This one is ready-made and everyone shares it. Make a copy to work on.")
    return row, found[1]


async def get_decision(
    session: AsyncSession, decision_id: uuid.UUID, viewer: Viewer
) -> tuple[StreamDecision, Workspace]:
    return await get_owned(session, StreamDecision, decision_id, viewer)


async def visible_workspaces(session: AsyncSession, viewer: Viewer) -> list[Workspace]:
    every = await session.scalars(select(Workspace).order_by(Workspace.created_at, Workspace.slug))
    return [workspace for workspace in every if can_see(workspace, viewer)]


async def delete_workspace(session: AsyncSession, workspace: Workspace) -> None:
    """Removes the business and every row that names it, children before what they point to."""
    # A row saved while the deletes run would break a foreign key on Postgres; this makes writers wait.
    await session.execute(select(Workspace.id).where(Workspace.id == workspace.id).with_for_update())
    mine = select(OwnAi.id).where(OwnAi.workspace_id == workspace.id)
    for table in (OwnExample, OwnModel):
        await session.execute(delete(table).where(table.own_ai_id.in_(mine)))
    for table in reversed(Base.metadata.sorted_tables):
        if "workspace_id" in table.c:
            await session.execute(delete(table).where(table.c.workspace_id == workspace.id))
    await session.execute(delete(Workspace).where(Workspace.id == workspace.id))


async def remove_own_ais(session: AsyncSession, own_ai_ids: list[uuid.UUID]) -> None:
    """Removes own AIs with their examples, models and runs. Their machines must be stopped first; the rows of
    what was rented stay, because the money was spent."""
    # Without its run a step no longer reads as the owner's (`activity.visible`).
    traces = select(WorkflowRun.trace_id).where(WorkflowRun.own_ai_id.in_(own_ai_ids))
    await session.execute(delete(Span).where(Span.trace_id.in_(traces)))
    for table in (OwnExample, OwnModel, WorkflowRun):
        await session.execute(delete(table).where(table.own_ai_id.in_(own_ai_ids)))
    await session.execute(delete(OwnAi).where(OwnAi.id.in_(own_ai_ids)))


def _orders(workspace: Workspace, waiting: bool = False) -> list[ColumnElement[bool]]:
    """The conditions for a business's orders, or for only those a person must decide."""
    wanted = [StreamDecision.workspace_id == workspace.id]
    if waiting:
        wanted.append(StreamDecision.execution_status == WAITING)
    return wanted


async def _newest(session: AsyncSession, limit: int, *wanted: ColumnElement[bool]) -> list[StreamDecision]:
    return list(
        await session.scalars(
            select(StreamDecision)
            .where(*wanted)
            .order_by(StreamDecision.created_at.desc(), StreamDecision.id)
            .limit(limit)
        )
    )


async def _count(session: AsyncSession, *wanted: ColumnElement[bool]) -> int:
    return await session.scalar(select(func.count()).select_from(StreamDecision).where(*wanted))


def page_mark(created_at: datetime, decision_id: uuid.UUID) -> str:
    """Where a page ended, as text the caller only hands back."""
    return base64.urlsafe_b64encode(f"{utc(created_at).isoformat()}|{decision_id.hex}".encode()).decode()


def read_page_mark(mark: str) -> tuple[datetime, uuid.UUID]:
    try:
        moment, decision_id = base64.urlsafe_b64decode(mark).decode().split("|")
        return utc(datetime.fromisoformat(moment)), uuid.UUID(decision_id)
    except (ValueError, OverflowError) as error:
        raise Rejected("The value of 'after' is not one that 'next' gave. Start again without it.") from error


async def recent_decisions(session: AsyncSession, workspace: Workspace) -> list[StreamDecision]:
    return await _newest(session, RECENT_DECISIONS, *_orders(workspace))


async def decision_page(
    session: AsyncSession, workspace: Workspace, waiting: bool, after: str | None, limit: int
) -> DecisionPage:
    """Newest first, from the order after the one `after` marks."""
    matching = _orders(workspace, waiting)
    older = []
    if after is not None:
        moment, decision_id = read_page_mark(after)
        # The first condition alone bounds the index scan; the second steps over orders already given.
        older = [
            StreamDecision.created_at <= moment,
            or_(StreamDecision.created_at < moment, StreamDecision.id > decision_id),
        ]
    rows = await _newest(session, limit + 1, *matching, *older)
    last = rows[limit - 1] if len(rows) > limit else None
    return DecisionPage(
        decisions=[decision_out(row, workspace) for row in rows[:limit]],
        total=await _count(session, *matching),
        next=page_mark(last.created_at, last.id) if last else None,
    )


async def recent_arena_runs(session: AsyncSession, workspace: Workspace) -> list[ArenaRunRecord]:
    newest = (
        func.row_number()
        .over(partition_by=ArenaRun.anchor_count, order_by=(ArenaRun.created_at.desc(), ArenaRun.id))
        .label("newest")
    )
    ranked = select(ArenaRun.id, newest).where(ArenaRun.workspace_id == workspace.id).subquery()
    runs = await session.scalars(
        select(ArenaRun)
        .join(ranked, ranked.c.id == ArenaRun.id)
        .where(ranked.c.newest <= RECENT_ARENA_RUNS)
        .order_by(ArenaRun.created_at.desc(), ArenaRun.id)
    )
    return [
        ArenaRunRecord(
            run_id=run.id,
            created_at=run.created_at,
            anchor_count=run.anchor_count,
            test_row_count=run.test_row_count,
            lanes=[
                LaneMetrics.model_validate(metrics)
                for metrics in (run.xgboost_metrics, run.csv_llm_metrics, run.rowzero_metrics)
            ],
        )
        for run in runs
    ]


def policy_out(policy: Policy) -> PolicyOut:
    return PolicyOut(
        version=policy.version,
        natural_language_rules=policy.natural_language_rules,
        target_column=policy.target_column,
        regression_column=policy.regression_column,
        class_definitions=policy.class_definitions,
        safe_classes=policy.safe_classes,
        risk_threshold=policy.risk_threshold,
        ood_threshold=policy.ood_threshold,
        execution_mode=policy.execution_mode,
        auto_approve_max_cost_usd=float(policy.auto_approve_max_cost_usd),
    )


def anchor_out(anchor: AnchorRow) -> AnchorOut:
    return AnchorOut.model_validate(anchor, from_attributes=True)


def decision_out(decision: StreamDecision, workspace: Workspace) -> DecisionOut:
    fields = {name: getattr(decision, name) for name in DecisionOut.model_fields if name != "workspace_slug"}
    times = {"created_at": utc(decision.created_at)}
    if decision.acted_at:
        times["acted_at"] = utc(decision.acted_at)
    return DecisionOut.model_validate(fields | times | {"workspace_slug": workspace.slug})


async def workspace_kpis(session: AsyncSession, workspace: Workspace) -> WorkspaceKpis:
    """Totals over every stored decision. Summed in Python so it reads the same on SQLite and Postgres."""
    stored = (
        await session.execute(
            select(StreamDecision.execution_status, StreamDecision.executed_action).where(
                StreamDecision.workspace_id == workspace.id
            )
        )
    ).all()
    executed = [action for status, action in stored if status in EXECUTED]
    return WorkspaceKpis(
        rows_scored=len(stored),
        risky_rows=sum(status != NO_ACTION for status, _ in stored),
        actions_executed=len(executed),
        net_value_saved_usd=sum(action["delta_ev_usd"] for action in executed),
    )


async def summary(session: AsyncSession, workspace: Workspace, is_yours: bool = False) -> WorkspaceSummary:
    policy = await active_policy(session, workspace)
    anchors = await session.scalar(
        select(func.count())
        .select_from(AnchorRow)
        .where(AnchorRow.workspace_id == workspace.id, AnchorRow.is_enabled)
    )
    return WorkspaceSummary(
        slug=workspace.slug,
        name=workspace.name,
        industry_template=workspace.industry_template,
        value_at_risk_column=workspace.value_at_risk_column,
        anchor_count=anchors,
        execution_mode=policy.execution_mode,
        policy_version=policy.version,
        is_yours=is_yours,
        is_stopped=workspace.is_stopped,
        waiting=await _count(session, *_orders(workspace, waiting=True)),
        is_sample=is_public(workspace),
    )


async def replayed_rows(session: AsyncSession, workspace: Workspace) -> dict[str, WorkspaceRow]:
    """The stored rows that replayed orders come from, by order name."""
    return {row.external_row_id: row for row in await rows_of(session, workspace, "stream")}


def ending(answered: str | None, order: str, payload: dict, replayed: dict[str, WorkspaceRow]) -> str | None:
    """How an order truly ended: what a person answered, else what is stored with the row it replays.

    A row of the same name with other values is another order.
    """
    if answered:
        return answered
    row = replayed.get(order)
    return row.ground_truth_label if row and row.masked_payload == payload else None


def owned_by(who: Viewer) -> dict[str, object]:
    """The owner columns of what `who` adds."""
    if who.team is not None:
        return {"owner_team_id": who.team.id}
    return {"owner_guest_hash": who.guest_hash}


async def check_held(
    session: AsyncSession, model: type[Workspace] | type[OwnAi], who: Viewer, most: int, refusal: str
) -> None:
    """Raises Rejected when the owner of `who` holds more than `most` of `model`, counting what this
    transaction added: flush first. Requests made at the same time are then counted one after another."""
    owner = owned_by(who)
    # SQLite lets one transaction write at a time; Postgres needs to be told.
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(select(func.pg_advisory_xact_lock(func.hashtext(str(owner)))))
    mine = [getattr(model, name) == value for name, value in owner.items()]
    if await session.scalar(select(func.count()).select_from(model).where(*mine)) > most:
        raise Rejected(refusal)
