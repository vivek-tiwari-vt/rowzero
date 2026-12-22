"""The full record: one line for everything that was done, written in the same transaction as the change."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Activity, StreamDecision, Workspace
from app.schemas.record import ActivityKind
from app.services.access import Viewer


def record(
    session: AsyncSession,
    kind: ActivityKind,
    actor: Viewer,
    workspace: Workspace | None = None,
    decision: StreamDecision | None = None,
    trace_id: str | None = None,
    **details: Any,
) -> Activity:
    """`details` hold figures and stored names, never sentences, messages, addresses or contents of a row."""
    line = Activity(
        workspace_id=workspace.id if workspace else None,
        team_id=actor.team.id if actor.team else (workspace.owner_team_id if workspace else None),
        decision_id=decision.id if decision else None,
        trace_id=trace_id,
        actor_kind=actor.kind,
        user_id=actor.user.id if actor.user else None,
        kind=kind,
        details=details,
    )
    session.add(line)
    return line
