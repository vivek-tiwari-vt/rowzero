"""Screens written by AI: the check, writing one against a scripted Token Factory, and keeping them."""

import asyncio
import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx
import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select

from app.config import REPO_ROOT, Settings
from app.models.entities import Activity
from app.schemas.insights import QUERY_TOOLS
from app.schemas.seed import SeedTemplate
from app.services.gpu_client import GpuClient
from app.services.screens import MAX_KEPT, NOUNS, TOOLS, check_program
from conftest import Api, ScriptedTokenFactory, running

V1 = "/api/v1"
DEMO = f"{V1}/workspaces/fintech_checkout"
GOOD = """root = Screen([top, list, pick])
$problem = "fine"
top = Section("Où l'argent part — 東京", [bars, total, each])
bars = Bars("At stake", data.rows)
total = Figure("Orders", @Round(@Sum(data.rows.orders), 1))
each = @Each(@Filter(data.rows, "orders", ">", 2), "item", Note(item.group))
list = OrderList("Newest", newest.rows)
pick = Choice($problem, ["fine", "fraud"])
data = Query("breakdown", {measure: "at_stake_usd", group_by: "problem"}, {rows: []})
newest = Query("orders", {limit: 5, problem: $problem, min_at_stake_usd: 10.5}, {rows: []})"""
QUERY = 'q = Query("totals", {}, {rows: []})'


def program(*lines: str) -> str:
    return "\n".join(["root = Screen([x])", *lines])


def test_a_program_of_allowed_parts_passes() -> None:
    assert check_program(GOOD) is None


@pytest.mark.parametrize(
    "line",
    [
        'x = Note("47")',
        'x = Note("\\u0034\\u0037")',
        'x = Note("\\ud835\\udfd0")',
        'x = Note("４７ ٤ ½ Ⅻ ² 四 🔟")',
        "x = Note('forty')",
        'x = Note("open',
        'x = Note("a\\q")',
        "x = Figure(47)",
        "x = Figure(-47)",
        "x = Figure([47])",
        "x = Figure({value: 47})",
        'x = Bars([{group: "a", value: true}])',
        "x = Dots([true, true, true])",
        "$n = 47\nx = Figure($n)",
        '$n = "47"\nx = Figure($n)',
        "x = Figure(@Round(47, 1))",
        'x = Figure(@Count(["a", "b"]))',
        'x = Figure(["a", "b"].length)',
        'x = Figure("abc".length)',
        'x = Figure(@Count(@Each(q.rows, "r", Note(r.group))))\n' + QUERY,
        'x = @Each(q.rows, "r", Figure(7))\n' + QUERY,
        "x = Figure(@Count(a))\na = [b]\nb = b",
        "x = Figure(@Count(a))\na = a",
        "x = Figure(@Count(a))\na = @First(b)\nb = @First(a)",
        "x = Figure(@Count(a))",
        'a = ["p", "q"]\nx = Figure(@Count(a))',
        'x = Figure(@Count(a))\na = ["p", "q"]',
        "x = Figure(@Count($v))",
        "x = Figure(true + true)",
        "x = Figure(q.rows[0])",
        "x = Figure(true ? q : q)",
        'x = Figure(q\n? "a" : "b")',
        'x = Mutation("orders", {})',
        "m = Mutation\nx = Button(m)",
        'x = Button("Go", Action([@OpenUrl("https://evil.example")]))',
        'x = Note(@ToAssistant("hello"))',
        'x = Note(@Run(q))\nq = Query("totals", {})',
        'x = Note(@Query("totals", {}))',
        'x = Table(Query("totals", {}))',
        'x = Query("delete_all", {})',
        'x = Query(tool, {})\ntool = "totals"',
        'x = Query("tot" + "als", {})',
        'x = Query("totals", {}, {rows: [47]})',
        'x = Query("totals", {}, {rows: "forty"})',
        'x = Query("totals", {}, {rows: []}, 1)',
        'x = Query("totals", {sql: "drop"})',
        'x = Query("orders", {limit: 5000})',
        'x = Note("a") # 47',
        'x = Note("a") // 47',
        'x = Note("```")',
        "x = Iframe()",
        '$v = "abc"\nx = @Each(q.rows, "$v", Figure($v.length))\n' + QUERY,
        '$v = "abc"\nx = @Each(q.rows, $v, Figure($v.length))\n' + QUERY,
        "x = Count(q)",
        'x = Note("a") y = Note("b")',
        'x = Note("a")\nx = Figure(q)',
        "x = " + "[" * 500 + "]" * 500,
        "x = q" + ".a" * 500 + "\n" + QUERY,
        'x = Note("' + "a" * 8000 + '")',
        'x = Note("a") 47',
    ],
)
def test_what_the_specification_refuses_is_refused(line: str) -> None:
    assert check_program(program(line))


