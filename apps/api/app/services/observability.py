"""What "Behind the scenes" reads: one run step by step, and figures over the last hours.

Figures are computed here from the rows in the window, so SQLite and Postgres agree.
"""

import asyncio
import math
from collections import Counter, defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Span, StreamDecision, Workspace
from app.schemas.record import (
    AiUse,
    FailedRun,
    ObservabilityOverview,
    RunOut,
    RunSummary,
    SpanOut,
    SpeedBin,
    SpeedCell,
    StepStat,
    TimeBucket,
)
from app.services.access import Viewer
from app.services.activity import utc, visible

MAX_BUCKETS = 48
BANDS_MS = (0, 100, 200, 400, 800, 1600, None)
# Finer than the bands: a fast engine would put every order into the first of those.
BINS_MS = (0, 5, 10, 20, 50, 100, 200, 400, 800, 2000, None)
SLOWEST = 10
FAILED = 20
# Rows read between two turns of the event loop.
CHUNK = 1000
COLUMNS = (
    Span.trace_id,
    Span.parent_id,
    Span.name,
    Span.part,
    Span.started_at,
    Span.duration_ms,
    Span.error,
    Span.attributes,
    Span.workspace_id,
    Span.decision_id,
)


def percentile(values: Sequence[float], percent: float) -> float:
    """Nearest rank."""
    ordered = sorted(values)
    return ordered[math.ceil(percent / 100 * len(ordered)) - 1]


def failed(span: Span) -> bool:
    if span.name == "api_request" and span.attributes.get("status", 0) >= 500:
        return True
    # A step that was cancelled, as by a paused replay, did not fail. Stored as an error until 3.0.
    return span.error not in (None, "cancelled")


Names = tuple[dict[UUID, tuple[str, str]], dict[UUID, str]]


def summary(spans: list[Span], root: Span, found: Names) -> dict[str, object]:
    businesses, row_ids = found
    slug, name = businesses.get(root.workspace_id, (None, None))
    return {
        "trace_id": root.trace_id,
        "name": root.name,
        "started_at": utc(root.started_at),
        "duration_ms": root.duration_ms,
        "steps": len(spans) - 1,
        "errors": sum(failed(span) for span in spans),
        "decision_id": root.decision_id,
        "external_row_id": row_ids.get(root.decision_id),
        "workspace_slug": slug,
        "workspace": name,
        **{key: root.attributes.get(key) for key in ("method", "route", "workflow")},
    }


async def names(session: AsyncSession, roots: list[Span]) -> Names:
    """The businesses (slug and name) and the order ids of these runs."""
    workspaces = {root.workspace_id for root in roots if root.workspace_id}
    decisions = {root.decision_id for root in roots if root.decision_id}
    businesses = await session.execute(
        select(Workspace.id, Workspace.slug, Workspace.name).where(Workspace.id.in_(workspaces))
    )
    row_ids = await session.execute(
        select(StreamDecision.id, StreamDecision.external_row_id).where(StreamDecision.id.in_(decisions))
    )
    return {row.id: (row.slug, row.name) for row in businesses}, dict(row_ids.all())


async def run_of(session: AsyncSession, viewer: Viewer, trace_id: str) -> RunOut | None:
    """None when there is no such run or the viewer may not see it."""
    spans = list(
        await session.scalars(
            select(Span).where(Span.trace_id == trace_id, visible(viewer, Span)).order_by(Span.started_at)
        )
    )
    root = next((span for span in spans if span.parent_id is None), None)
    if root is None:
        return None
    return RunOut(
        **summary(spans, root, await names(session, [root])),
        spans=[
            SpanOut(
                id=span.id,
                parent_id=span.parent_id,
                name=span.name,
                part=span.part,
                started_at=utc(span.started_at),
                duration_ms=span.duration_ms,
                error=None if span.error == "cancelled" else span.error,
                attributes=span.attributes,
            )
            for span in spans
        ],
    )


def order_times(run: Span) -> list[float]:
    """The time of each order a `check_order` run checked: a scored batch is one run for many."""
    if run.name != "check_order":
        return []
    count = run.attributes.get("orders", 1)
    return [run.duration_ms / count] * count


def slowest_of(spans: Sequence[Span]) -> list[Span]:
    """The first steps of the slowest runs."""
    roots = [span for span in spans if span.parent_id is None]
    return sorted(roots, key=lambda root: root.duration_ms, reverse=True)[:SLOWEST]


def failed_of(spans: Sequence[Span]) -> list[tuple[Span, Span]]:
    """The newest runs with a failed step: each one's first step, and the step that failed first."""
    roots = {span.trace_id: span for span in spans if span.parent_id is None}
    bad = [span for span in spans if failed(span) and span.trace_id in roots]
    broken: dict[str, Span] = {}
    # A step inside the run says more than the run itself, which carries its error too.
    for span in sorted(bad, key=lambda s: (s.parent_id is None, utc(s.started_at))):
        broken.setdefault(span.trace_id, span)
    newest = sorted(broken, key=lambda trace: utc(roots[trace].started_at), reverse=True)[:FAILED]
    return [(roots[trace], broken[trace]) for trace in newest]


