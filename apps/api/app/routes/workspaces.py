import asyncio
import json
import uuid
from typing import Annotated
from uuid import UUID

import pandas as pd
from fastapi import APIRouter, Query, Request
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sse_starlette import EventSourceResponse

from app.models.entities import AnchorRow, Policy, Workspace
from app.routes.deps import (
    DataAdder,
    Keeper,
    RuleChanger,
    Who,
    limit_forensics,
    limit_scores,
    table,
    table_work,
    take,
    uploaded,
    viewer,
)
from app.routes.live import LIVE, live
from app.schemas.api import (
    AnchorUpdate,
    AnchorUpdated,
    ArenaError,
    ArenaRequest,
    ArenaRunRecord,
    DecisionPage,
    IngestResponse,
    PolicyUpdate,
    PolicyUpdated,
    RescueAction,
    ScoreRequest,
    ScoreResponse,
    StreamControl,
    StreamState,
    WhatIfRequest,
    WhatIfResponse,
    WorkspaceCreate,
    WorkspaceCreated,
    WorkspaceDetail,
    WorkspaceSummary,
)
from app.schemas.profile import ControllableLever, SchemaProfile
from app.services.access import Forbidden, is_owner, is_public
from app.services.activity import record
from app.services.arena_runner import run_arena
from app.services.automations import save_orders
from app.services.counterfactual import candidates, constraint_holds, rank
from app.services.gpu_client import WorkerRejected, WorkerUnavailable
from app.services.idle_businesses import remove_business
from app.services.profiler import frame_of, profile_frame, redact_row
from app.services.scoring import (
    Meter,
    demo_rows,
    evaluate,
    judged,
    levers_of,
    masked,
    row_score,
    sweep,
    value_at_risk,
)
from app.services.tracing import recorder
from app.services.vision import MAX_IMAGE_BYTES, draft_from_image, image_mime
from app.services.workshop.live import scorer_for
from app.services.workspace_builder import (
    check_known_values,
    check_levers,
    create_workspace,
    prepare,
    records,
)
from app.services.workspaces import (
    Conflict,
    NotFound,
    Rejected,
    active_policy,
    all_anchors,
    anchor_out,
    check_enough_examples,
    decision_out,
    decision_page,
    enabled_anchors,
    get_workspace,
    live_bundle,
    policy_out,
    prune_policies,
    recent_arena_runs,
    recent_decisions,
    summary,
    visible_workspaces,
    workspace_kpis,
)

router = APIRouter(prefix="/workspaces")
SAMPLE_ROWS = 5
# How long a stream may go on after its viewer lost the right to see it.
STREAM_RECHECK_S = 3.0
POLICY_FIELDS = (
    "natural_language_rules",
    "execution_mode",
    "risk_threshold",
    "ood_threshold",
    "auto_approve_max_cost_usd",
)


def pii_key(request: Request) -> bytes:
    return request.app.state.settings.pii_hash_secret.encode()


@router.get("")
async def list_workspaces(request: Request, who: Who) -> list[WorkspaceSummary]:
    """The public demos and the viewer's own businesses."""
    async with request.app.state.sessions() as session:
        return [
            await summary(session, workspace, is_owner(workspace, who))
            for workspace in await visible_workspaces(session, who)
        ]


@router.post("", status_code=201)
async def create(request: Request, who: Keeper) -> WorkspaceCreated:
    """Creates a workspace from JSON (settings plus `rows`) or a multipart form (`config` JSON plus `file`)."""
    limit_forensics(request)
    if request.headers.get("content-type", "").startswith("application/json"):
        config = WorkspaceCreate.model_validate_json(await request.body())
        if config.database_uri is None and not config.rows:
            raise Rejected("Send the rows in 'rows', or upload a CSV or Parquet file as a multipart form.")
        frame = await table_work(frame_of, config.rows or [])
    else:
        form = await request.form()
        config = WorkspaceCreate.model_validate_json(str(form.get("config", "")))
        if config.database_uri is None:
            limit_scores(request)
            frame = await table(*await uploaded(form))
        else:
            frame = pd.DataFrame()
    state = request.app.state
    prepared = await table_work(
        prepare, config, frame, pii_key(request), state.settings.allow_external_db_uri
    )
    take(request, state.new_business_limiter)
    async with state.sessions() as session:
        created = await create_workspace(session, config, prepared, who)
        await session.commit()
    # A removed business may have had this slug; its replay position must not carry over.
    await state.streams.forget(created.workspace.slug)
    return created