def test_a_long_chain_of_names_is_followed_without_recursion() -> None:
    chain = [f"a{n} = @First(a{n + 1})" for n in range(250)]
    end = 'a250 = Query("totals", {})'
    assert check_program(program("x = Figure(@Count(a0))", *chain, end)) is None


words = st.text(st.characters(codec="utf-8", categories=["L", "P", "Zs"]), max_size=20).filter(
    lambda text: "`" not in text and not any(c.isnumeric() for c in text)
)
pieces = st.sampled_from(["Note", "Section", "Row", "Figure"])
figures = st.sampled_from(["q.rows", "@Count(q.rows)", "@Round(@Avg(q.rows.orders), 2)", "q.rows.group"])
digits = st.characters(categories=["Nd", "No", "Nl"])


@st.composite
def written_lines(draw: st.DrawFn) -> list[tuple[str, str]]:
    return [(draw(pieces), draw(words)) for _ in range(draw(st.integers(1, 5)))]


def built(lines: list[tuple[str, str]], figure: str) -> str:
    names = [f"a{'z' * n}" for n in range(len(lines))]
    body = [
        f"{name} = {piece}({json.dumps(text, ensure_ascii=False)}, {figure})"
        for name, (piece, text) in zip(names, lines, strict=True)
    ]
    return "\n".join([f"root = Screen([{', '.join(names)}])", *body, QUERY])


@given(written_lines(), figures)
def test_allowed_parts_always_pass(lines: list[tuple[str, str]], figure: str) -> None:
    assert check_program(built(lines, figure)) is None


@given(written_lines(), figures, digits, st.data())
def test_one_digit_in_any_text_or_argument_never_passes(
    lines: list[tuple[str, str]], figure: str, digit: str, data: st.DataObject
) -> None:
    which = data.draw(st.integers(0, len(lines) - 1))
    piece, text = lines[which]
    at = data.draw(st.integers(0, len(text)))
    spoiled = [*lines[:which], (piece, text[:at] + digit + text[at:]), *lines[which + 1 :]]
    assert check_program(built(spoiled, figure))
    argument = data.draw(st.sampled_from(["7", "-7", "[7]", "{v: 7}", "@Round(7, 1)", digit]))
    assert check_program(built(lines, argument))
    spoilt = json.dumps(text[:at] + digit + text[at:], ensure_ascii=False)
    for elsewhere in (
        f"$v = {spoilt}",
        f'v = Choice($v, ["a", {spoilt}])',
        f'v = @Each(q.rows, "r", Note({spoilt}))',
    ):
        assert check_program(f"{built(lines, figure)}\n{elsewhere}")


def test_the_tools_are_those_of_the_api() -> None:
    assert TOOLS == set(QUERY_TOOLS)


def test_the_words_for_orders_are_those_of_the_web() -> None:
    noun = re.compile(r'noun: \{ one: "(\w+)", many: "(\w+)"')
    for slug, words_of in NOUNS.items():
        labels = (REPO_ROOT / f"apps/web/src/lib/labels/{slug}.ts").read_text()
        assert noun.search(labels).groups() == words_of


@dataclass
class Cut(httpx.AsyncByteStream):
    """A reply's bytes, handed out `step` at a time, so they are cut inside texts and letters."""

    body: bytes
    step: int
    fails: bool = False
    closed: asyncio.Event = field(default_factory=asyncio.Event)
    hangs: bool = False

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for at in range(0, len(self.body), self.step):
            yield self.body[at : at + self.step]
        if self.fails:
            raise httpx.ReadError("the connection dropped")
        if self.hangs:
            await asyncio.Event().wait()

    async def aclose(self) -> None:
        self.closed.set()


