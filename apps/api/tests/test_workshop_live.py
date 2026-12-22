"""Who answered, which model is live, and what orders are scored by."""

import uuid

import httpx
import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy.exc import IntegrityError

from adapters.fallback_engine import CalibratedHybridFallbackEngine
from app.models.entities import DataVersion, TrainedModel, Workspace
from app.services.gpu_client import GpuClient
from app.services.workshop.checks import train_job
from app.services.workshop.live import odd_score
from app.services.workshop.models import NVIDIA_ENGINES, reader_name
from checkpoint_store import CheckpointStore, MemoryObjects
from tests.conftest import Api
from tests.test_workshop_rows import make_pool, separable
from tests.test_workshop_train import Seen, seen_tier
from worker import Worker

NVIDIA = "kumo-tabular-small-cpu"


class NvidiaNamed(CalibratedHybridFallbackEngine):
    """The stand-in's arithmetic under NVIDIA's name: the model itself is not on test machines."""

    label = NVIDIA

    def spare(self) -> "NvidiaNamed":
        return NvidiaNamed()


class FailsAfter(Seen):
    """Answers this many checks, then times out."""

    def __init__(self, worker: Worker, answers: int) -> None:
        super().__init__(worker)
        self.answers = answers

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/fit-predict" and len(self.requests) >= self.answers:
            raise httpx.ReadTimeout("slow", request=request)
        return await super().handle_async_request(request)


def failing_over(worker: Worker, answers: int) -> GpuClient:
    nvidia = Worker(NvidiaNamed(), CheckpointStore(MemoryObjects()))
    tiers = [seen_tier("primary", FailsAfter(nvidia, answers)), seen_tier("second", Seen(worker))]
    return GpuClient(tiers, score_timeout_s=3.0)


@pytest.mark.parametrize(("answers", "name"), [(10_000, "nvidia_tabular"), (0, "stand_in"), (3, None)])
async def test_a_family_is_named_after_who_really_answered(
    worker: Worker, answers: int, name: str | None
) -> None:
    pool = make_pool(separable(40), separable(12, seed=2))
    result = await train_job(pool, "problem", "problem", failing_over(worker, answers))
    readers = {f.family: f.engines for f in result.families if f.family in ("nvidia_tabular", "stand_in")}
    assert set(readers) == ({name} if name else set())
    if name:
        assert (readers[name] <= NVIDIA_ENGINES) == (name == "nvidia_tabular")
    else:
        assert "nvidia_tabular" not in result.recipe.get("members", [])
        assert result.family not in ("nvidia_tabular", "stand_in")


def test_a_mixed_or_silent_reader_has_no_name() -> None:
    assert reader_name({NVIDIA, "cpu-dev-fallback"}) is None
    assert reader_name(set()) is None


@given(
    raw=st.floats(0, 1e9),
    more=st.floats(0, 1e9),
    line=st.floats(1e-6, 1e6),
    threshold=st.floats(0.01, 0.99),
)
def test_the_policys_line_means_the_detectors_line(raw, more, line, threshold) -> None:
    score = odd_score(raw, line, threshold)
    assert 0 <= score <= odd_score(raw + more, line, threshold) <= 1
    assert odd_score(line, line, threshold) == pytest.approx(threshold)
    assert raw > line or score <= threshold + 1e-9


async def test_the_database_holds_one_live_model_per_job(api: Api) -> None:
    async with api.app.state.sessions() as session:
        workspace = Workspace(
            slug="one-live",
            name="One",
            value_at_risk_column="v",
            controllable_levers=[],
            schema_profile={},
        )
        session.add(workspace)
        await session.flush()
        data = DataVersion(
            id=uuid.uuid4(), workspace_id=workspace.id, number=1, rows=[], removed=0, report={}
        )
        session.add(data)
        await session.flush()
        for number in (1, 2):
            session.add(
                TrainedModel(
                    workspace_id=workspace.id,
                    data_version_id=data.id,
                    job="problem",
                    target="label",
                    number=number,
                    family="logistic",
                    recipe={},
                    uses_made_up=False,
                    status="live",
                    results={},
                    fingerprint="f",
                )
            )
        with pytest.raises(IntegrityError):
            await session.flush()