@router.get("/{slug}")
async def detail(slug: str, request: Request, who: Who) -> WorkspaceDetail:
    # Each of these opens a session of its own, so no session is open around them: enough pages at once would
    # otherwise hold every connection and wait for one more.
    async with request.app.state.sessions() as session:
        await get_workspace(session, slug, who)
    stream = await request.app.state.streams.state(slug)
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        policy = await active_policy(session, workspace)
        return WorkspaceDetail(
            slug=workspace.slug,
            name=workspace.name,
            industry_template=workspace.industry_template,
            value_at_risk_column=workspace.value_at_risk_column,
            schema_profile=workspace.schema_profile,
            controllable_levers=workspace.controllable_levers,
            policy=policy_out(policy),
            anchors=[anchor_out(anchor) for anchor in await all_anchors(session, workspace)],
            recent_decisions=[
                decision_out(decision, workspace) for decision in await recent_decisions(session, workspace)
            ],
            stream=stream,
            kpis=await workspace_kpis(session, workspace),
        )


@router.get("/{slug}/decisions")
async def decisions(
    slug: str,
    request: Request,
    who: Who,
    waiting: bool = False,
    after: Annotated[str | None, Query(max_length=200)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> DecisionPage:
    """The business's orders, newest first; with `waiting`, only those a person must decide."""
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        return await decision_page(session, workspace, waiting, after, limit)


@router.delete("/{slug}", status_code=204)
async def remove(slug: str, request: Request, who: DataAdder) -> None:
    """Removes a business and every database row of it, and has the model worker forget its examples.
    Only its team, or the browser that added it, may."""
    state = request.app.state
    async with state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        if is_public(workspace):
            raise Forbidden("This is a demo business that everyone shares, so it cannot be removed.")
        await remove_business(state.own, state.workflows, state.gpu, state.end_work, session, who, workspace)


@router.patch("/{slug}/anchors/{anchor_id}")
async def toggle_anchor(
    slug: str, anchor_id: UUID, body: AnchorUpdate, request: Request, who: RuleChanger
) -> AnchorUpdated:
    """Switches an anchor on or off. The worker gets the new bundle first and the change is stored only if it took.

    A bundle the worker cannot use (too few anchors, too few regression values) is a 409 and nothing changes.
    """
    limit_scores(request)
    state = request.app.state

    async def switched(session: AsyncSession) -> tuple[Workspace, AnchorRow, bool]:
        workspace = await get_workspace(session, slug, who)
        anchor = await session.scalar(
            select(AnchorRow).where(AnchorRow.id == anchor_id, AnchorRow.workspace_id == workspace.id)
        )
        if anchor is None:
            raise NotFound(f"Workspace {slug!r} has no anchor {anchor_id}.")
        changed = anchor.is_enabled != body.is_enabled
        anchor.is_enabled = body.is_enabled
        await session.flush()
        if not body.is_enabled:
            check_enough_examples(
                await active_policy(session, workspace), await enabled_anchors(session, workspace)
            )
        return workspace, anchor, changed

    try:
        # Not committed: it only shows what the examples would be. No connection waits for the worker.
        async with state.sessions() as session:
            workspace, _, _ = await switched(session)
            bundle = await live_bundle(session, workspace, await active_policy(session, workspace))
        synced, tier = await state.gpu.sync(bundle)
    except ValidationError as error:
        raise Conflict(
            "; ".join(problem["msg"].removeprefix("Value error, ") for problem in error.errors())
        ) from error
    except WorkerRejected as error:
        raise Conflict(str(error)) from error
    async with state.sessions() as session:
        workspace, anchor, changed = await switched(session)
        if changed:
            record(
                session,
                "example_switched",
                who,
                workspace,
                is_enabled=anchor.is_enabled,
                label=anchor.assigned_label,
            )
        await session.commit()
        return AnchorUpdated(
            anchor=anchor_out(anchor),
            anchor_count=synced.anchor_count,
            tier=tier,
            **synced.model_dump(include={"engine_used", "unobserved_classes", "persisted"}),
        )


def described(frame: pd.DataFrame, key: bytes) -> tuple[SchemaProfile, list[dict]]:
    profile = profile_frame(frame)
    return profile, [redact_row(row, profile, key) for row in records(frame.head(SAMPLE_ROWS))]


@router.post("/{slug}/ingest")
async def ingest(slug: str, request: Request, _: DataAdder) -> IngestResponse:
    """Profiles an uploaded CSV or Parquet file, or has the vision model draft a workspace from an uploaded image.

    The slug is the name the new workspace will get; nothing is stored by this call.
    """
    data, filename = await uploaded(await request.form())
    mime = image_mime(data)
    if mime is not None:
        if len(data) > MAX_IMAGE_BYTES:
            raise Rejected(f"The image is larger than {MAX_IMAGE_BYTES // (1024 * 1024)} MB.")
        limit_forensics(request)
        draft = await draft_from_image(request.app.state.llm, data, mime, pii_key(request))
        return IngestResponse(kind="image", draft=draft)
    limit_scores(request)
    frame = await table(data, filename)
    profile, sample_rows = await table_work(described, frame, pii_key(request))
    return IngestResponse(
        kind="table",
        schema_profile=profile,
        lever_candidates=[column.name for column in profile.columns if column.lever_candidate],
        sample_rows=sample_rows,
    )


@router.put("/{slug}/policy")
async def update_policy(slug: str, body: PolicyUpdate, request: Request, who: RuleChanger) -> PolicyUpdated:
    """Stores a new policy version and lever set, then sends the new bundle to the worker, which checkpoints it."""
    limit_scores(request)
    state = request.app.state
    changes = body.model_dump(include=set(POLICY_FIELDS), exclude_none=True)

    async def changed(session: AsyncSession) -> tuple[Workspace, Policy]:
        workspace = await get_workspace(session, slug, who)
        policy = await active_policy(session, workspace)
        if body.controllable_levers is not None:
            profile = SchemaProfile.model_validate(workspace.schema_profile)
            check_levers(body.controllable_levers, profile, {policy.target_column, policy.regression_column})
            if is_public(workspace):
                check_known_values(body.controllable_levers, profile)
            workspace.controllable_levers = [lever.model_dump() for lever in body.controllable_levers]
        if changes:
            policy.is_active = False
            kept = {
                name: getattr(policy, name)
                for name in (
                    "target_column",
                    "regression_column",
                    "class_definitions",
                    "safe_classes",
                    *POLICY_FIELDS,
                )
            }
            policy = Policy(workspace_id=workspace.id, version=policy.version + 1, **(kept | changes))
            session.add(policy)
            await session.flush()
            await prune_policies(session, workspace)
        await session.flush()
        return workspace, policy

    # As for an example: the worker takes the new rules first, with no connection held.
    async with state.sessions() as session:
        bundle = await live_bundle(session, *await changed(session))
    synced, tier = await state.gpu.sync(bundle)
    async with state.sessions() as session:
        workspace, policy = await changed(session)
        limit_changed = {"execution_mode", "auto_approve_max_cost_usd"} & set(changes)
        if sent := body.model_dump(exclude_none=True):
            record(
                session,
                "limit_changed" if limit_changed else "rules_changed",
                who,
                workspace,
                version=policy.version,
                mode=policy.execution_mode,
                limit_usd=float(policy.auto_approve_max_cost_usd),
                changed=sorted(sent),
            )
        await session.commit()
        return PolicyUpdated(
            policy=policy_out(policy),
            controllable_levers=workspace.controllable_levers,
            tier=tier,
            **synced.model_dump(
                include={
                    "engine_used",
                    "policy_predicates",
                    "policy_clauses_not_applied",
                    "unobserved_classes",
                    "checkpoint_ms",
                    "persisted",
                }
            ),
        )


@router.post("/{slug}/score")
async def score(slug: str, body: ScoreRequest, request: Request, who: DataAdder) -> ScoreResponse:
    """Scores up to 64 rows, ranks rescue actions for the risky ones and stores each result as a decision."""
    limit_scores(request, len(body.rows))
    state = request.app.state
    async with state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        # One run for the request: its rows are scored in one batch, so they share their steps.
        with recorder.run("check_order", part="api", workspace_id=workspace.id) as run:
            with recorder.step("load_rules", part="database"):
                policy = await active_policy(session, workspace)
                scorer, bundle = await scorer_for(session, workspace, policy, state.gpu)
            with recorder.step("hide_details", part="api") as step:
                profile = SchemaProfile.model_validate(workspace.schema_profile)
                if is_public(workspace):
                    rows = await demo_rows(session, workspace, body.rows)
                else:
                    rows = [masked(row, workspace, policy, pii_key(request)) for row in body.rows]
                step.set(rows=len(rows))
            run.set(orders=len(rows))
            id_column = next((column.name for column in profile.columns if column.kind == "id"), None)
            meter = Meter()
            await session.commit()
            evaluations = await evaluate(scorer, workspace, policy, bundle, rows, meter)
            decisions, waiting = await save_orders(
                session,
                who,
                workspace,
                policy,
                [
                    # Unique across requests: practice orders are kept by this name.
                    (evaluation, str(evaluation.row.get(id_column) or f"api-{uuid.uuid4().hex[:12]}"), None)
                    for evaluation in evaluations
                ],
                state.settings.auto_start_ceiling_usd,
            )
            if len(decisions) == 1:
                run.decision_id = decisions[0].id
            if waiting:
                with recorder.step("send_to_app", part="apps"):
                    await state.sender.send(waiting)
        for decision in decisions:
            await session.refresh(decision)
        created = [decision_out(decision, workspace) for decision in decisions]
        kpis = await workspace_kpis(session, workspace)
    for decision in created:
        state.streams.publish(slug, "decision_created", decision)
    state.streams.publish(slug, "workspace_kpis", kpis)
    if is_public(workspace):
        await state.streams.trim(slug)
    return ScoreResponse(decisions=created, telemetry=meter.telemetry())


def override_action(
    row: dict, levers: list[ControllableLever], overrides: dict
) -> tuple[RescueAction | None, list[str]]:
    """The operator's lever settings as one action, and the constraints that forbid it (empty when allowed)."""
    by_column = {lever.column: lever for lever in levers}
    chosen = []
    for column, value in overrides.items():
        options = (
            {option.value: option for option in by_column[column].options} if column in by_column else {}
        )
        if value not in options:
            raise Rejected(
                f"{value!r} is not an option of lever {column!r}. "
                + (f"Options: {list(options)}." if options else f"Levers: {sorted(by_column)}.")
            )
        if row.get(column) != value:
            chosen.append((column, options[value]))
    changes = {column: option.value for column, option in chosen}
    blocked = [
        option.constraint_expr
        for _, option in chosen
        if not constraint_holds(option.constraint_expr, row | changes)
    ]
    if not chosen or blocked:
        return None, blocked
    return (
        RescueAction(
            changes=changes,
            direct_cost_usd=sum(option.direct_cost_usd for _, option in chosen),
            friction_rate=min(1.0, sum(option.friction_rate for _, option in chosen)),
        ),
        [],
    )


@router.post("/{slug}/what-if")
async def what_if(slug: str, body: WhatIfRequest, request: Request, who: Who) -> WhatIfResponse:
    """Scores one row, every allowed lever change and the operator's own setting in a single batch. Stores nothing."""
    limit_scores(request)
    state = request.app.state
    async with state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        policy = await active_policy(session, workspace)
        scorer, bundle = await scorer_for(session, workspace, policy, state.gpu)
    row = masked(body.row, workspace, policy, pii_key(request))
    levers = levers_of(workspace)
    manual, blocked = override_action(row, levers, body.overrides)
    options = candidates(row, levers)
    meter = Meter()
    baseline, priced = await sweep(
        scorer, bundle, row, options + ([manual] if manual else []), value_at_risk(row, workspace), meter
    )
    ranked = rank(priced[: len(options)])
    return WhatIfResponse(
        baseline=row_score(judged(row, baseline, workspace, policy)),
        override=priced[-1] if manual else None,
        override_blocked_by=blocked,
        recommended_action=ranked[0] if ranked else None,
        alternative_actions=ranked[1:],
        sweep=priced[: len(options)],
        candidates_scored=len(options),
        telemetry=meter.telemetry(),
    )


@router.post("/{slug}/stream/control")
async def stream_control(slug: str, body: StreamControl, request: Request, who: RuleChanger) -> StreamState:
    if body.action == "reset":
        limit_scores(request)
    async with request.app.state.sessions() as session:
        await get_workspace(session, slug, who)
    return await request.app.state.streams.control(slug, body.action, body.speed_ms, who)


@router.get("/{slug}/stream")
async def stream(slug: str, request: Request, who: Who) -> EventSourceResponse:
    """Server-sent events: the names and payloads are STREAM_EVENTS in schemas/api.py.

    Ends once the viewer may no longer see the business: removed from the team, signed out, or it is gone.
    """
    async with request.app.state.sessions() as session:
        await get_workspace(session, slug, who)
    streams = request.app.state.streams
    opening = await streams.state(slug)
    queue = streams.subscribe(slug)

    async def events():
        try:
            yield {"event": "stream_status", "data": opening.model_dump_json()}
            clock = asyncio.get_running_loop().time
            checked = clock()
            while True:
                try:
                    message = await asyncio.wait_for(queue.get(), STREAM_RECHECK_S)
                except TimeoutError:
                    message = None
                if clock() - checked >= STREAM_RECHECK_S:
                    async with request.app.state.sessions() as session:
                        try:
                            await get_workspace(session, slug, await viewer(request))
                        except NotFound:
                            return
                    checked = clock()
                if message:
                    event, data = message
                    yield {"event": event, "data": json.dumps(data)}
        finally:
            streams.unsubscribe(slug, queue)

    return EventSourceResponse(events(), headers=LIVE)


@router.post("/{slug}/arena/run")
async def arena(slug: str, body: ArenaRequest, request: Request, who: Who) -> EventSourceResponse:
    """Runs the three-way benchmark and streams arena_progress events, then arena_summary (or arena_error)."""
    limit_forensics(request)
    state = request.app.state
    async with state.sessions() as session:
        await get_workspace(session, slug, who)

    async def benchmark(said: asyncio.Queue) -> None:
        async with state.sessions() as session:
            workspace = await get_workspace(session, slug, who)
            policy = await active_policy(session, workspace)
            # The errors are caught outside the run, so that the run records them.
            try:
                with recorder.run("benchmark", part="model", workspace_id=workspace.id) as run:
                    async for event, payload in run_arena(
                        session, state.gpu, state.llm, state.settings, workspace, policy, body
                    ):
                        if event == "arena_summary":
                            record(
                                session,
                                "benchmark_run",
                                who,
                                workspace,
                                trace_id=run.trace_id,
                                rows=payload.test_row_count,
                                examples=payload.anchor_count,
                            )
                            await session.commit()
                        said.put_nowait({"event": event, "data": payload.model_dump_json()})
            except IntegrityError:
                gone = ArenaError(message="This business was removed while it was being benchmarked.")
                said.put_nowait({"event": "arena_error", "data": gone.model_dump_json()})
            except (Rejected, WorkerUnavailable, WorkerRejected) as error:
                failed = ArenaError(message=str(error)).model_dump_json()
                said.put_nowait({"event": "arena_error", "data": failed})

    return live(benchmark)


@router.get("/{slug}/arena/runs")
async def arena_runs(slug: str, request: Request, who: Who) -> list[ArenaRunRecord]:
    """The newest finished Arena runs of the workspace at each number of examples, at most 5 of each, newest first."""
    async with request.app.state.sessions() as session:
        return await recent_arena_runs(session, await get_workspace(session, slug, who))