def sse(text: str, size: int = 7, done: bool = True) -> bytes:
    """The reply as Token Factory streams it: the text in pieces, then the usage."""

    def event(data: dict[str, Any]) -> bytes:
        chunk = {"id": "c", "object": "chat.completion.chunk", "created": 0, "model": "m"} | data
        return f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode()

    body = b"".join(
        event({"choices": [{"index": 0, "delta": {"content": text[at : at + size]}}]})
        for at in range(0, len(text), size)
    )
    if done:
        usage = {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120}
        body += event({"choices": [], "usage": usage}) + b"data: [DONE]\n\n"
    return body


@dataclass
class Writer(ScriptedTokenFactory):
    streams: list[Cut] = field(default_factory=list)

    def handle(self, request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return super().handle(request)
        self.requests.append(json.loads(request.content))
        headers = {"content-type": "text/event-stream"}
        return httpx.Response(200, headers=headers, stream=self.streams[len(self.requests) - 1])

    def says(self, *replies: str, step: int = 5) -> None:
        self.streams += [Cut(sse(reply), step) for reply in replies]


@pytest.fixture
def writer() -> Writer:
    return Writer()


@pytest.fixture
async def writing(settings: Settings, gpu: GpuClient, writer: Writer) -> AsyncIterator[Api]:
    async with running(settings, gpu, writer.llm()) as started:
        yield started


def events(reply: httpx.Response) -> list[tuple[str, dict[str, Any]]]:
    assert reply.status_code == 200, reply.text
    found = re.findall(r"event: (\w+)\r?\ndata: (.*?)\r?\n\r?\n", reply.text)
    return [(name, json.loads(data)) for name, data in found]


async def ask(api: Api, **body: Any) -> list[tuple[str, dict[str, Any]]]:
    return events(
        await api.client.post(f"{DEMO}/screens/write", json={"question": "What costs most?"} | body)
    )


async def lines_of(api: Api, kind: str) -> list[Activity]:
    async with api.app.state.sessions() as session:
        return list(await session.scalars(select(Activity).where(Activity.kind == kind)))


@pytest.mark.parametrize("step", [1, 3, 17, 4096])
async def test_a_screen_arrives_in_whole_lines_however_it_is_cut(
    writing: Api, writer: Writer, step: int
) -> None:
    writer.says(f"```openui\n{GOOD}\n```", step=step)
    said = await ask(writing)
    assert [name for name, _ in said] == ["screen_delta"] * GOOD.count("\n") + ["screen_delta", "screen_done"]
    assert "".join(data["text"] for name, data in said if name == "screen_delta") == GOOD + "\n"
    done = said[-1][1]
    assert done["program"] == GOOD and done["model"] == "nvidia/Nemotron-3_5-Lightning"
    assert done["usage"] == {"calls": 1, "prompt_tokens": 100, "completion_tokens": 20}
    (line,) = await lines_of(writing, "screen_written")
    assert line.details == {"model": done["model"], "changed": False}


async def test_the_model_is_told_names_and_never_a_row(
    writing: Api, writer: Writer, templates: list[SeedTemplate]
) -> None:
    writer.says(GOOD)
    await ask(writing, program="root = Screen([])")
    system, user = writer.requests[0]["messages"]
    assert '"one_order_is_called": "order"' in system["content"]
    assert json.loads(user["content"]) == {
        "question": "What costs most?",
        "screen_to_change": "root = Screen([])",
    }
    source = next(template for template in templates if template.slug == "fintech_checkout")
    free_texts = {str(row[source.free_text_column]) for row in source.anchors}
    assert not [text for text in free_texts if text in system["content"]]
    assert writer.requests[0]["stream"] is True


async def test_a_refused_line_gets_one_more_try(writing: Api, writer: Writer) -> None:
    first = 'root = Screen([a, b])\na = Note("kept")\nb = Note("47 orders")\n'
    writer.says(first, 'root = Screen([a, b])\na = Note("kept")\nb = Note("fixed")')
    said = await ask(writing)
    assert said[-1][0] == "screen_done"
    assert said[-1][1]["program"] == 'root = Screen([a, b])\na = Note("kept")\nb = Note("fixed")'
    assert "47" not in "".join(data.get("text", "") for _, data in said)
    assert said[-1][1]["usage"]["calls"] == 2
    again = writer.requests[1]["messages"]
    assert again[-2] == {"role": "assistant", "content": 'root = Screen([a, b])\na = Note("kept")'}
    assert "a text may hold no digit" in again[-1]["content"]


@pytest.mark.parametrize("reply", ['root = Screen([a])\na = Note("47")', "", "I cannot do that.", "x" * 9000])
async def test_two_refused_tries_end_in_an_error(writing: Api, writer: Writer, reply: str) -> None:
    writer.says(reply, reply)
    said = await ask(writing)
    assert said[-1][0] == "screen_error" and len(writer.requests) == 2
    assert "screen_done" not in [name for name, _ in said]
    assert not await lines_of(writing, "screen_written")


async def test_a_reply_that_fails_midway_keeps_what_passed(writing: Api, writer: Writer) -> None:
    writer.streams.append(Cut(sse('root = Screen([a])\na = Note("ha', done=False), 9, fails=True))
    said = await ask(writing)
    assert [name for name, _ in said] == ["screen_delta", "screen_error"]
    assert "dropped" not in said[-1][1]["message"] and len(writer.requests) == 1


async def test_a_visitor_who_leaves_stops_the_model(writing: Api, writer: Writer) -> None:
    stream = Cut(sse("root = Screen([a])\n", done=False), 64, hangs=True)
    writer.streams.append(stream)
    body = json.dumps({"question": "What costs most?"}).encode()
    left = asyncio.Event()
    asked = False

    async def receive() -> dict[str, Any]:
        nonlocal asked
        if not asked:
            asked = True
            return {"type": "http.request", "body": body, "more_body": False}
        await left.wait()
        return {"type": "http.disconnect"}

    async def send(message: dict[str, Any]) -> None:
        if b"screen_delta" in message.get("body", b""):
            left.set()

    path = f"{DEMO}/screens/write"
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [(b"host", b"api"), (b"content-type", b"application/json")],
        "client": ("127.0.0.1", 1),
        "server": ("api", 80),
    }
    async with asyncio.timeout(5):
        await writing.app(scope, receive, send)
        await stream.closed.wait()


