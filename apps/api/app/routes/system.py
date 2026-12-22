from fastapi import APIRouter, Request

from app.routes.deps import Who, limit_forensics
from app.schemas.api import GpuWorkerHealth, HealthResponse, PreemptionDrill
from app.services.health import recovery_drill

router = APIRouter()


@router.get("/health")
async def health(request: Request) -> HealthResponse:
    state = request.app.state
    worker = await state.gpu.health()
    known = {name: worker[name] for name in GpuWorkerHealth.model_fields if name in worker}
    return HealthResponse(
        status="ok" if worker["connected"] else "degraded",
        nebius_token_factory=state.llm.health(),
        gpu_worker=GpuWorkerHealth(**known),
    )


@router.post("/finops/simulate-preemption")
async def simulate_preemption(request: Request, who: Who) -> PreemptionDrill:
    """Has the answering worker write its checkpoints, drop its state and reload it from the object store."""
    limit_forensics(request)
    state = request.app.state
    async with state.sessions() as session:
        report = await recovery_drill(state.gpu, state.streams, session, who)
        await session.commit()
    return report
