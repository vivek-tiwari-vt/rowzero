import asyncio
import hashlib
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.schemas.gpu import (
    MAX_ROWS,
    ContextSyncResponse,
    FitPredictRequest,
    FitPredictResponse,
    GPUBatchScoreResponse,
    GPUContextBundle,
)
from app.services.tracing import current_trace_id, recorder

SYNC_TIMEOUT_S = 60.0
HEALTH_TIMEOUT_S = 1.0
FIT_PREDICT_TIMEOUT_S = 60.0
COOLDOWN_S = 30.0
STALE = (404, 409)
logger = logging.getLogger(__name__)


class WorkerUnavailable(RuntimeError):
    pass


class WorkerRejected(RuntimeError):
    """`for_record` is kept in place of the message, which may repeat the rows that were sent."""

    def __init__(self, message: str, for_record: str = "the worker refused the request") -> None:
        super().__init__(message)
        self.for_record = for_record


@dataclass
class Tier:
    name: str
    http: httpx.AsyncClient
    synced: dict[str, tuple[str, str]] = field(default_factory=dict)
    down_until: float = 0.0


async def add_caller_headers(request: httpx.Request) -> None:
    """The trace id, and how long the answer is waited for: the worker drops work nobody waits for."""
    wait = request.extensions.get("timeout", {}).get("read")
    if wait is not None:
        request.headers["X-Wait-S"] = str(wait)
    trace_id = current_trace_id()
    if trace_id:
        request.headers["X-Trace-Id"] = trace_id


def bundle_hash(bundle: GPUContextBundle) -> str:
    return hashlib.sha256(bundle.model_dump_json().encode()).hexdigest()


def checked(response: httpx.Response) -> httpx.Response:
    """A 5xx is the worker failing (try the next tier); a 4xx is our request being wrong (do not)."""
    if response.status_code >= 500:
        response.raise_for_status()
    if response.status_code >= 400:
        # The worker's own words may repeat private rows. Only translate known error codes.
        logger.warning("The model worker refused a request with status %s", response.status_code)
        if response.status_code == 422 and response.headers.get("X-RowZero-Error") == "tlp_class_limit":
            raise WorkerRejected(
                "Kumo-Labs TLP on CUDA supports up to 8 classes in the examples. "
                "Group related classes or use the CPU worker.",
                for_record="status 422 tlp_class_limit",
            )
        raise WorkerRejected(
            "The scoring engine could not use this request.",
            for_record=f"status {response.status_code}",
        )
    return response


