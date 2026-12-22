"""The apps page: every app a fix can go to, and the other parts the product is connected to or not."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Delivery, Workspace
from app.schemas.apps import AppOut, State
from app.schemas.record import PartOut
from app.services.activity import utc
from app.services.connectors import SENDERS, TOOLS, state_of
from app.services.deliveries import switched
from app.services.health import engine_state

GROUPS = {"order_sheet": "record"}
# Parts whose state comes from the health checks: app -> (part, group).
CHECKED = {
    "token_factory": ("ai", "think"),
    "object_store": ("storage", "record"),
}
FROM_HEALTH = {"running": "ready", "slow": "ready", "down": "failing", "not_connected": "needs_key"}
# Parts with a fixed answer: app -> (group, state, why).
FIXED = {
    "decision_model": ("think", "needs_key", "Not connected: needs an NVIDIA GPU."),
    "hugging_face": ("learn", "ready", "Open models can be read without an account."),
}


async def apps_of(
    session: AsyncSession,
    workspace: Workspace,
    parts: list[PartOut],
    nebius_project_id: str,
    engine: str | None,
    web: State,
    tracing: State,
) -> list[AppOut]:
    """`engine` is the one that last answered; `web` and `tracing` are those parts' states and why."""
    sent = (
        await session.execute(
            select(Delivery.app, Delivery.status, Delivery.updated_at)
            .where(Delivery.workspace_id == workspace.id, Delivery.status.in_(("sent", "failed", "unsure")))
            .order_by(Delivery.updated_at)
        )
    ).all()
    on = await switched(session, workspace)

    def row(app: str, group: str, state: str, detail: str, is_on: bool, can_switch: bool = False) -> AppOut:
        mine = [(status, at) for name, status, at in sent if name == app]
        return AppOut(
            app=app,
            group=group,
            state=state,
            is_on=is_on,
            can_switch=can_switch,
            detail=detail,
            sent=sum(status == "sent" for status, _ in mine),
            failed=sum(status == "failed" for status, _ in mine),
            last_used_at=utc(mine[-1][1]) if mine else None,
        )

    out = []
    for name in SENDERS:
        state, detail = state_of(name, workspace)
        if state == "ready":
            last = next((status for n, status, _ in reversed(sent) if n == name), None)
            state = "off" if not on[name] else "failing" if last in ("failed", "unsure") else "ready"
            if state == "failing" and name in TOOLS:
                detail = "The last message did not clearly arrive."
        out.append(row(name, GROUPS.get(name, "act"), state, detail, on[name], can_switch=True))
    by_part = {part.part: part for part in parts}
    model = by_part["model"]
    if model.state == "down":
        state, detail = "failing", model.detail
    else:
        state, detail = engine_state(engine)
    out.append(row("nvidia_tabular", "think", state, detail, state != "needs_key"))
    for name, (part, group) in CHECKED.items():
        state = FROM_HEALTH[by_part[part].state]
        out.append(row(name, group, state, by_part[part].detail, state != "needs_key"))
    for name, group, (state, detail) in (
        ("web_research", "learn", web),
        ("tracing_export", "record", tracing),
    ):
        out.append(row(name, group, state, detail, state == "ready"))
    for name, (group, state, detail) in FIXED.items():
        out.append(row(name, group, state, detail, state == "ready"))
    project = "ready" if nebius_project_id else "needs_key"
    why = "The Nebius project is set." if nebius_project_id else "Not connected: needs a Nebius project."
    out.append(row("nebius_gpu", "learn", project, why, bool(nebius_project_id)))
    return out
