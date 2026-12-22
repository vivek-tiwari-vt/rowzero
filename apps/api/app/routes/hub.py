"""Hugging Face: searching models and datasets, and a team's own account."""

from typing import Annotated

from fastapi import APIRouter, Query, Request

from app.routes.deps import Who, limit_scores
from app.schemas.own_ai import HubAccountOut, HubConnect, HubDataset, HubModel
from app.services.own_ai import hub_account
from app.services.own_ai.hub import judge_model

router = APIRouter()
Search = Annotated[str, Query(max_length=120)]


@router.get("/hub/models")
async def search_models(
    request: Request, who: Who, search: Search = "", owner: Search = ""
) -> list[HubModel]:
    limit_scores(request)
    deps = request.app.state.own
    async with deps.sessions() as session:
        hub = deps.hub(await deps.hub_token(session, who))
    found = await hub.search_models(f"{owner}/{search}" if owner else search)
    return [judge_model(facts, deps.region) for facts in found]


@router.get("/hub/models/{owner}/{name}")
async def read_model(owner: str, name: str, request: Request, who: Who) -> HubModel:
    limit_scores(request)
    deps = request.app.state.own
    async with deps.sessions() as session:
        hub = deps.hub(await deps.hub_token(session, who))
    return judge_model(await hub.read_model(f"{owner}/{name}"), deps.region)


@router.get("/hub/datasets")
async def search_datasets(request: Request, who: Who, search: Search = "") -> list[HubDataset]:
    limit_scores(request)
    deps = request.app.state.own
    async with deps.sessions() as session:
        hub = deps.hub(await deps.hub_token(session, who))
    return await hub.search_datasets(search)


@router.get("/hub/datasets/{owner}/{name}")
async def read_dataset(owner: str, name: str, request: Request, who: Who) -> HubDataset:
    limit_scores(request)
    deps = request.app.state.own
    async with deps.sessions() as session:
        hub = deps.hub(await deps.hub_token(session, who))
    return await hub.read_dataset(f"{owner}/{name}")


@router.get("/team/hugging-face")
async def get_account(request: Request, who: Who) -> HubAccountOut:
    async with request.app.state.own.sessions() as session:
        return await hub_account.show(request.app.state.own, session, who)


@router.put("/team/hugging-face")
async def connect_account(body: HubConnect, request: Request, who: Who) -> HubAccountOut:
    deps = request.app.state.own
    async with deps.sessions() as session:
        out = await hub_account.connect(deps, session, who, body.token)
        await session.commit()
    return out


@router.delete("/team/hugging-face")
async def disconnect_account(request: Request, who: Who) -> HubAccountOut:
    deps = request.app.state.own
    async with deps.sessions() as session:
        out = await hub_account.disconnect(deps, session, who)
        await session.commit()
    return out
