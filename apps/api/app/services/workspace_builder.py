import json
import secrets
from itertools import zip_longest
from typing import Any

import pandas as pd
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AnchorRow, Policy, Workspace, WorkspaceRow
from app.schemas.api import WorkspaceCreate, WorkspaceCreated
from app.schemas.profile import ControllableLever, SchemaProfile
from app.services.access import Viewer, can_see, is_owner
from app.services.activity import record
from app.services.counterfactual import constraint_columns
from app.services.profiler import TableRefused, check_size, off_loop, profile_frame, redact_row
from app.services.workspaces import Conflict, Rejected, summary

MAX_ANCHORS = 32
VALIDATION_ROWS = 40
# For each guest or team.
MAX_BUSINESSES = 10
STREAM_ROWS_KEPT = 2000


def records(frame: pd.DataFrame) -> list[dict[str, Any]]:
    """Rows as plain JSON values: no NaN, no numpy or pandas types."""
    return json.loads(frame.to_json(orient="records", date_format="iso"))


def check_levers(levers: list[ControllableLever], profile: SchemaProfile, outcomes: set[str | None]) -> None:
    """Raises Rejected (or ConstraintError) unless every lever and every constraint names real, usable columns."""
    columns = {column.name for column in profile.columns}
    for lever in levers:
        if lever.column not in columns or lever.column in outcomes:
            raise Rejected(
                f"Lever column {lever.column!r} is not a feature column of this data. Columns: {sorted(columns)}."
            )
        for option in lever.options:
            unknown = constraint_columns(option.constraint_expr) - columns
            if unknown:
                raise Rejected(
                    f"The constraint {option.constraint_expr!r} names {sorted(unknown)}, which the data does not have."
                )


def check_known_values(levers: list[ControllableLever], profile: SchemaProfile) -> None:
    """For a business everyone shares: a lever's words end up in messages, so no visitor writes new ones."""
    values = {column.name: column.values for column in profile.columns}
    for lever in levers:
        for option in lever.options:
            if isinstance(option.value, str) and option.value not in values[lever.column]:
                raise Rejected(
                    f"Lever {lever.column!r} of a shared demo can be set to: {values[lever.column]}."
                )


def stratified(labels: list[str], limit: int) -> list[int]:
    """Row positions taken class by class in turn, so a short list still covers as many classes as it can."""
    by_class: dict[str, list[int]] = {}
    for position, label in enumerate(labels):
        by_class.setdefault(label, []).append(position)
    in_turn = [
        position for group in zip_longest(*by_class.values()) for position in group if position is not None
    ]
    return in_turn[:limit]


