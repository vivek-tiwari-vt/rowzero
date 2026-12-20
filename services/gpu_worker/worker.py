import threading
import time
from datetime import UTC, datetime

from adapters.context import ScoringContext
from adapters.tabular_foundation import Engine
from checkpoint_store import CheckpointStore
from contracts import ContextSyncResponse, GPUBatchScoreRequest, GPUBatchScoreResponse, GPUContextBundle


def elapsed_ms(started: float) -> float:
    return round((time.perf_counter() - started) * 1000, 2)


class UnknownWorkspace(LookupError):
    pass


class Worker:
    """Holds the context bundles and the one fitted engine. A model keeps a single fitted context,
    so the engine is refitted when a request is for another workspace; the lock keeps fit and
    predict of one request together."""

    def __init__(self, engine: Engine, store: CheckpointStore) -> None:
        self.engine = engine
        self.store = store
        self.contexts: dict[str, ScoringContext] = {}
        self.fitted_key: str | None = None
        self.last_checkpoint_at: datetime | None = None
        self.last_restore_ms: float | None = None
        self.lock = threading.Lock()

    def _build(self, bundle: GPUContextBundle) -> ScoringContext:
        return ScoringContext.build(bundle, with_predicates=not self.engine.reads_policy_text)

    def _fit(self, context: ScoringContext) -> float:
        started = time.perf_counter()
        self.engine.fit(context)
        self.fitted_key = context.key
        return elapsed_ms(started)

    def sync(self, bundle: GPUContextBundle) -> ContextSyncResponse:
        context = self._build(bundle)
        with self.lock:
            fit_ms = self._fit(context)
            started = time.perf_counter()
            self.store.save(bundle)
            checkpoint_ms = elapsed_ms(started)
            self.contexts[bundle.workspace_id] = context
            self.last_checkpoint_at = datetime.now(UTC)
        return ContextSyncResponse(
            workspace_id=bundle.workspace_id,
            policy_version=bundle.policy_version,
            anchor_count=len(bundle.anchors),
            engine_used=self.engine.label,
            policy_predicates=[predicate.name for predicate in context.predicates],
            policy_clauses_not_applied=context.clauses_not_applied,
            unobserved_classes=context.unobserved_classes,
            fit_ms=fit_ms,
            checkpoint_ms=checkpoint_ms,
        )

    def score(self, request: GPUBatchScoreRequest) -> GPUBatchScoreResponse:
        with self.lock:
            context = self.contexts.get(request.workspace_id)
            if context is None:
                raise UnknownWorkspace(request.workspace_id)
            started = time.perf_counter()
            if self.fitted_key != context.key:
                self._fit(context)
            frame = context.frame(request.rows)
            probabilities, quantiles = self.engine.predict(context, frame)
            inference_ms = elapsed_ms(started)
        return GPUBatchScoreResponse(
            scores=context.to_scores(frame, probabilities, quantiles),
            gpu_inference_ms=inference_ms,
            gpu_device_name=self.engine.device_name,
            gpu_vram_allocated_mb=round(self.engine.vram_mb(), 1),
            engine_used=self.engine.label,
            unobserved_classes=context.unobserved_classes,
        )

    def restore(self) -> int:
        """Reload every bundle from the checkpoint store. Engines are fitted again on first use."""
        with self.lock:
            started = time.perf_counter()
            self.contexts = {bundle.workspace_id: self._build(bundle) for bundle in self.store.load_all()}
            self.fitted_key = None
            self.last_restore_ms = elapsed_ms(started)
            return len(self.contexts)

    def flush(self) -> int:
        with self.lock:
            for context in self.contexts.values():
                self.store.save(context.bundle)
            if self.contexts:
                self.last_checkpoint_at = datetime.now(UTC)
            return len(self.contexts)

    def simulate_preemption(self) -> dict:
        """Flush, forget everything, reload from the store and refit the workspace that was live."""
        before = {name: context.key for name, context in self.contexts.items()}
        live = next((name for name, context in self.contexts.items() if context.key == self.fitted_key), None)
        started = time.perf_counter()
        self.flush()
        flush_ms = elapsed_ms(started)
        restore_started = time.perf_counter()
        self.restore()
        restore_ms = elapsed_ms(restore_started)
        refit_ms = 0.0
        if live is not None:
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
            "vram_mb": round(self.engine.vram_mb(), 1),
            "workspaces": len(self.contexts),
            "checkpoint_store": self.store.label,
            "last_checkpoint_at": self.last_checkpoint_at.isoformat() if self.last_checkpoint_at else None,
            "last_restore_ms": self.last_restore_ms,
        }
