import logging
import threading
import time
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

from adapters.context import ScoringContext, readable, typed
from adapters.policy_predicates import parse_policy
from adapters.tabular_foundation import Engine
from checkpoint_store import CheckpointStore
from contracts import (
    ENGINE_CUDA,
    TLP_MAX_CLASSES,
    ContextSyncResponse,
    FitPredictRequest,
    FitPredictResponse,
    GPUBatchScoreRequest,
    GPUBatchScoreResponse,
    GPUContextBundle,
)


def elapsed_ms(started: float) -> float:
    return round((time.perf_counter() - started) * 1000, 2)


logger = logging.getLogger(__name__)


class UnknownWorkspace(LookupError):
    pass


class StaleContext(LookupError):
    pass


class TlpClassLimit(ValueError):
    """The CUDA classifier cannot read this many distinct target labels."""


class Overdue(RuntimeError):
    """The caller stopped waiting before the request's turn came; nothing was done."""


@contextmanager
def turn(lock: threading.Lock, give_up_at: float | None) -> Iterator[None]:
    """Holds `lock`, unless `give_up_at` (`time.monotonic` seconds, None for never) passes first."""
    wait = -1 if give_up_at is None else max(give_up_at - time.monotonic(), 0)
    if not lock.acquire(timeout=wait):
        raise Overdue
    try:
        if give_up_at is not None and time.monotonic() >= give_up_at:
            raise Overdue
        yield
    finally:
        lock.release()