async def create_workspace(
    session: AsyncSession,
    config: WorkspaceCreate,
    frame: pd.DataFrame,
    pii_key: bytes,
    allow_external_db_uri: bool,
    viewer: Viewer,
) -> WorkspaceCreated:
    """Turns uploaded rows and an operator's settings into a workspace with anchors, a validation slice and a stream."""
    if config.database_uri is not None:
        raise Rejected(
            "External database URIs are switched off on this server (ALLOW_EXTERNAL_DB_URI=false), so it never "
            "connects to a host a visitor names. Upload a CSV or Parquet file instead."
            if not allow_external_db_uri
            else "This build has no database connector. Upload a CSV or Parquet file instead."
        )
    owner = (
        Workspace.owner_team_id == viewer.team.id
        if viewer.team
        else Workspace.owner_guest_hash == viewer.guest_hash
    )
    if await session.scalar(select(func.count()).select_from(Workspace).where(owner)) >= MAX_BUSINESSES:
        raise Rejected(
            f"You have {MAX_BUSINESSES} businesses, which is the most. Remove one before adding another."
        )
    slug = config.slug
    taken_by = await session.scalar(select(Workspace).where(Workspace.slug == slug))
    if taken_by is not None:
        if can_see(taken_by, viewer):
            raise Conflict(f"A workspace with the slug {slug!r} already exists. Choose another slug.")
        # A 409 would tell the visitor that somebody else's business exists.
        slug = f"{slug[:33]}_{secrets.token_hex(3)}"

    try:
        check_size(len(frame), len(frame.columns))
    except TableRefused as error:
        raise Rejected(str(error)) from error
    profile = await off_loop(profile_frame, frame, config.target_column)
    kinds = {column.name: column.kind for column in profile.columns}
    for role, name in (("target", config.target_column), ("value-at-risk", config.value_at_risk_column)):
        if name not in kinds:
            raise Rejected(f"The {role} column {name!r} is not in the data. Columns: {sorted(kinds)}.")
    for role, name in (
        ("value-at-risk", config.value_at_risk_column),
        ("regression", config.regression_column),
    ):
        if name is not None and kinds.get(name) != "numeric":
            raise Rejected(f"The {role} column {name!r} must be a numeric column of the data.")
    unknown = set(config.safe_classes) - set(config.class_descriptions)
    if unknown:
        raise Rejected(f"safe_classes names {sorted(unknown)}, which class_descriptions does not describe.")
    outcomes = {config.target_column, config.regression_column}
    check_levers(config.controllable_levers, profile, outcomes)
    for column in profile.columns:
        column.description = config.column_descriptions.get(column.name, "")

    rows = await off_loop(records, frame)
    labels = [
        str(row[config.target_column]) if row[config.target_column] is not None else None for row in rows
    ]
    labelled = [position for position, label in enumerate(labels) if label in config.class_descriptions]
    chosen = stratified([labels[position] for position in labelled], MAX_ANCHORS + VALIDATION_ROWS)
    anchor_positions = [labelled[index] for index in chosen[:MAX_ANCHORS]]
    validation_positions = [labelled[index] for index in chosen[MAX_ANCHORS:]]
    if len(anchor_positions) < 2:
        raise Rejected(
            f"At least 2 rows need a value in {config.target_column!r} that is one of the described classes "
            f"({sorted(config.class_descriptions)}); found {len(anchor_positions)}."
        )
    valued = [
        position
        for position in anchor_positions
        if isinstance(rows[position].get(config.regression_column), int | float)
    ]
    if config.regression_column is not None and len(valued) < 2:
        raise Rejected(f"At least 2 labelled rows need a number in {config.regression_column!r}.")
    taken = set(anchor_positions) | set(validation_positions)
    stream_positions = [position for position in range(len(rows)) if position not in taken]

    workspace = Workspace(
        slug=slug,
        name=config.name,
        owner_team_id=viewer.team.id if viewer.team else None,
        owner_guest_hash=None if viewer.team else viewer.guest_hash,
        industry_template=None,
        value_at_risk_column=config.value_at_risk_column,
        schema_profile=profile.model_dump(),
        controllable_levers=[lever.model_dump() for lever in config.controllable_levers],
    )
    session.add(workspace)
    await session.flush()
    session.add(
        Policy(
            workspace_id=workspace.id,
            version=1,
            natural_language_rules=config.natural_language_policy,
            target_column=config.target_column,
            regression_column=config.regression_column,
            class_definitions=config.class_descriptions,
            safe_classes=config.safe_classes,
        )
    )
    id_column = next((column.name for column in profile.columns if column.kind == "id"), None)
    for position in anchor_positions:
        features = {name: value for name, value in rows[position].items() if name != config.target_column}
        session.add(
            AnchorRow(
                workspace_id=workspace.id,
                row_payload=redact_row(features, profile, pii_key),
                assigned_label=labels[position],
                source="upload",
            )
        )
    for split, positions in (
        ("validation", validation_positions),
        ("stream", stream_positions[:STREAM_ROWS_KEPT]),
    ):
        for order, position in enumerate(positions):
            features = {name: value for name, value in rows[position].items() if name not in outcomes}
            # From the redacted row: an id column may itself hold personal details.
            own_id = redact_row(rows[position], profile, pii_key)[id_column] if id_column else None
            session.add(
                WorkspaceRow(
                    workspace_id=workspace.id,
                    split=split,
                    position=order,
                    external_row_id=str(own_id) if id_column else f"row-{position + 1}",
                    masked_payload=redact_row(features, profile, pii_key),
                    ground_truth_label=labels[position]
                    if labels[position] in config.class_descriptions
                    else None,
                    ground_truth_amount=rows[position].get(config.regression_column),
                )
            )
    record(session, "business_added", viewer, workspace)
    await session.flush()
    return WorkspaceCreated(
        workspace=await summary(session, workspace, is_owner(workspace, viewer)),
        anchors_created=len(anchor_positions),
        validation_rows=len(validation_positions),
        stream_rows=min(len(stream_positions), STREAM_ROWS_KEPT),
        rows_dropped=max(len(stream_positions) - STREAM_ROWS_KEPT, 0),
    )
