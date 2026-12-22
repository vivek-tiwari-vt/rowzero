"""Screens written by AI: the check, writing one against a scripted Token Factory, and keeping them."""

import asyncio
import json
import re
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx
import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select
from test_access import sign_up

from app.config import REPO_ROOT, Settings
from app.models.entities import Activity, Span
from app.schemas.insights import QUERY_TOOLS
from app.schemas.seed import SeedTemplate
from app.services.gpu_client import GpuClient
from app.services.nebius_llm import outside_thought, reply_text
from app.services.screens import MAX_KEPT, NOUNS, TOOLS, check_program, has_figure
from app.services.tracing import recorder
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
        'x = Query("orders", {limit: ' + "9" * 4400 + "})",
        'x = Query("totals", {min_at_stake_usd: ' + "9" * 400 + ".5})",
        'x = Query("breakdown", {group_by: "column"})',
        'x = Query("breakdown", {group_by: "column", column: null})',
        'x = Query("breakdown", {column: "amount"})',
    ],
)
def test_what_the_specification_refuses_is_refused(line: str) -> None:
    assert check_program(program(line))


def test_a_long_chain_of_names_is_followed_without_recursion() -> None:
    chain = [f"a{n} = @First(a{n + 1})" for n in range(250)]
    end = 'a250 = Query("totals", {})'
    assert check_program(program("x = Figure(@Count(a0))", *chain, end)) is None


@pytest.mark.parametrize(
    "wanted",
    ['{group_by: "column", column: $c}', "{group_by: $g}", '{group_by: $g, column: "amount"}'],
)
def test_a_breakdown_may_choose_its_column_when_shown(wanted: str) -> None:
    assert check_program(program(f'x = Query("breakdown", {wanted})')) is None


def test_a_variable_needs_no_line_of_its_own() -> None:
    lines = ('x = Choice($p, ["fine"])', 'q = Query("breakdown", {problem: $p})')
    assert check_program(program(*lines)) is None


@pytest.mark.parametrize(
    "lines",
    [
        ["x = Figure(@Count(q.rows))"],
        ["x = Figure(q.rows.length)"],
        ["x = Figure(@Round(@Count(q.rows.id), 1))"],
        ['x = Figure(@Count(@Sort(q.rows, "rank")))'],
        ['x = Figure(@Count(@Filter(q.rows, "rank", ">", 0)))'],
        ["x = Figure(@Count(a))", "a = q.rows"],
        ["x = Figure(a.length)", 'a = @Sort(b, "rank")', "b = q.rows"],
        ['x = @Each(q.rows, "r", Figure(@Count(q.rows)))'],
    ],
)
@pytest.mark.parametrize("tool", ["orders", "trend", "totals"])
def test_rows_whose_number_the_model_chose_are_not_counted(tool: str, lines: list[str]) -> None:
    query = f'q = Query("{tool}", {{}})'
    for order in ([*lines, query], [query, *lines]):
        # The query may come before the names that count it, or after; either way it is refused.
        refused = check_program("\n".join([*order, "root = Screen([x])"]))
        assert (refused is None) == (tool == "totals"), refused


def test_a_screen_that_would_never_end_being_drawn_is_refused() -> None:
    circle = ['a = Section("One", [b])', 'b = Section("Two", [a])']
    assert "a, b" in check_program("\n".join(["root = Screen([a])", *circle]))
    assert "root" in check_program('root = Screen([a])\na = Section("One", [root])')
    doubling = [f'a{n} = Section("Again", [a{n + 1}, a{n + 1}])' for n in range(20)]
    laughs = "\n".join(["root = Screen([a0])", *doubling, 'a20 = Note("ha")'])
    assert "too often" in check_program(laughs)
    # An item of @Each may be called like the statement that holds it.
    own = 'row = Section("Each", @Each(q.rows, "row", Note(row.name)))'
    assert check_program("\n".join(["root = Screen([row])", 'q = Query("orders", {})', own])) is None


def chain(forward: bool) -> str:
    """A program near the size limit whose every name is used as figures and leads through all the others."""
    lines = ["root=Screen([])", 'q=Query("totals",{})']
    count = 0
    while sum(len(line) + 1 for line in lines) < 7900:
        here, there = f"a{count}", f"a{count + 1}"
        if forward:
            lines.append(f"{here}={there}.x")
        else:
            lines.append(f"{there}={here}.x")
        count += 1
    # Forward, the last name is defined last; backward, the first one, so that every need stays open.
    lines.append(f"a{count}=q.x" if forward else "a0=q.x")
    return "\n".join(lines)


