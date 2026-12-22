import json
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime
from itertools import zip_longest
from typing import Any

import pandas as pd
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AnchorRow, GuestVisit, Policy, Workspace, WorkspaceRow
from app.schemas.api import WorkspaceCreate, WorkspaceCreated
from app.schemas.profile import ControllableLever, SchemaProfile
from app.services.access import Viewer, can_see, is_owner
from app.services.activity import record
from app.services.counterfactual import constraint_columns
from app.services.profiler import MAX_ROW_BYTES, check_size, profile_frame, redact_row, row_bytes
from app.services.workspaces import Conflict, Rejected, check_held, summary

MAX_ANCHORS = 32
VALIDATION_ROWS = 40
# For each guest or team.
MAX_BUSINESSES = 10
# What the stored rows and the profile of one uploaded business may take.
MAX_BUSINESS_BYTES = 5_000_000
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


@dataclass
class Prepared:
    """A table turned into everything a new business stores, apart from who owns it."""

    profile: SchemaProfile
    anchors: list[tuple[dict[str, Any], str]]
    rows: list[dict[str, Any]]
    """Validation and stream rows, as the fields of a `WorkspaceRow`."""
    validation_count: int
    stream_count: int
    stream_total: int


def prepare(
    config: WorkspaceCreate, frame: pd.DataFrame, pii_key: bytes, allow_external_db_uri: bool
) -> Prepared:
    """All the table work of a new business. It needs no database, so it holds no connection while it runs."""
    if config.database_uri is not None:
        raise Rejected(
            "This build has no database connector. Upload a CSV or Parquet file instead."
            if allow_external_db_uri
            else "Connecting to a database is switched off on this server. Upload a CSV or Parquet file instead."
        )
    check_size(len(frame), len(frame.columns))
    profile = profile_frame(frame, config.target_column)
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
        raise Rejected("Every safe answer needs a description.")
    outcomes = {config.target_column, config.regression_column}
    check_levers(config.controllable_levers, profile, outcomes)
    for column in profile.columns:
        column.description = config.column_descriptions.get(column.name, "")

    rows = records(frame)
    labels = [
        str(row[config.target_column]) if row[config.target_column] is not None else None for row in rows
    ]
    labelled = [position for position, label in enumerate(labels) if label in config.class_descriptions]
    chosen = stratified([labels[position] for position in labelled], MAX_ANCHORS + VALIDATION_ROWS)
    anchor_positions = [labelled[index] for index in chosen[:MAX_ANCHORS]]
    validation_positions = [labelled[index] for index in chosen[MAX_ANCHORS:]]
    if len(anchor_positions) < 2:
        raise Rejected(
            f"At least 2 rows need a value in {config.target_column!r} that is one of the described answers; "
            f"found {len(anchor_positions)}."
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

    id_column = next((column.name for column in profile.columns if column.kind == "id"), None)
    anchors = []
    for position in anchor_positions:
        features = {name: value for name, value in rows[position].items() if name != config.target_column}
        anchors.append((redact_row(features, profile, pii_key), labels[position]))
    kept = []
    for split, positions in (
        ("validation", validation_positions),
        ("stream", stream_positions[:STREAM_ROWS_KEPT]),
    ):
        for order, position in enumerate(positions):
            features = {name: value for name, value in rows[position].items() if name not in outcomes}
            # From the redacted row: an id column may itself hold personal details.
            own_id = redact_row(rows[position], profile, pii_key)[id_column] if id_column else None
            kept.append(
                {
                    "split": split,
                    "position": order,
                    "external_row_id": str(own_id) if id_column else f"row-{position + 1}",
                    "masked_payload": redact_row(features, profile, pii_key),
                    "ground_truth_label": labels[position]
                    if labels[position] in config.class_descriptions
                    else None,
                    "ground_truth_amount": rows[position].get(config.regression_column),
                }
            )
    sizes = [row_bytes(payload) for payload, _ in anchors] + [
        row_bytes(row["masked_payload"]) for row in kept
    ]
    if max(sizes) > MAX_ROW_BYTES:
        raise Rejected(f"An order can hold at most {MAX_ROW_BYTES // 1000} KB.")
    if sum(sizes) + row_bytes(profile.model_dump()) > MAX_BUSINESS_BYTES:
        raise Rejected(
            f"The rows that would be kept hold more than {MAX_BUSINESS_BYTES // 1_000_000} MB. "
            "Send fewer or shorter columns."
        )
    return Prepared(
        profile,
        anchors,
        kept,
        len(validation_positions),
        min(len(stream_positions), STREAM_ROWS_KEPT),
        len(stream_positions),
    )


async def create_workspace(
    session: AsyncSession, config: WorkspaceCreate, prepared: Prepared, viewer: Viewer
) -> WorkspaceCreated:
    """Stores a prepared table as a business of `viewer`, with anchors, a validation slice and a stream."""
    slug = config.slug
    taken_by = await session.scalar(select(Workspace).where(Workspace.slug == slug))
    if taken_by is not None:
        if can_see(taken_by, viewer):
            raise Conflict(f"A workspace with the slug {slug!r} already exists. Choose another slug.")
        # A 409 would tell the visitor that somebody else's business exists.
        slug = f"{slug[:33]}_{secrets.token_hex(3)}"

    workspace = Workspace(
        slug=slug,
        name=config.name,
        owner_team_id=viewer.team.id if viewer.team else None,
        owner_guest_hash=None if viewer.team else viewer.guest_hash,
        industry_template=None,
        value_at_risk_column=config.value_at_risk_column,
        schema_profile=prepared.profile.model_dump(),
        controllable_levers=[lever.model_dump() for lever in config.controllable_levers],
    )
    session.add(workspace)
    await session.flush()
    await check_held(
        session,
        Workspace,
        viewer,
        MAX_BUSINESSES,
        f"You have {MAX_BUSINESSES} businesses, which is the most. Remove one before adding another.",
    )
    if workspace.owner_guest_hash is not None:
        session.add(GuestVisit(workspace_id=workspace.id, seen_at=datetime.now(UTC)))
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
    for payload, label in prepared.anchors:
        session.add(
            AnchorRow(workspace_id=workspace.id, row_payload=payload, assigned_label=label, source="upload")
        )
    for row in prepared.rows:
        session.add(WorkspaceRow(workspace_id=workspace.id, **row))
    record(session, "business_added", viewer, workspace)
    await session.flush()
    return WorkspaceCreated(
        workspace=await summary(session, workspace, is_owner(workspace, viewer)),
        anchors_created=len(prepared.anchors),
        validation_rows=prepared.validation_count,
        stream_rows=prepared.stream_count,
        rows_dropped=max(prepared.stream_total - STREAM_ROWS_KEPT, 0),
    )
