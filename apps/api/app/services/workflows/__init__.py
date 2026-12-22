"""Workflows (spec 7). Importing this package registers the kinds; another one joins `engine.REGISTRY`."""

from app.services.workflows import clear_queue, health_round, improve_models, train_own_ai
from app.services.workflows.engine import REGISTRY, Context, Engine, Kind, NeedsYou

REGISTRY["improve_models"] = improve_models.KIND
REGISTRY["clear_queue"] = clear_queue.KIND
REGISTRY["health_round"] = health_round.KIND
REGISTRY["train_own_ai"] = train_own_ai.KIND

__all__ = ["REGISTRY", "Context", "Engine", "Kind", "NeedsYou"]
