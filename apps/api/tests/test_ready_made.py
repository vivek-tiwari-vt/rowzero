"""The ready-made projects arrive beside start-up, however Hugging Face behaves on a cold morning."""

import asyncio
from collections import Counter
from datetime import UTC, datetime, timedelta

import httpx
from test_own_live import DEMO, V1, banking

from app.config import Settings
from app.services.gpu_client import GpuClient
from conftest import Api, running

SORT = "sort-customer-messages"


def stand_in(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def attempts_end(api: Api) -> None:
    await asyncio.gather(*api.app.state.own.tasks)


async def later(api: Api, minutes: float) -> None:
    await api.app.state.heartbeat.beat(datetime.now(UTC) + timedelta(minutes=minutes))
    await attempts_end(api)


async def listed(api: Api) -> list[str]:
    found = (await api.client.get(f"{V1}/workspaces/{DEMO}/own-ai")).json()
    return [own["slug"] for own in found]


async def test_a_dataset_that_is_loading_is_asked_again_until_it_answers(
    settings: Settings, gpu: GpuClient, caplog
) -> None:
    refusals = [503, 503]
    asked = []

    def loading(request: httpx.Request) -> httpx.Response:
        asked.append(request.url)
        return httpx.Response(refusals.pop()) if refusals else banking(request)

    async with running(settings, gpu, hub_http=stand_in(loading)) as api:
        await attempts_end(api)
        assert await listed(api) == []
        # The writing project is asked for in the same attempt, so both refusals are spent in the first one.
        seen = len(asked)
        await later(api, 0.5)
        assert len(asked) == seen, "not before a minute has passed"
        with caplog.at_level("INFO"):
            await later(api, 1.5)
        assert await listed(api) == [SORT]
        assert f"{SORT} is here, with 150 rows" in caplog.text


async def test_each_wait_is_longer_and_counted_from_the_failure(settings: Settings, gpu: GpuClient) -> None:
    refusals = [503, 503]

    async def slow(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("dataset") != "PolyAI/banking77" or not refusals:
            return banking(request)
        await asyncio.sleep(0.1)
        return httpx.Response(refusals.pop())

    async with running(settings, gpu, hub_http=stand_in(slow)) as api:
        ready = api.app.state.heartbeat.jobs[-1].__self__
        await attempts_end(api)
        first = ready.due
        # The second attempt, one minute on; the third waits three minutes from its failure.
        second = datetime.now(UTC) + timedelta(minutes=1.5)
        await ready.beat(second)
        await attempts_end(api)
        assert first - datetime.now(UTC) > timedelta(seconds=59)
        assert ready.due >= second + timedelta(minutes=3, seconds=0.1)
        await ready.beat(second + timedelta(minutes=2))
        await attempts_end(api)
        assert await listed(api) == []
        await ready.beat(second + timedelta(minutes=4))
        await attempts_end(api)
        assert await listed(api) == [SORT]


async def test_a_retry_asks_only_for_what_is_missing(settings: Settings, gpu: GpuClient) -> None:
    answered = Counter()
    refused = []

    def busy(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("dataset") == "PolyAI/banking77" and len(answered) == 3 and not refused:
            refused.append(request.url)
            return httpx.Response(429)
        response = banking(request)
        if response.status_code == 200:
            answered[str(request.url)] += 1
        return response

    async with running(settings, gpu, hub_http=stand_in(busy)) as api:
        await attempts_end(api)
        assert refused and await listed(api) == []
        await later(api, 2)
        assert await listed(api) == [SORT]
        assert max(answered.values()) == 1


async def test_start_up_and_shutdown_do_not_wait_for_hugging_face(settings: Settings, gpu: GpuClient) -> None:
    async def hangs(request: httpx.Request) -> httpx.Response:
        await asyncio.Event().wait()

    async with asyncio.timeout(30):
        async with running(settings, gpu, hub_http=stand_in(hangs)) as api:
            [task] = api.app.state.own.tasks
            assert not task.done() and await listed(api) == []
    assert task.cancelled()