class GpuClient:
    """Scores rows on the primary worker, or on the fallback when the primary does not answer in time.

    Postgres holds the bundles. A tier is sent the bundle before its first score and again whenever
    it reports that it has none, or a different one.
    """

    def __init__(
        self,
        tiers: list[Tier],
        score_timeout_s: float,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.tiers = tiers
        for tier in tiers:
            tier.http.event_hooks["request"].append(add_caller_headers)
        self.score_timeout_s = score_timeout_s
        self.clock = clock
        # The engine that last answered for the orders; a workshop check never sets it.
        self.engine: str | None = None

    async def _first_answering(self, call: Callable[[Tier], Any], cool_down: bool = True) -> tuple[Any, str]:
        now = self.clock()
        usable = [tier for tier in self.tiers if tier.down_until <= now] or self.tiers
        failures = []
        for tier in usable:
            try:
                return await call(tier), tier.name
            except (httpx.TransportError, httpx.HTTPStatusError) as error:
                if cool_down:
                    tier.down_until = self.clock() + COOLDOWN_S
                failures.append(f"{tier.name} ({tier.http.base_url}): {type(error).__name__}")
        # Which worker and where is for the log; the message reaches visitors.
        logger.warning("No model worker answered: %s", "; ".join(failures))
        raise WorkerUnavailable("The scoring engine does not answer right now. Try again in a minute.")

    async def _sync_on(self, tier: Tier, bundle: GPUContextBundle, persist: bool) -> ContextSyncResponse:
        response = await tier.http.post(
            "/context/sync",
            params={"persist": str(persist).lower()},
            content=bundle.model_dump_json(),
            headers={"content-type": "application/json"},
            timeout=SYNC_TIMEOUT_S,
        )
        synced = ContextSyncResponse.model_validate(checked(response).json())
        tier.synced[bundle.workspace_id] = (bundle_hash(bundle), synced.context_key)
        self.engine = synced.engine_used
        recorder.add_step("model_compute", "model", synced.fit_ms, engine=synced.engine_used)
        return synced

    async def _score_on(
        self, tier: Tier, bundle: GPUContextBundle, rows: list[dict[str, Any]], persist: bool
    ) -> GPUBatchScoreResponse:
        for attempt in (1, 2):
            known = tier.synced.get(bundle.workspace_id)
            if known is None or known[0] != bundle_hash(bundle):
                synced_key = (await self._sync_on(tier, bundle, persist)).context_key
            else:
                synced_key = known[1]
            body = {
                "workspace_id": bundle.workspace_id,
                "rows": rows,
                "context_key": synced_key,
            }
            response = await tier.http.post("/score", json=body, timeout=self.score_timeout_s)
            if response.status_code in STALE and attempt == 1:
                tier.synced.pop(bundle.workspace_id, None)
                continue
            scored = GPUBatchScoreResponse.model_validate(checked(response).json())
            recorder.add_step("model_compute", "model", scored.gpu_inference_ms, engine=scored.engine_used)
            self.engine = scored.engine_used
            return scored
        raise AssertionError("unreachable")

    async def sync(self, bundle: GPUContextBundle, persist: bool = True) -> tuple[ContextSyncResponse, str]:
        return await self._first_answering(lambda tier: self._sync_on(tier, bundle, persist))

    async def score(
        self, bundle: GPUContextBundle, rows: list[dict[str, Any]], persist: bool = True
    ) -> tuple[GPUBatchScoreResponse, str]:
        """At most 128 rows. Returns the scores and the name of the tier that answered."""
        if len(rows) > MAX_ROWS:
            raise ValueError(
                f"{len(rows)} rows in one call; the worker takes at most {MAX_ROWS}. Send them in chunks."
            )
        return await self._first_answering(lambda tier: self._score_on(tier, bundle, rows, persist))

    async def fit_predict(self, request: FitPredictRequest) -> tuple[FitPredictResponse, str]:
        """Learn from the request's rows and answer its questions; the worker keeps nothing.

        A failure here never takes a tier out of use: a workshop check must not move live orders."""

        async def ask(tier: Tier) -> FitPredictResponse:
            response = await tier.http.post(
                "/fit-predict",
                content=request.model_dump_json(),
                headers={"content-type": "application/json"},
                timeout=FIT_PREDICT_TIMEOUT_S,
            )
            answered = FitPredictResponse.model_validate(checked(response).json())
            recorder.add_step("model_compute", "model", answered.ms, engine=answered.engine_used)
            return answered

        return await self._first_answering(ask, cool_down=False)

    async def health(self) -> dict[str, Any]:
        async def ask(tier: Tier) -> dict[str, Any]:
            return checked(await tier.http.get("/health", timeout=HEALTH_TIMEOUT_S)).json()

        try:
            body, name = await self._first_answering(ask)
        except WorkerUnavailable:
            return {"connected": False, "tier": None}
        return {"connected": True, "tier": name} | body

    async def probe(self, timeout_s: float) -> dict[str, Any] | None:
        """The `/health` answer of the first tier, in order, that gives one in time; None if none does.

        For the heartbeat: unlike `health`, asking never takes a tier out of use.
        """

        async def ask(tier: Tier) -> dict[str, Any]:
            return checked(await tier.http.get("/health", timeout=timeout_s)).json()

        # Asked together, so a tier that hangs does not use up the time of the next one.
        asked = [asyncio.create_task(asyncio.wait_for(ask(tier), timeout_s)) for tier in self.tiers]
        try:
            for answer in asked:
                try:
                    body = await answer
                    # The first worker is asked even while another answers the orders.
                    self.engine = self.engine or body.get("engine_used")
                    return body
                except (httpx.HTTPError, WorkerRejected, TimeoutError, OSError, ValueError) as error:
                    logger.warning("A GPU worker did not answer /health: %s", type(error).__name__)
            return None
        finally:
            for answer in asked:
                answer.cancel()
            await asyncio.gather(*asked, return_exceptions=True)

    async def simulate_preemption(self) -> tuple[dict[str, Any], str]:
        async def drill(tier: Tier) -> dict[str, Any]:
            return checked(await tier.http.post("/preemption/simulate", timeout=SYNC_TIMEOUT_S)).json()

        return await self._first_answering(drill)

    async def drop(self, slug: str) -> None:
        """Has every tier forget a removed business. A tier that does not answer is caught by `prune`."""
        for tier in self.tiers:
            for name in [n for n in tier.synced if n == slug or n.startswith(f"arena:{slug}:")]:
                del tier.synced[name]
            try:
                checked(await tier.http.delete(f"/context/{slug}", timeout=HEALTH_TIMEOUT_S))
            except (httpx.HTTPError, WorkerRejected) as error:
                logger.warning("The %s worker kept a removed business: %s", tier.name, type(error).__name__)

    async def prune(self, slugs: Callable[[], Awaitable[set[str]]]) -> None:
        """Has every answering tier forget what it holds for a business that is not among `slugs`."""
        for tier in self.tiers:
            try:
                held = checked(await tier.http.get("/context", timeout=HEALTH_TIMEOUT_S)).json()
            except (httpx.HTTPError, WorkerRejected, ValueError) as error:
                logger.warning("The %s worker could not be asked: %s", tier.name, type(error).__name__)
                continue
            # Read after the list, so a business added meanwhile is not taken for a removed one.
            alive = await slugs()
            named = {name.split(":")[1] if name.startswith("arena:") else name for name in held}
            for slug in named - alive:
                await self.drop(slug)

    async def aclose(self) -> None:
        for tier in self.tiers:
            await tier.http.aclose()


def gpu_client_from_urls(
    primary_url: str, fallback_url: str, score_timeout_s: float, token: str = ""
) -> GpuClient:
    """`token` is the workers' WORKER_TOKEN, when they ask for one."""
    headers = {"authorization": f"Bearer {token}"} if token else None
    tiers = [Tier("primary", httpx.AsyncClient(base_url=primary_url, headers=headers))]
    if fallback_url:
        tiers.append(Tier("fallback", httpx.AsyncClient(base_url=fallback_url, headers=headers)))
    return GpuClient(tiers, score_timeout_s)