async def test_without_a_key_the_answer_is_503_before_any_stream(api: Api) -> None:
    reply = await api.client.post(f"{DEMO}/screens/write", json={"question": "What costs most?"})
    assert reply.status_code == 503 and "NEBIUS_API_KEY" in reply.json()["detail"]


async def test_one_address_writes_twenty_screens_in_a_quarter_hour(writing: Api, writer: Writer) -> None:
    writer.says(*[GOOD] * 20)
    for _ in range(20):
        await ask(writing)
    refused = await writing.client.post(f"{DEMO}/screens/write", json={"question": "What costs most?"})
    assert refused.status_code == 429


SCREEN = {"title": "Costs", "question": "What costs most?", "source": "generated", "program": GOOD}


def browser(api: Api) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=api.app), base_url="http://api")


async def test_a_saved_screen_is_seen_only_by_the_browser_that_saved_it(api: Api) -> None:
    async with browser(api) as mine, browser(api) as other:
        first = await mine.post(f"{DEMO}/screens", json=SCREEN)
        assert first.status_code == 201, first.text
        second = await mine.post(f"{DEMO}/screens", json=SCREEN | {"title": "Later"})
        assert [s["title"] for s in (await mine.get(f"{DEMO}/screens")).json()] == ["Later", "Costs"]
        assert (await other.get(f"{DEMO}/screens")).json() == []
        await other.post(f"{DEMO}/screens", json=SCREEN)
        screen = f"{V1}/screens/{first.json()['id']}"
        assert (await other.delete(screen)).status_code == 404
        assert (await mine.delete(screen)).status_code == 204
        assert (await mine.delete(screen)).status_code == 404
        assert [s["id"] for s in (await mine.get(f"{DEMO}/screens")).json()] == [second.json()["id"]]
    assert len(await lines_of(api, "screen_saved")) == 3
    (line,) = await lines_of(api, "screen_deleted")
    assert line.details == {"source": "generated"}


async def test_a_program_is_checked_before_it_is_kept(api: Api) -> None:
    reply = await api.client.post(f"{DEMO}/screens", json=SCREEN | {"program": program("x = Figure(47)")})
    assert reply.status_code == 422 and "Line 2: a number" in reply.json()["detail"]


async def test_no_more_than_thirty_are_kept(api: Api) -> None:
    for _ in range(MAX_KEPT):
        assert (await api.client.post(f"{DEMO}/screens", json=SCREEN)).status_code == 201
    reply = await api.client.post(f"{DEMO}/screens", json=SCREEN)
    assert reply.status_code == 409 and "Delete one" in reply.json()["detail"]
