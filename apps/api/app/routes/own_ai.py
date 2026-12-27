""" "Train your own AI" (spec 9.9): own AIs and their examples, the cost, training, opening and asking."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import JSONResponse

from app.models.entities import OwnAi, WorkflowRun
from app.routes.deps import Keeper, Who, limit_forensics, limit_scores, needs, take
from app.schemas.own_ai import (
    Ask,
    AskOut,
    Claim,
    ClaimVerdict,
    Estimate,
    ExamAnswer,
    ExampleChange,
    ExamplePage,
    ExamplesIn,
    Gather,
    OwnAiCard,
    OwnAiCreate,
    OwnAiOut,
    OwnAiSummary,
    OwnGoLive,
    OwnLiveOut,
    Thumbs,
    TrainChoices,
    TrainStart,
)
from app.schemas.workflows import WorkflowRunOut
from app.services.access import Viewer
from app.services.own_ai import live, store
from app.services.own_ai.store import Own
from app.services.workflows.train_own_ai import CostChanged, begin
from app.services.workspaces import get_owned, get_workspace

router = APIRouter()
Trainer = Annotated[Viewer, needs("train_models")]


def own_ai(request: Request) -> Own:
    return request.app.state.own


Deps = Annotated[Own, Depends(own_ai)]


@router.get("/workspaces/{slug}/own-ai")
async def list_own(slug: str, deps: Deps, who: Who) -> list[OwnAiSummary]:
    async with deps.sessions() as session:
        return await store.visible_own(session, slug, who)


@router.post("/workspaces/{slug}/own-ai", status_code=201)
async def create_own(slug: str, body: OwnAiCreate, deps: Deps, who: Keeper) -> OwnAiOut:
    async with deps.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        own = await store.create(deps, session, who, workspace, body)
        await session.commit()
        return await store.own_out(session, own)


@router.post("/own-ai/{own_id}/copy", status_code=201)
async def copy_own(own_id: UUID, request: Request, deps: Deps, who: Keeper) -> OwnAiOut:
    limit_scores(request)
    async with deps.sessions() as session:
        original, workspace = await get_owned(session, OwnAi, own_id, who)
        own = await store.copy(session, who, original, workspace)
        await session.commit()
        return await store.own_out(session, own)


@router.get("/own-ai/{own_id}")
async def get_own(own_id: UUID, deps: Deps, who: Who) -> OwnAiOut:
    async with deps.sessions() as session:
        own, _ = await get_owned(session, OwnAi, own_id, who)
        return await store.own_out(session, own)


@router.delete("/own-ai/{own_id}", status_code=204)
async def delete_own(own_id: UUID, request: Request, deps: Deps, who: Trainer) -> None:
    await store.remove(deps, request.app.state.workflows, who, own_id)


@router.get("/own-ai/{own_id}/examples")
async def list_examples(
    own_id: UUID,
    deps: Deps,
    who: Who,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> ExamplePage:
    async with deps.sessions() as session:
        own, _ = await get_owned(session, OwnAi, own_id, who)
        return await store.page(session, own, offset, limit)


@router.get("/own-ai/{own_id}/exam")
async def exam(
    own_id: UUID, model_id: UUID, deps: Deps, who: Who, limit: Annotated[int, Query(ge=1, le=240)] = 20
) -> list[ExamAnswer]:
    async with deps.sessions() as session:
        own, _ = await get_owned(session, OwnAi, own_id, who)
        return await store.exam_answers(session, own, model_id, limit)


@router.post("/own-ai/{own_id}/examples", status_code=201)
async def add_examples(
    own_id: UUID, body: ExamplesIn, request: Request, deps: Deps, who: Keeper
) -> ExamplePage:
    limit_scores(request)
    async with deps.sessions() as session:
        own, workspace = await get_owned(session, OwnAi, own_id, who, change=True)
        await store.typed(deps, session, who, own, workspace, body.rows)
        await session.commit()
        return await store.page(session, own, 0, 50)


@router.post("/own-ai/{own_id}/gather", status_code=201)
async def gather(own_id: UUID, body: Gather, request: Request, deps: Deps, who: Keeper) -> OwnAiOut:
    limit_forensics(request)
    async with deps.sessions() as session:
        own, workspace = await get_owned(session, OwnAi, own_id, who, change=True)
        await store.gather(deps, session, who, own, workspace, body)
        await session.commit()
        return await store.own_out(session, own)


@router.patch("/own-examples/{example_id}")
async def change_example(example_id: UUID, body: ExampleChange, deps: Deps, who: Keeper) -> ExamplePage:
    async with deps.sessions() as session:
        row, own, workspace = await store.example_of(session, example_id, who)
        store.change_example(row, body, deps.settings.pii_hash_secret.encode())
        store.note(session, "examples_added", who, own, workspace, changed=1)
        await session.commit()
        return ExamplePage(total=1, rows=[store.example_out(row)])


@router.delete("/own-examples/{example_id}", status_code=204)
async def delete_example(example_id: UUID, deps: Deps, who: Keeper) -> None:
    async with deps.sessions() as session:
        row, own, workspace = await store.example_of(session, example_id, who)
        await session.delete(row)
        store.note(session, "examples_added", who, own, workspace, removed=1)
        await session.commit()


@router.post("/own-ai/{own_id}/estimate")
async def estimate(own_id: UUID, body: TrainChoices, deps: Deps, who: Who) -> Estimate:
    async with deps.sessions() as session:
        own, _ = await get_owned(session, OwnAi, own_id, who)
        worked, _ = await store.cost(deps, session, who, own, body)
        return worked


@router.post("/own-ai/{own_id}/train", status_code=202, response_model=WorkflowRunOut)
async def train(own_id: UUID, body: TrainStart, request: Request, who: Trainer) -> WorkflowRunOut | Response:
    """Refused with 409 and the new `estimate` when the approved cost no longer matches."""
    engine = request.app.state.workflows
    async with engine.sessions() as session:
        await get_owned(session, OwnAi, own_id, who, change=True)
    limit_forensics(request)
    try:
        run_id = await begin(engine, who, own_id, body)
    except CostChanged as changed:
        return JSONResponse(
            {"detail": str(changed), "estimate": changed.estimate.model_dump(mode="json")}, status_code=409
        )
    async with engine.sessions() as session:
        row, workspace = await get_owned(session, WorkflowRun, run_id, who)
        return (await engine.outputs(session, workspace, [row], who))[0]


@router.post("/own-ai/{own_id}/live")
async def go_live(own_id: UUID, body: OwnGoLive, deps: Deps, who: Who) -> OwnLiveOut:
    """`access_key` is shown this once."""
    key = await live.go_live(deps, who, own_id, body.model_id)
    async with deps.sessions() as session:
        own, _ = await get_owned(session, OwnAi, own_id, who)
        return OwnLiveOut(own_ai=await store.own_out(session, own), access_key=key)


@router.post("/own-ai/{own_id}/sleep")
async def sleep(own_id: UUID, deps: Deps, who: Who) -> OwnAiOut:
    await live.sleep(deps, who, own_id)
    return await get_own(own_id, deps, who)


@router.post("/own-ai/{own_id}/wake")
async def wake(own_id: UUID, deps: Deps, who: Who) -> OwnAiOut:
    await live.wake(deps, who, own_id)
    return await get_own(own_id, deps, who)


@router.get(
    "/own-models/{own_model_id}/download",
    response_class=Response,
    responses={200: {"content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}}},
)
async def download_model(own_model_id: UUID, request: Request, deps: Deps, who: Trainer) -> Response:
    limit_scores(request)
    data = await store.download_model(deps, own_model_id, who)
    return Response(
        data,
        media_type="application/zip",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": 'attachment; filename="rowzero-sorter.zip"',
        },
    )


@router.post("/own-models/{own_model_id}/claim")
async def claim(own_model_id: UUID, body: Claim, deps: Deps, who: Who) -> ClaimVerdict:
    async with deps.sessions() as session:
        return await store.claim(deps, session, own_model_id, who, body)


# The page for users: anyone may use these while the AI is open.


@router.get("/own-ai/{ai_slug}/card")
async def card(ai_slug: str, deps: Deps) -> OwnAiCard:
    return await live.card(deps, ai_slug)


@router.post("/own-ai/{ai_slug}/ask")
async def ask(ai_slug: str, body: Ask, request: Request, deps: Deps) -> AskOut:
    """Programs may send the access key as `Authorization: Bearer <key>`; a wrong one is refused."""
    sent = request.headers.get("authorization", "")
    key = sent.removeprefix("Bearer ") if sent.startswith("Bearer ") else None
    take(request, request.app.state.ask_limiter)
    return await live.ask(deps, ai_slug, body, key)


@router.post("/own-ai/{ai_slug}/thumbs", status_code=204)
async def thumbs(ai_slug: str, body: Thumbs, request: Request, deps: Deps, who: Who) -> None:
    take(request, request.app.state.ask_limiter)
    await live.thumbs(deps, who, ai_slug, body)