@pytest.mark.parametrize("forward", [True, False])
def test_a_long_program_is_checked_quickly(forward: bool) -> None:
    program_text = chain(forward)
    assert len(program_text.split("\n")) > 600
    started = time.perf_counter()
    assert check_program(program_text) is None
    # About 0.2 s; following every chain again for every line took over ten.
    assert time.perf_counter() - started < 3


@given(st.lists(st.sampled_from(["<think>", "</think>", "<", "<thi", "/", "a", "\n", ">"])), st.data())
def test_thought_is_left_out_however_the_reply_is_cut(parts: list[str], data: st.DataObject) -> None:
    text, said, held, thinking = "".join(parts), "", "", False
    at = 0
    while at < len(text):
        step = data.draw(st.integers(1, 9))
        shown, held, thinking = outside_thought(held + text[at : at + step], thinking)
        said, at = said + shown, at + step
    assert (said + ("" if thinking else held)).strip() == reply_text(text)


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
        body += event({"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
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


async def ai_calls(api: Api) -> list[Span]:
    await recorder.flush()
    async with api.app.state.sessions() as session:
        return list(await session.scalars(select(Span).where(Span.name == "ai_call")))


async def run_errors(api: Api) -> list[str | None]:
    await recorder.flush()
    async with api.app.state.sessions() as session:
        return list(await session.scalars(select(Span.error).where(Span.name == "write_screen")))


async def test_the_model_is_told_names_and_never_a_row(
    writing: Api, writer: Writer, templates: list[SeedTemplate]
) -> None:
    writer.says(GOOD)
    await ask(writing, program="root = Screen([])")
    system, user = writer.requests[0]["messages"]
    told = json.loads(system["content"].split("This business, as data:\n")[1])
    assert told["one_order_is_called"] == "order" and told["many_orders_are_called"] == "orders"
    source = next(template for template in templates if template.slug == "fintech_checkout")
    columns = set(told["columns_for_group_by_column"])
    assert columns and columns <= set(source.stream[0])
    assert set(told["problem_names"]) == set(source.classes) - set(source.safe_classes) | {"fine"}
    assert "screen_to_change" in system["content"]
    assert json.loads(user["content"]) == {
        "question": "What costs most?",
        "screen_to_change": "root = Screen([])",
    }
    free_texts = {str(row[source.free_text_column]) for row in source.anchors}
    assert not [text for text in free_texts if text in system["content"]]
    assert writer.requests[0]["stream"] is True
    (call,) = await ai_calls(writing)
    assert call.attributes == {
        "model": "nvidia/Nemotron-3_5-Lightning",
        "role": "fast",
        "finish_reason": "stop",
        "prompt_tokens": 100,
        "completion_tokens": 20,
        "cost_usd": pytest.approx(100 * 0.06 / 1e6 + 20 * 0.24 / 1e6),
    }
    assert await run_errors(writing) == [None]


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


@pytest.mark.parametrize(
    "reply",
    [
        'root = Screen([a])\na = Note("Refunds cost you 47,000 dollars")',
        "root = Screen([a47000])\na47000 = Note(q)\na47000 = Note(q)",
        "root = Cost47000()",
        'root = Screen([])\nq = Query("totals", {"47,000 lost": true})',
        "root = Screen([a47000])",
        "４",
        "",
        "I cannot do that.",
        "x" * 9000,
    ],
)
async def test_two_refused_tries_end_in_an_error_without_a_figure(
    writing: Api, writer: Writer, reply: str
) -> None:
    writer.says(reply, reply)
    said = await ask(writing)
    assert said[-1][0] == "screen_error" and len(writer.requests) == 2
    assert not has_figure(said[-1][1]["message"])
    assert "screen_done" not in [name for name, _ in said]
    assert not await lines_of(writing, "screen_written")
    assert await run_errors(writing) == ["NotWritten: refused twice"]


async def test_a_root_that_is_no_screen_can_be_corrected(writing: Api, writer: Writer) -> None:
    writer.says('root = Section("A", [a])\na = Note("x")', 'root = Screen([a])\na = Note("x")')
    said = await ask(writing)
    assert [name for name, _ in said] == ["screen_delta", "screen_delta", "screen_done"]
    assert said[-1][1]["program"] == 'root = Screen([a])\na = Note("x")'


async def test_a_refused_reply_is_still_counted(writing: Api, writer: Writer) -> None:
    writer.says('root = Screen([a])\na = Note("47")\nb = Note("more")\n', 'a = Note("fixed")')
    said = await ask(writing)
    assert said[-1][1]["usage"] == {"calls": 2, "prompt_tokens": 200, "completion_tokens": 40}
    assert [call.attributes["finish_reason"] for call in await ai_calls(writing)] == ["stop", "stop"]


async def test_thought_before_the_program_is_not_read(writing: Api, writer: Writer) -> None:
    writer.says(f"<think>\nThe user wants costs.\n</think>\n{GOOD}", step=3)
    said = await ask(writing)
    assert said[-1][0] == "screen_done" and said[-1][1]["program"] == GOOD


@pytest.mark.parametrize("tail", [b"", b'data: {"id": "c", \n\n'])
async def test_a_reply_that_fails_midway_keeps_what_passed(writing: Api, writer: Writer, tail: bytes) -> None:
    body = sse('root = Screen([a])\na = Note("ha', done=False) + tail
    writer.streams.append(Cut(body, 9, fails=not tail))
    said = await ask(writing)
    assert [name for name, _ in said] == ["screen_delta", "screen_error"]
    assert "Token Factory" in said[-1][1]["message"] and "dropped" not in said[-1][1]["message"]
    assert len(writer.requests) == 1
    assert await run_errors(writing) == ["NotWritten: Token Factory stopped answering"]


async def test_an_unexpected_error_is_said_before_the_stream_breaks(writing: Api) -> None:
    # No reply is scripted, so the model call fails in a way nothing expects.
    transport = httpx.ASGITransport(app=writing.app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as client:
        sent = (await client.post(f"{DEMO}/screens/write", json={"question": "What costs most?"})).content
    assert b"screen_error" in sent and b"list index" not in sent
    assert await run_errors(writing) == ["IndexError: list index out of range"]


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


async def test_no_more_than_thirty_are_kept_by_one_owner_in_one_business(api: Api) -> None:
    async with browser(api) as mine, browser(api) as other:
        assert (await mine.post(f"{DEMO}/screens", json=SCREEN)).status_code == 201
        # Many at once: ten were too few for a count without a lock to let one through.
        together = await asyncio.gather(*(mine.post(f"{DEMO}/screens", json=SCREEN) for _ in range(45)))
        left = MAX_KEPT - 1
        assert sorted(reply.status_code for reply in together) == [201] * left + [409] * (45 - left)
        reply = await mine.post(f"{DEMO}/screens", json=SCREEN)
        assert reply.status_code == 409 and "Delete one" in reply.json()["detail"]
        assert len((await mine.get(f"{DEMO}/screens")).json()) == MAX_KEPT
        assert (await other.post(f"{DEMO}/screens", json=SCREEN)).status_code == 201
        elsewhere = f"{V1}/workspaces/saas_churn_guard/screens"
        assert (await mine.post(elsewhere, json=SCREEN)).status_code == 201


async def test_a_team_sees_and_deletes_only_its_own_screens(api: Api) -> None:
    async with browser(api) as first, browser(api) as second:
        await sign_up(first, "first@shop.test")
        await sign_up(second, "second@shop.test")
        mine = (await first.post(f"{DEMO}/screens", json=SCREEN)).json()["id"]
        theirs = (await second.post(f"{DEMO}/screens", json=SCREEN)).json()["id"]
        assert [s["id"] for s in (await first.get(f"{DEMO}/screens")).json()] == [mine]
        assert [s["id"] for s in (await second.get(f"{DEMO}/screens")).json()] == [theirs]
        assert (await second.delete(f"{V1}/screens/{mine}")).status_code == 404
        assert (await first.delete(f"{V1}/screens/{mine}")).status_code == 204


def test_the_prepared_screens_and_the_chart_builder_pass_the_check() -> None:
    """The file is written by apps/web/scripts/make-screen-files.mjs from the web's own programs."""
    programs = json.loads((REPO_ROOT / "apps/api/app/prompts/screen_samples.json").read_text())
    assert programs
    assert {name: reason for name, program in programs.items() if (reason := check_program(program))} == {}
