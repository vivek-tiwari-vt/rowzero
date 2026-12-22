""" "Check that everything works": the parts, the score on the checking rows, and a recovery drill."""

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select

from app.models.entities import WorkflowRun
from app.schemas.workflows import WorkflowSettings
from app.services.access import SYSTEM
from app.services.active_learning import macro_f1
from app.services.activity import record
from app.services.connectors import TOOLS, outside
from app.services.health import recovery_drill
from app.services.scoring import Meter
from app.services.web_research import web
from app.services.workflows.engine import Context, Kind
from app.services.workshop.live import live_models, scorer_for
from app.services.workshop.pool import exam_rows
from app.services.workspaces import active_policy

DROP = 5.0


async def check_parts(context: Context) -> dict[str, Any]:
    health = context.engine.health
    readings = await health.check(datetime.now(UTC))
    async with context.engine.sessions() as session:
        workspace = await context.workspace(session)
        parts = {r.part: await health.shown(session, r.part, r.state) for r in readings}
    # Only an answer makes these "ready", and the round does not ask them: they are named, not judged.
    set_up = ["web_research"] if web.client else []
    set_up += [app for app in TOOLS if outside.is_set_up(app, workspace)]
    return {"parts": parts, "set_up": set_up}


async def check_score(context: Context) -> dict[str, Any]:
    """Macro-F1 (0 to 100) of the model at work on rows it did not learn from, against the last round's.

    The two are compared only when the same model answered both."""
    async with context.engine.sessions() as session:
        workspace = await context.workspace(session)
        policy = await active_policy(session, workspace)
        scorer, bundle = await scorer_for(session, workspace, policy, context.engine.gpu)
        meter = Meter()
        rows = await exam_rows(session, workspace)
        await session.commit()
        score = await macro_f1(scorer, bundle, rows, meter)
        # The live row and the engine: a live reading model and the built-in one share an engine name.
        live = next((str(m.id) for m in await live_models(session, workspace) if m.job == "problem"), None)
        scored_by = [live, meter.last.engine_used if meter.last else None]
        earlier = await session.execute(
            select(WorkflowRun.steps, WorkflowRun.settings)
            .where(WorkflowRun.workspace_id == workspace.id, WorkflowRun.kind == "health_round")
            .order_by(WorkflowRun.created_at.desc())
        )
        last = next(
            (
                (step["facts"]["score"], settings["state"].get("scored_by"))
                for steps, settings in earlier
                for step in steps
                if step["name"] == "check_score" and step["facts"].get("score") is not None
            ),
            None,
        )
        context.state["scored_by"] = scored_by
        last = last[0] if last and last[1] == scored_by else None
        score = None if score is None else 100 * score
        change = None if score is None or last is None else score - last
        if change is not None and change <= -DROP:
            record(session, "score_dropped", SYSTEM, workspace, score=score, last_score=last)
            await session.commit()
            context.state["then"] = "improve_models"
    return {"score": score, "last_score": last, "change": change}


async def test_recovery(context: Context) -> dict[str, Any]:
    async with context.engine.sessions() as session:
        report = await recovery_drill(context.engine.gpu, context.engine.streams, session, context.actor)
        await session.commit()
    return {"recovery_ms": report.recovery_ms, "zero_loss": report.zero_loss}


async def report(context: Context) -> dict[str, Any]:
    score = context.facts("check_score")
    return {
        "ms": sum(step.ms or 0 for step in context.steps),
        "summary": {
            "score": score["score"],
            "change": score["change"],
            "recovery_ms": context.facts("test_recovery")["recovery_ms"],
        },
    }


KIND = Kind(
    steps={
        "check_parts": check_parts,
        "check_score": check_score,
        "test_recovery": test_recovery,
        "report": report,
    },
    permission="train_models",
    defaults=WorkflowSettings(every_hours=6),
)
