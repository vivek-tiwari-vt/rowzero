"""One real, smallest call to each outside part that is set up. Never prints a key, an account or an address.

make check-apps                              (writes one entry to the sheet, the list, the calendar and chat)
make check-apps CHECK_ARGS='--read-only'     (leaves out everything that writes)
"""

import argparse
import asyncio
import sys
import uuid
from collections.abc import Awaitable
from datetime import UTC, datetime
from time import perf_counter

import httpx

from app.config import Settings, get_settings
from app.models.entities import Delivery
from app.services.connectors import SENDERS, TOOLS, outside
from app.services.gpu_client import gpu_client_from_urls
from app.services.health import engine_state
from app.services.seeder import load_templates
from app.services.trace_export import EXPORT, exporter, request_of
from app.services.web_research import TOPICS, found, web


class Checks:
    def __init__(self) -> None:
        self.failed = False

    async def run(self, part: str, call: str, answer: Awaitable[str]) -> None:
        started = perf_counter()
        [came_back] = await asyncio.gather(answer, return_exceptions=True)
        if isinstance(came_back, BaseException):
            self.failed = True
            # Another library's message may hold an address, so only ours are printed.
            why = f": {came_back}" if isinstance(came_back, RuntimeError) else ""
            came_back = f"FAILED: {type(came_back).__name__}{why}"
        print(f"{part}: {call} -> {came_back} ({perf_counter() - started:.1f} s)")


def skipped(part: str) -> None:
    print(f"{part}: not set, skipped")


async def composio(checks: Checks, settings: Settings, read_only: bool) -> None:
    if not settings.composio_api_key.get_secret_value():
        skipped("composio")
        return
    templates = load_templates(settings.datasets_dir)
    outside.start(settings, templates)
    try:
        await outside.checked.wait()

        async def accounts() -> str:
            if outside.problem:
                raise RuntimeError(outside.problem)
            said, broken = [], False
            for app, tool in TOOLS.items():
                count = len(outside.accounts.get(app, ()))
                if count == 1:
                    said.append(f"{tool.toolkit}: connected")
                    continue
                advice = "keep one" if count else "connect it again with the user ID demo"
                said.append(f"{tool.toolkit}: {count} accounts, {advice}")
                broken = broken or bool(outside.target(app))
            if broken:
                raise RuntimeError(", ".join(said))
            return ", ".join(said)

        await checks.run("composio", "read the accounts of demo", accounts())
        if read_only:
            print("composio: nothing is written with --read-only")
            return
        print("composio: the to-do list, the calendar and the chat get one new entry each time this runs.")
        for app in TOOLS:
            await write(checks, app, templates)
    finally:
        await outside.stop()


async def write(checks: Checks, app: str, templates: list) -> None:
    target = outside.target(app)
    if not target:
        skipped(app)
        return
    delivery = Delivery(
        app=app, title="Connection check", body="Connection check", created_at=datetime.now(UTC)
    )
    if app == "order_sheet":
        # The headings, then the business and the id of every demo order, each on its own line.
        headings = ["business", "order", "problem", "fix", "cost_usd", "at_stake_usd", "worth_usd"]
        rows = [[t.slug, str(row[t.id_column])] for t in templates for row in t.stream]
        calls = [("A1:G1", [headings]), (f"A2:B{len(rows) + 1}", rows)]
        arguments = [
            SENDERS[app].arguments(delivery, target, 1) | {"range": area, "values": values}
            for area, values in calls
        ]
    else:
        arguments = [SENDERS[app].arguments(delivery, target, 1)]

    async def call(body: dict) -> str:
        data = await outside.execute(app, outside.account(app), body)
        return f"accepted, fields in data: {sorted(data)}"

    for body in arguments:
        await checks.run(app, TOOLS[app].slug, call(body))


async def tavily(checks: Checks, settings: Settings) -> None:
    key = settings.tavily_api_key.get_secret_value()
    if not key:
        skipped("tavily")
        return
    (industry, problem), topic = next(iter(TOPICS.items()))
    web.client = httpx.AsyncClient(headers={"Authorization": f"Bearer {key}"}, timeout=10)

    async def search() -> str:
        answer = await web._ask(topic)
        if answer is None:
            raise RuntimeError("the search did not work")
        results, credits = answer["results"], (answer.get("usage") or {}).get("credits")
        kept = [find.site for result in results if (find := found(problem, industry, result))]
        sites = sorted(set(kept))
        return f"{len(results)} results, {len(kept)} kept from {sites}, credits used: {credits}"

    await checks.run("tavily", repr(topic.query), search())
    await web.stop()


async def tracing(checks: Checks, settings: Settings, read_only: bool) -> None:
    exporter.start(settings)
    if not exporter.channel:
        skipped("nebius tracing")
        return
    trace_id = uuid.uuid4().hex
    row = {
        "id": uuid.uuid4(),
        "trace_id": trace_id,
        "parent_id": None,
        "name": "connection_check",
        "started_at": datetime.now(UTC),
        "duration_ms": 1.0,
        "error": None,
        "attributes": {},
    }

    async def send() -> str:
        answer = await exporter.export(request_of([row]), metadata=exporter.metadata, timeout=10)
        return f"trace {trace_id}, {answer.partial_success.rejected_spans} rejected"

    if read_only:
        print("nebius tracing: nothing is written with --read-only")
    else:
        await checks.run("nebius tracing", EXPORT, send())
    await exporter.stop()


async def nvidia(checks: Checks, settings: Settings) -> None:
    gpu = gpu_client_from_urls(
        settings.gpu_worker_url,
        settings.gpu_worker_fallback_url,
        settings.gpu_timeout_s,
        settings.worker_token.get_secret_value(),
    )

    async def ask() -> str:
        answer = await gpu.probe(settings.gpu_timeout_s)
        if answer is None:
            raise RuntimeError("no worker answered")
        state, detail = engine_state(gpu.engine)
        return f"{gpu.engine} ({'NVIDIA' if state == 'ready' else 'not NVIDIA'}: {detail})"

    await checks.run("nvidia model", "the worker's /health", ask())
    await gpu.aclose()


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--read-only", action="store_true", help="leave out everything that writes")
    args = parser.parse_args()
    settings, checks = get_settings(), Checks()
    await composio(checks, settings, args.read_only)
    await tavily(checks, settings)
    await tracing(checks, settings, args.read_only)
    await nvidia(checks, settings)
    return int(checks.failed)


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
