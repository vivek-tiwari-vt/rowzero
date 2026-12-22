"""A live stream fed by one task."""

import asyncio
from collections.abc import Awaitable, Callable

from sse_starlette import EventSourceResponse

# A proxy that compresses would hold small events back until the stream ends.
LIVE = {"Cache-Control": "no-cache, no-transform"}


def live(work: Callable[[asyncio.Queue], Awaitable[None]]) -> EventSourceResponse:
    """Sends what `work` puts on the queue until it returns.

    The work has its own task: its run must open and close in one context, also when the browser leaves
    and this generator is closed from another. Leaving cancels the work.
    """

    async def events():
        said: asyncio.Queue = asyncio.Queue()
        task = asyncio.create_task(work(said))
        task.add_done_callback(lambda _: said.put_nowait(None))
        try:
            while event := await said.get():
                yield event
            await task
        finally:
            task.cancel()

    return EventSourceResponse(events(), headers=LIVE)