def speed_bins(times: Sequence[float]) -> list[SpeedBin]:
    bins = [
        SpeedBin(
            from_ms=low, to_ms=high, orders=sum(low <= ms and (high is None or ms < high) for ms in times)
        )
        for low, high in zip(BINS_MS, BINS_MS[1:], strict=False)
    ]
    used = [index for index, one in enumerate(bins) if one.orders]
    return bins[max(used[0] - 1, 0) : used[-1] + 2] if used else []


Shown = tuple[list[Span], list[tuple[Span, Span]]]


def shown_of(spans: Sequence[Span]) -> Shown:
    """The runs listed one by one: the slowest, and the newest that failed."""
    return slowest_of(spans), failed_of(spans)


def figures(
    spans: list[Span], hours: int, now: datetime, found: Names, shown: Shown
) -> ObservabilityOverview:
    """`spans` are those that started in the last `hours`; `shown` is `shown_of` them.

    A run with any failed step counts as one error. A bucket's p50 and p95 are of its orders.
    """
    bucket_minutes = math.ceil(hours * 60 / MAX_BUCKETS)
    width = timedelta(minutes=bucket_minutes)
    start = now - timedelta(hours=hours)
    count = math.ceil(timedelta(hours=hours) / width)

    traces: dict[str, list[Span]] = defaultdict(list)
    for span in spans:
        traces[span.trace_id].append(span)
    roots = [span for span in spans if span.parent_id is None]
    broken = {span.trace_id for span in spans if failed(span)}

    in_bucket: dict[int, list[Span]] = defaultdict(list)
    for root in roots:
        in_bucket[min(int((utc(root.started_at) - start) / width), count - 1)].append(root)
    buckets, speed = [], []
    for index in range(count):
        at = start + index * width
        orders = [ms for root in in_bucket[index] for ms in order_times(root)]
        buckets.append(
            TimeBucket(
                at=at,
                orders=len(orders),
                requests=sum(root.name == "api_request" for root in in_bucket[index]),
                errors=sum(root.trace_id in broken for root in in_bucket[index]),
                p50_ms=percentile(orders, 50) if orders else None,
                p95_ms=percentile(orders, 95) if orders else None,
            )
        )
        for low, high in zip(BANDS_MS, BANDS_MS[1:], strict=False):
            within = sum(low <= ms and (high is None or ms < high) for ms in orders)
            if within:
                speed.append(SpeedCell(at=at, from_ms=low, to_ms=high, orders=within))

    by_step: dict[tuple[str, str], list[Span]] = defaultdict(list)
    by_model: dict[tuple[str, str], list[Span]] = defaultdict(list)
    checked = {root.trace_id for root in roots if root.name == "check_order"}
    for span in spans:
        if span.trace_id in checked:
            by_step[span.name, span.part].append(span)
        if span.name == "ai_call":
            by_model[span.attributes.get("model", ""), span.attributes.get("role", "")].append(span)
    steps = [
        StepStat(
            name=name,
            part=part,
            runs=len(group),
            errors=sum(failed(span) for span in group),
            p50_ms=percentile([span.duration_ms for span in group], 50),
            p95_ms=percentile([span.duration_ms for span in group], 95),
            max_ms=max(span.duration_ms for span in group),
        )
        for (name, part), group in sorted(by_step.items())
    ]
    ai = []
    for (model, role), calls in sorted(by_model.items()):
        totals = Counter()
        for call in calls:
            for key in ("prompt_tokens", "completion_tokens", "cost_usd"):
                totals[key] += call.attributes.get(key) or 0
        priced = any("cost_usd" in call.attributes for call in calls)
        ai.append(
            AiUse(
                model=model,
                role=role,
                calls=len(calls),
                errors=sum(failed(call) for call in calls),
                prompt_tokens=totals["prompt_tokens"],
                completion_tokens=totals["completion_tokens"],
                cost_usd=totals["cost_usd"] if priced else None,
            )
        )

    return ObservabilityOverview(
        hours=hours,
        bucket_minutes=bucket_minutes,
        orders=sum(len(order_times(root)) for root in roots),
        requests=sum(root.name == "api_request" for root in roots),
        errors=sum(root.trace_id in broken for root in roots),
        buckets=buckets,
        speed=speed,
        speed_bins=speed_bins([ms for root in roots for ms in order_times(root)]),
        steps=steps,
        ai=ai,
        slowest=[RunSummary(**summary(traces[root.trace_id], root, found)) for root in shown[0]],
        failed=[
            FailedRun(
                **summary(traces[root.trace_id], root, found),
                failed_step=step.name,
                error=step.error or f"The request was answered with {step.attributes.get('status')}.",
            )
            for root, step in shown[1]
        ],
    )


async def overview(
    session: AsyncSession, viewer: Viewer, hours: int, workspace: Workspace | None
) -> ObservabilityOverview:
    now = datetime.now(UTC)
    query = select(*COLUMNS).where(Span.started_at >= now - timedelta(hours=hours), visible(viewer, Span))
    if workspace:
        query = query.where(Span.workspace_id == workspace.id)
    spans = []
    result = await session.stream(query.execution_options(yield_per=CHUNK))
    async for chunk in result.partitions():
        spans.extend(chunk)
        await asyncio.sleep(0)
    shown = await asyncio.to_thread(shown_of, spans)
    found = await names(session, shown[0] + [root for root, _ in shown[1]])
    return await asyncio.to_thread(figures, spans, hours, now, found, shown)
