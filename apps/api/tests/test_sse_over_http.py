import asyncio
import json
import socket

import httpx
import uvicorn

from tests.conftest import Api

SLUG = "fintech_checkout"


async def test_a_browser_style_client_receives_decisions_as_server_sent_events(api: Api) -> None:
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen()
    port = listener.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(api.app, lifespan="off", log_level="warning"))
    serving = asyncio.create_task(server.serve(sockets=[listener]))
    base = f"http://127.0.0.1:{port}/api/v1/workspaces/{SLUG}"
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            async with client.stream("GET", f"{base}/stream") as response:
                assert response.status_code == 200
                assert response.headers["content-type"].startswith("text/event-stream")
                assert "no-transform" in response.headers["cache-control"]
                lines = response.aiter_lines()

                async def next_event() -> tuple[str, dict]:
                    name = ""
                    async for line in lines:
                        if line.startswith("event:"):
                            name = line.split(":", 1)[1].strip()
                        elif line.startswith("data:") and name:
                            return name, json.loads(line.split(":", 1)[1])
                    raise AssertionError("the stream closed")

                assert await next_event() == (
                    "stream_status",
                    {"running": False, "position": 0, "total": 200, "speed_ms": 900},
                )
                burst = await client.post(f"{base}/stream/control", json={"action": "inject_anomaly_burst"})
                assert burst.status_code == 200
                seen = []
                while len(seen) < 16:
                    event = await next_event()
                    if event[0] != "activity_added":  # the record lines of the same changes
                        seen.append(event)
                names = [name for name, _ in seen]
                assert (
                    names.count("decision_created"),
                    names.count("finops_telemetry"),
                    names.count("workspace_kpis"),
                ) == (5, 5, 5)
                assert seen[-1] == ("stream_status", burst.json())
                assert len(api.app.state.streams.stream(SLUG).subscribers) == 1
            missing = await client.get(f"http://127.0.0.1:{port}/api/v1/workspaces/nope/stream")
            assert missing.status_code == 404
        for _ in range(200):
            if not api.app.state.streams.stream(SLUG).subscribers:
                break
            await asyncio.sleep(0.01)
        assert not api.app.state.streams.stream(SLUG).subscribers, "a closed connection is unsubscribed"
    finally:
        server.should_exit = True
        await serving