class Worker:
    """Holds the context bundles and the engine. The engine keeps a few fitted businesses (one on a
    GPU) and is fitted again for any other; the lock keeps fit and predict of one request together."""

    def __init__(self, engine: Engine, store: CheckpointStore) -> None:
        self.engine = engine
        self.store = store
        self.contexts: dict[str, ScoringContext] = {}
        self.unpersisted: set[str] = set()
        self.live_key: str | None = None
        self.last_checkpoint_at: datetime | None = None
        self.last_restore_ms: float | None = None
        self.lock = threading.Lock()
        self.checker: Engine | None = None
        self.check_lock = threading.Lock()

    def _build(self, bundle: GPUContextBundle) -> ScoringContext:
        return ScoringContext.build(bundle, with_predicates=not self.engine.reads_policy_text)

    def _check_labels(self, labels: Iterable[str | float]) -> None:
        if self.engine.label == ENGINE_CUDA and (count := len(set(labels))) > TLP_MAX_CLASSES:
            raise TlpClassLimit(
                f"Kumo-Labs TLP on CUDA supports up to {TLP_MAX_CLASSES} observed classes. "
                f"These examples contain {count}. Group related classes or use the CPU worker."
            )

    def _fit(self, context: ScoringContext) -> float:
        # Check before a fit can evict the current business, including on first use after a restore.
        self._check_labels(context.labels)
        started = time.perf_counter()
        self.engine.fit(context)
        self.live_key = context.key
        return elapsed_ms(started)

    def sync(
        self, bundle: GPUContextBundle, persist: bool = True, give_up_at: float | None = None
    ) -> ContextSyncResponse:
        """`persist=False` serves the bundle from memory only (arena runs): no checkpoint, gone after a restart."""
        context = self._build(bundle)
        with turn(self.lock, give_up_at):
            fit_ms = self._fit(context)
            checkpoint_ms = 0.0
            # Kept first: the checkpoint is only a copy for recovery, and a store that is away must not
            # stop the engine from answering.
            self.contexts[bundle.workspace_id] = context
            saved = False
            if persist:
                started = time.perf_counter()
                try:
                    self.store.save(bundle)
                    saved = True
                except Exception:
                    logger.exception("The checkpoint of %s could not be saved", bundle.workspace_id)
                checkpoint_ms = elapsed_ms(started)
            if saved:
                self.last_checkpoint_at = datetime.now(UTC)
                self.unpersisted.discard(bundle.workspace_id)
            else:
                self.unpersisted.add(bundle.workspace_id)
        return ContextSyncResponse(
            workspace_id=bundle.workspace_id,
            policy_version=bundle.policy_version,
            anchor_count=len(bundle.anchors),
            context_key=context.key,
            persisted=saved,
            engine_used=self.engine.label,
            policy_predicates=[predicate.name for predicate in context.predicates],
            policy_clauses_not_applied=context.clauses_not_applied,
            unobserved_classes=context.unobserved_classes,
            fit_ms=fit_ms,
            checkpoint_ms=checkpoint_ms,
        )

    def score(self, request: GPUBatchScoreRequest, give_up_at: float | None = None) -> GPUBatchScoreResponse:
        with turn(self.lock, give_up_at):
            context = self.contexts.get(request.workspace_id)
            if context is None:
                raise UnknownWorkspace(request.workspace_id)
            if request.context_key is not None and request.context_key != context.key:
                raise StaleContext(request.workspace_id)
            started = time.perf_counter()
            if not self.engine.fitted(context):
                self._fit(context)
            self.live_key = context.key
            frame = context.frame(request.rows)
            probabilities, quantiles = self.engine.predict(context, frame)
            inference_ms = elapsed_ms(started)
        return GPUBatchScoreResponse(
            scores=context.to_scores(frame, probabilities, quantiles),
            gpu_inference_ms=inference_ms,
            gpu_device_name=self.engine.device_name,
            gpu_vram_allocated_mb=round(self.engine.vram_mb(), 1),
            engine_used=self.engine.label,
            context_key=context.key,
            unobserved_classes=context.unobserved_classes,
        )

    def fit_predict(self, request: FitPredictRequest, give_up_at: float | None = None) -> FitPredictResponse:
        """Learns and answers on a second engine under its own lock, and stores nothing. The engine holds the
        rows until the next check or until a workspace is dropped."""
        with turn(self.check_lock, give_up_at):
            if request.task == "classification":
                self._check_labels(request.answers)
            if self.checker is None:
                self.checker = self.engine.spare()
            started = time.perf_counter()
            kinds = dict(request.column_kinds)
            learn, ask = typed(request.rows, kinds), typed(request.ask, kinds)
            if not self.checker.reads_policy_text:
                predicates, _ = parse_policy(request.natural_language_policy, kinds, learn)
                learn, ask = (readable(frame, request.column_kinds, predicates) for frame in (learn, ask))
                kinds = {column: kinds.get(column, "categorical") for column in learn.columns}
            classes, answers = self.checker.fit_predict(request, kinds, learn, ask)
            ms = elapsed_ms(started)
        return FitPredictResponse(
            classes=classes,
            chances=None if classes is None else answers.tolist(),
            quantiles=answers.tolist() if classes is None else None,
            ms=ms,
            engine_used=self.checker.label,
        )

    def held(self) -> list[str]:
        with self.lock:
            return sorted(self.contexts)

    def drop(self, workspace_id: str) -> None:
        """Forgets a workspace's examples and rules, also from the store and from its arena runs.
        Gone or never there is the same."""
        with self.lock:
            self.store.delete(workspace_id)
            mine = (workspace_id, f"arena:{workspace_id}:")
            names = [name for name in self.contexts if name == mine[0] or name.startswith(mine[1])]
            if names:
                # Any kept fit may hold their rows, also one of an older bundle.
                self.live_key = None
                self.engine.forget()
            # Only now: while a name is listed, the heartbeat asks again.
            for name in names:
                del self.contexts[name]
                self.unpersisted.discard(name)
        # Outside the live lock: a check in progress may take a while.
        with self.check_lock:
            if self.checker is not None:
                self.checker.forget()

    def restore(self) -> int:
        """Reload every bundle from the checkpoint store. The engine forgets and is fitted again on first use."""
        with self.lock:
            started = time.perf_counter()
            self.contexts = {bundle.workspace_id: self._build(bundle) for bundle in self.store.load_all()}
            self.unpersisted.clear()
            self.live_key = None
            self.engine.forget()
            self.last_restore_ms = elapsed_ms(started)
            return len(self.contexts)

    def flush(self) -> int:
        with self.lock:
            durable = [context for name, context in self.contexts.items() if name not in self.unpersisted]
            for context in durable:
                self.store.save(context.bundle)
            if durable:
                self.last_checkpoint_at = datetime.now(UTC)
            return len(durable)

    def simulate_preemption(self) -> dict:
        """Flush, forget everything, reload from the store and refit the workspace that was live."""
        before = {
            name: context.key for name, context in self.contexts.items() if name not in self.unpersisted
        }
        live = next((name for name, context in self.contexts.items() if context.key == self.live_key), None)
        started = time.perf_counter()
        self.flush()
        flush_ms = elapsed_ms(started)
        restore_started = time.perf_counter()
        self.restore()
        restore_ms = elapsed_ms(restore_started)
        refit_ms = 0.0
        if live in self.contexts:
            with self.lock:
                refit_ms = self._fit(self.contexts[live])
        after = {name: context.key for name, context in self.contexts.items()}
        return {
            "flush_ms": flush_ms,
            "restore_ms": restore_ms,
            "refit_ms": refit_ms,
            "recovery_ms": elapsed_ms(started),
            "bundles_restored": len(after),
            "anchors_restored": sum(len(context.bundle.anchors) for context in self.contexts.values()),
            "zero_loss": before == after,
            "checkpoint_store": self.store.label,
            "engine_used": self.engine.label,
        }

    def health(self) -> dict:
        return {
            "status": "ok",
            "engine_used": self.engine.label,
            "device_name": self.engine.device_name,
            "reads_policy_text": self.engine.reads_policy_text,
            "vram_mb": round(self.engine.vram_mb(), 1),
            "workspaces": len(self.contexts),
            "checkpoint_store": self.store.label,
            "last_checkpoint_at": self.last_checkpoint_at.isoformat() if self.last_checkpoint_at else None,
            "last_restore_ms": self.last_restore_ms,
        }
