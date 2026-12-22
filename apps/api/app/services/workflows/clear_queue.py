""" "Work through the waiting list": the fixes worth the most within the budget, started after a yes."""

from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import StreamDecision, Workspace
from app.services.access import SYSTEM
from app.services.automations import answer
from app.services.workflows.engine import Context, Kind, NeedsYou
from app.services.workshop import fix_plan
from app.services.workspaces import Conflict, NotFound, decision_out, workspace_kpis


def actions_of(decision: StreamDecision) -> list[dict[str, Any]]:
    """The fixes a person can approve, in the order `automations.answer` counts them."""
    return [a for a in (decision.recommended_action, *decision.alternative_actions) if a]


async def waiting(session: AsyncSession, workspace: Workspace) -> list[StreamDecision]:
    """Orders waiting for approval, oldest first."""
    return list(
        await session.scalars(
            select(StreamDecision)
            .where(
                StreamDecision.workspace_id == workspace.id,
                StreamDecision.execution_status == "awaiting_approval",
            )
            .order_by(StreamDecision.created_at, StreamDecision.id)
        )
    )


async def planned(session: AsyncSession, workspace: Workspace, budget_usd: float):
    """The best set of waiting fixes within the budget."""
    return fix_plan.plan(
        [
            fix_plan.Waiting(
                d.id,
                d.external_row_id,
                [
                    fix_plan.Fix(a["changes"], a["total_cost_usd"], a["delta_ev_usd"] + a["total_cost_usd"])
                    for a in actions_of(d)
                ],
            )
            for d in await waiting(session, workspace)
        ],
        budget_usd,
    )


async def find_waiting(context: Context) -> dict[str, Any]:
    async with context.engine.sessions() as session:
        found = await waiting(session, await context.workspace(session))
    return {"waiting": len(found), "at_stake_usd": round(sum(d.value_at_risk_usd for d in found), 2)}


async def plan_fixes(context: Context) -> dict[str, Any]:
    async with context.engine.sessions() as session:
        workspace = await context.workspace(session)
        plan = await planned(session, workspace, context.settings.budget_usd)
    return plan.model_dump(mode="json")


async def start_fixes(context: Context) -> dict[str, Any]:
    """Approves the planned fixes. By itself it starts none above the ceiling."""
    chosen = context.facts("plan_fixes")["chosen"]
    facts = {"started": 0, "skipped": 0, "cost_usd": 0.0, "worth_usd": 0.0}
    if not chosen:
        return facts
    ask = NeedsYou(
        facts
        | {
            "cost_usd": context.facts("plan_fixes")["cost_usd"],
            "worth_usd": context.facts("plan_fixes")["worth_usd"],
        }
    )
    by_itself = not context.approved()
    if by_itself and not context.settings.finish_alone:
        raise ask
    actor = SYSTEM if by_itself else context.actor
    engine = context.engine
    for fix in chosen:
        context.check_stopped()
        async with engine.sessions() as session:
            workspace = await context.workspace(session)
            if workspace.is_stopped:
                if facts["started"]:
                    break
                raise ask
            if by_itself and fix["cost_usd"] > engine.ceiling_usd:
                facts["skipped"] += 1
                continue
            decision = await session.get(StreamDecision, UUID(fix["decision_id"]))
            index = next(
                (
                    i
                    for i, a in enumerate(actions_of(decision) if decision else [])
                    if a["changes"] == fix["changes"] and a["total_cost_usd"] == fix["cost_usd"]
                ),
                None,
            )
            try:
                if index is None:
                    raise NotFound("The planned fix is gone.")
                deliveries = await answer(session, actor, decision, workspace, index)
            except (Conflict, NotFound):
                facts["skipped"] += 1
                continue
            out = decision_out(decision, workspace)
            kpis = await workspace_kpis(session, workspace)
        await engine.sender.send(deliveries)
        engine.streams.publish(context.slug, "decision_updated", out)
        engine.streams.publish(context.slug, "workspace_kpis", kpis)
        facts["started"] += 1
        facts["cost_usd"] = round(facts["cost_usd"] + fix["cost_usd"], 2)
        facts["worth_usd"] = round(facts["worth_usd"] + fix["worth_usd"], 2)
    return facts


async def report(context: Context) -> dict[str, Any]:
    started = context.facts("start_fixes")
    return {
        "ms": sum(step.ms or 0 for step in context.steps),
        "summary": {name: started[name] for name in ("started", "cost_usd", "worth_usd")},
    }


KIND = Kind(
    steps={
        "find_waiting": find_waiting,
        "plan_fixes": plan_fixes,
        "start_fixes": start_fixes,
        "report": report,
    },
    permission="approve",
)
