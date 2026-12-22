"""Screens written by AI: writing one as a live stream, and keeping the ones a visitor saves."""

import asyncio
from uuid import UUID

from fastapi import APIRouter, Request
from sqlalchemy.exc import IntegrityError
from sse_starlette import EventSourceResponse

from app.routes.deps import DataAdder, Keeper, Who, take
from app.routes.live import live
from app.schemas.screens import ScreenCreate, ScreenError, ScreenOut, ScreenRequest
from app.services import screens
from app.services.activity import record
from app.services.tracing import recorder
from app.services.workspaces import get_workspace

router = APIRouter()


@router.post("/workspaces/{slug}/screens/write")
async def write(slug: str, body: ScreenRequest, request: Request, who: Who) -> EventSourceResponse:
    """Server-sent events: the names and payloads are SCREEN_EVENTS in schemas/screens.py."""
    state = request.app.state
    async with state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        business = await screens.facts(session, workspace)
    state.llm.model("fast")  # without a key this is a 503 with the reason, before the stream starts
    take(request, state.screen_limiter)

    async def writing(said: asyncio.Queue) -> None:
        def failed(message: str) -> None:
            said.put_nowait({"event": "screen_error", "data": ScreenError(message=message).model_dump_json()})

        try:
            with recorder.run("write_screen", part="ai", workspace_id=workspace.id) as run:
                async for event, payload in screens.written(state.llm, business, body):
                    if event == "screen_done":
                        async with state.sessions() as session:
                            record(
                                session,
                                "screen_written",
                                who,
                                workspace,
                                trace_id=run.trace_id,
                                model=payload.model,
                                changed=body.program is not None,
                            )
                            await session.commit()
                    said.put_nowait({"event": event, "data": payload.model_dump_json()})
        # Caught outside the run, so that the run records them.
        except screens.NotWritten as error:
            failed(str(error))
        except IntegrityError:
            failed("This business was removed while the screen was being written.")
        except Exception:
            failed("Something went wrong while the screen was being written.")
            raise

    return live(writing)


@router.get("/workspaces/{slug}/screens")
async def listed(slug: str, request: Request, who: Who) -> list[ScreenOut]:
    """The screens this team or browser saved in the business, newest first."""
    async with request.app.state.sessions() as session:
        return await screens.kept_screens(session, who, await get_workspace(session, slug, who))


@router.post("/workspaces/{slug}/screens", status_code=201)
async def save(slug: str, body: ScreenCreate, request: Request, who: Keeper) -> ScreenOut:
    async with request.app.state.sessions() as session:
        return await screens.keep(session, who, await get_workspace(session, slug, who), body)


@router.delete("/screens/{screen_id}", status_code=204)
async def delete(screen_id: UUID, request: Request, who: DataAdder) -> None:
    async with request.app.state.sessions() as session:
        await screens.delete_screen(session, who, screen_id)
