"""Screens written by AI (spec section 8): the check every program passes, writing one, and keeping them.

The check is a strict subset of OpenUI Lang. The web's parser is lenient (it skips characters it does not
know, joins lines and closes what is open), so anything this module does not fully understand is refused.
"""

import json
import re
import unicodedata
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import aclosing
from dataclasses import dataclass, field
from graphlib import CycleError, TopologicalSorter
from pathlib import Path
from typing import Any

from pydantic import ValidationError
from sqlalchemy import ColumnElement, false, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import SavedScreen, Workspace
from app.schemas.api import LlmUsage
from app.schemas.insights import QUERY_TOOLS
from app.schemas.profile import Contract
from app.schemas.screens import (
    MAX_PROGRAM,
    ScreenCreate,
    ScreenDelta,
    ScreenDone,
    ScreenOut,
    ScreenRequest,
)
from app.services.access import Viewer
from app.services.activity import record, utc
from app.services.context_bundle import feature_kinds
from app.services.insights import FINE
from app.services.nebius_llm import LlmSpent, LlmUnavailable, NebiusLLM
from app.services.query_tools import check_grouping
from app.services.workspaces import Conflict, NotFound, Rejected, active_policy, get_owned

PROMPTS = Path(__file__).parents[1] / "prompts"
WORDS = json.loads((PROMPTS / "screen_words.json").read_text())
COMPONENTS = frozenset(WORDS["components"])
TOOLS = frozenset(WORDS["tools"])
# name -> (fewest, most) arguments; the first is always figures from a query.
ARITY = {"Each": (3, 3), "Filter": (4, 4), "Sort": (2, 3), "Round": (1, 2)}
FUNCTIONS = {name.removeprefix("@"): ARITY.get(name.removeprefix("@"), (1, 1)) for name in WORDS["functions"]}
MAX_DEPTH = 20
MAX_KEPT = 30
MAX_DRAWN = 2000
"""Statements drawn from root, counted each time one is used: lines that use the next twice double each time.
A program of 8,000 characters that uses each once stays far below."""
MAX_ANSWER_TOKENS = 3000
MAX_NUMBER = 15
"""Characters of a number. Python itself refuses to read one of more than 4,300 digits."""
# These queries answer as many rows as their parameters ask for, so counting them shows the model's figure.
CAPPED_TOOLS = ("orders", "trend")
# The word for one and many orders, as in apps/web/src/lib/labels (a test keeps the two equal).
NOUNS = {
    "clinical_readmission": ("patient", "patients"),
    "cnc_yield_guard": ("batch", "batches"),
    "fintech_checkout": ("order", "orders"),
    "nebius_gpu_finops": ("job", "jobs"),
    "saas_churn_guard": ("customer", "customers"),
    "supply_chain_tariff": ("shipment", "shipments"),
}
OWN_NOUN = ("row", "rows")

# What the check refuses that the language allows. Sent whatever the generated prompt says.
CHECK_RULES = """
A check reads your program line by line and refuses it otherwise:
- One statement per line. Each name is defined once and starts with a lowercase letter.
- Never write a figure: no numbers, and no digit in any text. Numbers may stand only inside the
  parameters of Query and as the later arguments of a function, such as @Round(x, 1).
- Never use @Count or .length on the rows of an orders or trend query. To count orders, use totals, or
  breakdown with measure "orders".
- root is Screen(...). When `screen_to_change` is given, write that whole screen again, with the change
  the question asks for.
- Query is a whole statement: Query("tool", {parameters}, {rows: []}).
- A function's first argument is a query's figures. No operators, no `?:`, no [index].
- Objects only as Query's parameters and defaults. No actions, no Mutation, no comments.
"""

TOKEN = re.compile(
    r"(?P<space>[ \t\r]+)"
    r'|(?P<string>"(?:[^"\\]|\\.)*")'
    r"|(?P<number>-?[0-9]+(?:\.[0-9]+)?)"
    r"|(?P<call>@[A-Za-z_][A-Za-z0-9_]*)"
    r"|(?P<name>\$?[A-Za-z_][A-Za-z0-9_]*)"
    r"|(?P<mark>[=()\[\]{},:.])"
)
NAME = re.compile(r"\$?[a-z_][A-Za-z0-9_]*")
LITERALS = ("true", "false", "null")
DATA, CAPPED = object(), object()
"""The source of a statement that holds a query's figures, CAPPED when their number was asked for. Other
sources are a statement name or None."""


class Refused(ValueError):
    pass


class NotWritten(Exception):
    """No screen was written. The message is for the visitor, `for_record` for the run."""

    def __init__(self, message: str, for_record: str) -> None:
        super().__init__(message)
        self.for_record = for_record


@dataclass
class Node:
    """kind: string, number, literal, list, object, ref, member, piece or function."""

    kind: str
    value: Any = None
    items: list["Node"] = field(default_factory=list)
    keys: list[str] = field(default_factory=list)


def has_figure(text: str) -> bool:
    """A digit of any script, a numeral such as a half or a Roman twelve, or a sign that draws one."""
    return any(c.isnumeric() or c in "🔟💯" for c in text + unicodedata.normalize("NFKC", text))


def tokens_of(line: str) -> list[tuple[str, str]]:
    found, at = [], 0
    while at < len(line):
        match = TOKEN.match(line, at)
        if match is None:
            if line[at] == '"':
                raise Refused("a text is not closed on its line.")
            raise Refused(f"the character {line[at]!r} is not allowed outside a text.")
        if match.lastgroup != "space":
            found.append((match.lastgroup, match.group()))
        at = match.end()
    return found


class Parser:
    def __init__(self, line: str) -> None:
        self.tokens = tokens_of(line)
        self.at = 0

    def peek(self) -> str:
        return self.tokens[self.at][1] if self.at < len(self.tokens) else ""

    def take(self) -> tuple[str, str]:
        if self.at >= len(self.tokens):
            raise Refused("the line ends too early; a statement is one whole line.")
        self.at += 1
        return self.tokens[self.at - 1]

    def expect(self, mark: str) -> None:
        if self.take()[1] != mark:
            raise Refused(f"{mark!r} was expected.")

    def string(self, source: str) -> str:
        try:
            return json.loads(source)
        except json.JSONDecodeError as error:
            raise Refused("a text holds an escape or character that is not allowed.") from error

    def several(self, close: str, one: Any) -> list[Any]:
        found = []
        while self.peek() != close:
            found.append(one())
            if self.peek() != close:
                self.expect(",")
        self.at += 1
        return found

    def value(self, depth: int = 0) -> Node:
        if depth > MAX_DEPTH:
            raise Refused("it is nested too deeply.")
        kind, text = self.take()
        inner = lambda: self.value(depth + 1)  # noqa: E731
        if kind == "string":
            node = Node("string", self.string(text))
        elif kind == "number":
            if len(text) > MAX_NUMBER:
                raise Refused("a number is too long.")
            node = Node("number", float(text) if "." in text else int(text))
        elif kind == "call":
            self.expect("(")
            node = Node("function", text[1:], self.several(")", inner))
        elif text == "[":
            node = Node("list", items=self.several("]", inner))
        elif text == "{":
            pairs = self.several("}", lambda: self.pair(depth + 1))
            node = Node("object", items=[value for _, value in pairs], keys=[key for key, _ in pairs])
        elif kind != "name":
            raise Refused(f"{text!r} is not expected there; operators are not allowed.")
        elif text in LITERALS:
            node = Node("literal", json.loads(text))
        elif self.peek() == "(":
            self.at += 1
            node = Node("piece", text, self.several(")", inner))
        elif NAME.fullmatch(text):
            node = Node("ref", text)
        else:
            raise Refused(f"{text!r} is not a name; names start with a lowercase letter.")
        members = 0
        while self.peek() == ".":
            self.at += 1
            members += 1
            if depth + members > MAX_DEPTH:
                raise Refused("it is nested too deeply.")
            kind, text = self.take()
            if kind != "name" or text.startswith("$"):
                raise Refused("a name must follow '.'.")
            node = Node("member", text, [node])
        return node

    def pair(self, depth: int) -> tuple[str, Node]:
        kind, text = self.take()
        if kind not in ("name", "string") or text.startswith("$"):
            raise Refused("an object's key must be a name.")
        key = self.string(text) if kind == "string" else text
        self.expect(":")
        return key, self.value(depth)


def source_of(node: Node, local: frozenset[str]) -> Any:
    """Where the node's figures come from: DATA, the name of a statement, or None for not from a query."""
    while True:
        if node.kind == "ref":
            return DATA if node.value in local else node.value
        if node.kind != "member" and not (node.kind == "function" and node.value != "Each" and node.items):
            return None
        node = node.items[0]


def names_in(node: Node, local: frozenset[str] = frozenset()) -> Iterator[str]:
    """Every use of a statement in the node, as often as it is used."""
    if node.kind == "ref" and node.value not in local:
        yield node.value
    if node.kind == "function" and node.value == "Each":
        local |= {node.items[1].value}
    for item in node.items:
        yield from names_in(item, local)


def undrawable(uses: dict[str, list[str]]) -> str | None:
    """Why root would never end being drawn, or None."""
    drawn: dict[str, int] = {}
    try:
        for name in TopologicalSorter(uses).static_order():
            drawn[name] = 1 + sum(drawn[used] for used in uses.get(name, ()))
    except CycleError as error:
        return f"These names contain each other: {', '.join(sorted(set(error.args[1])))}."
    if drawn["root"] > MAX_DRAWN:
        return "The screen repeats its pieces too often."
    return None


class Checker:
    """Reads a program one line at a time. A refused line leaves it as it was."""

    def __init__(self) -> None:
        self.sources: dict[str, Any] = {}
        self.refs: set[str] = set()
        self.needs: set[str] = set()
        self.counted: set[str] = set()
        """The names among `needs` whose rows are counted."""
        self.uses: dict[str, list[str]] = {}
        self.size = 0

    def feed(self, line: str) -> str | None:
        """Why the line is refused, or None when it is kept."""
        size = self.size + len(line) + (1 if self.size else 0)
        if size > MAX_PROGRAM:
            return f"The program is longer than {MAX_PROGRAM} characters."
        if "`" in line or "\n" in line:
            return "Backticks and line breaks are not allowed."
        if not line.strip():
            self.size = size
            return None
        refs, needs, counted = set(self.refs), set(self.needs), set(self.counted)
        try:
            parser = Parser(line)
            kind, name = parser.take()
            if kind != "name" or not NAME.fullmatch(name) or name in LITERALS:
                raise Refused("a line is `name = Expression`, with a name that starts in lowercase.")
            if name in self.sources:
                raise Refused(f"{name} is already defined.")
            parser.expect("=")
            node = parser.value()
            if parser.at != len(parser.tokens):
                raise Refused("there is more after the expression; one statement per line.")
            if name == "root" and (node.kind, node.value) != ("piece", "Screen"):
                raise Refused("root is `Screen(...)`.")
            if name.startswith("$"):
                if node.kind not in ("string", "literal"):
                    raise Refused("a $variable starts as a text, true, false or null.")
                if node.kind == "string" and has_figure(node.value):
                    raise Refused("a text may hold no digit; figures come from queries.")
                source = None
            elif node.kind == "piece" and node.value == "Query":
                self.check_query(node, refs)
                source = CAPPED if node.items[0].value in CAPPED_TOOLS else DATA
            else:
                self.check(node, frozenset(), refs, needs, counted)
                source = source_of(node, frozenset())
            sources = self.sources | {name: source}
            if reason := unfit(sources, needs, counted, whole=False):
                raise Refused(reason)
        except Refused as refused:
            return str(refused)
        self.sources, self.refs, self.size = sources, refs, size
        self.needs, self.counted = needs, counted
        self.uses[name] = list(names_in(node))
        return None

    def finish(self) -> str | None:
        """Why the lines kept so far are not a whole program, or None."""
        if "root" not in self.sources:
            return "The program needs `root = Screen(...)`."
        # The language creates a $variable that has no line of its own, as null.
        if missing := sorted(name for name in self.refs - self.sources.keys() if not name.startswith("$")):
            return f"These names are used but never defined: {', '.join(missing)}."
        return unfit(self.sources, self.needs, self.counted, whole=True) or undrawable(self.uses)

    def check_query(self, node: Node, refs: set[str]) -> None:
        if len(node.items) not in (2, 3):
            raise Refused("Query takes a tool, its parameters and {rows: []}.")
        tool, wanted, *defaults = node.items
        if tool.kind != "string" or tool.value not in TOOLS:
            raise Refused(f"Query's tool is one of: {', '.join(sorted(TOOLS))}.")
        if wanted.kind != "object":
            raise Refused("Query's parameters are an object.")
        literal = {}
        for key, value in zip(wanted.keys, wanted.items, strict=True):
            if key not in QUERY_TOOLS[tool.value].model_fields:
                raise Refused(f"{tool.value} has no parameter {key!r}.")
            if value.kind == "ref" and value.value.startswith("$"):
                refs.add(value.value)
            elif value.kind in ("string", "number", "literal"):
                literal[key] = value.value
            else:
                raise Refused("a parameter of Query is a text, a number or a $variable.")
        try:
            asked = QUERY_TOOLS[tool.value].model_validate(literal)
            # Only the tool knows its default, and a $variable is not known before the screen is shown.
            if tool.value == "breakdown" and ("group_by" in literal or "group_by" not in wanted.keys):
                named = "column" in wanted.keys and literal.get("column", "$variable") is not None
                check_grouping(asked.group_by, named)
        except ValidationError as error:
            problem = error.errors()[0]
            raise Refused(f"{tool.value} {problem['loc'][0]}: {problem['msg']}.") from error
        except Rejected as error:
            raise Refused(str(error)) from error
        # The defaults are drawn until the answer arrives, so they may hold nothing to read.
        for value in defaults:
            empty = value.kind == "object" and all(
                (item.kind == "list" and not item.items) or (item.kind == "literal" and item.value is None)
                for item in value.items
            )
            if not empty or any(has_figure(key) for key in value.keys):
                raise Refused("Query's defaults are {rows: []}.")

    def check(
        self, node: Node, local: frozenset[str], refs: set[str], needs: set[str], counted: set[str]
    ) -> None:
        """A node that a piece may be given."""

        def figures(of: Node, count: bool = False) -> None:
            source = source_of(of, local)
            if source is None:
                raise Refused("figures must come from a query.")
            if source is not DATA:
                needs.add(source)
                if count:
                    counted.add(source)

        match node.kind:
            case "number":
                raise Refused("a number may stand only inside a Query or a function.")
            case "string":
                if has_figure(node.value):
                    raise Refused("a text may hold no digit; figures come from queries.")
            case "object":
                raise Refused("objects may only be given to Query.")
            case "ref":
                if node.value not in local:
                    refs.add(node.value)
            case "member":
                figures(node.items[0], count=node.value == "length")
                self.check(node.items[0], local, refs, needs, counted)
            case "list":
                for item in node.items:
                    if item.kind == "literal":
                        raise Refused("a list holds texts, pieces and figures from queries.")
                    self.check(item, local, refs, needs, counted)
            case "piece":
                if node.value not in COMPONENTS:
                    raise Refused(f"there is no piece {node.value!r} here.")
                for item in node.items:
                    self.check(item, local, refs, needs, counted)
            case "function":
                self.check_function(node, local, refs, needs, counted, figures)

    def check_function(
        self,
        node: Node,
        local: frozenset[str],
        refs: set[str],
        needs: set[str],
        counted: set[str],
        figures: Any,
    ) -> None:
        if node.value not in FUNCTIONS:
            raise Refused(f"there is no function @{node.value} here; no actions are allowed.")
        fewest, most = FUNCTIONS[node.value]
        if not fewest <= len(node.items) <= most:
            raise Refused(f"@{node.value} takes {fewest} to {most} arguments.")
        data, *rest = node.items
        figures(data, count=node.value == "Count")
        self.check(data, local, refs, needs, counted)
        if node.value == "Each":
            name, template = rest
            if name.kind not in ("string", "ref") or not NAME.fullmatch(name.value) or "$" in name.value:
                raise Refused("@Each names its item in lowercase.")
            self.check(template, local | {name.value}, refs, needs, counted)
            return
        for item in rest:
            if item.kind not in ("number", "literal"):
                self.check(item, local, refs, needs, counted)


def origin(sources: dict[str, Any], name: str, found: dict[str, Any]) -> Any:
    """Follows a statement to its source: DATA or CAPPED; False when it is no query's figures; None while a
    statement on the way is not defined yet. `found` keeps the answers, so that each name is followed once."""
    path: dict[str, None] = {}
    while True:
        if name in found:
            answer = found[name]
        elif name in path:
            answer = False
        elif name not in sources:
            answer = None
        else:
            path[name] = None
            name = sources[name]
            if name is not DATA and name is not CAPPED and name is not None:
                continue
            answer = False if name is None else name
        found.update(dict.fromkeys(path, answer))
        return answer


def unfit(sources: dict[str, Any], needs: set[str], counted: set[str], *, whole: bool) -> str | None:
    """Why a name used as figures cannot be. Of a `whole` program, an undefined name cannot either."""
    found: dict[str, Any] = {}
    for needed in sorted(needs):
        source = origin(sources, needed, found)
        if source is False or (whole and source is None):
            return f"{needed} is used as a query's figures but is not one."
        if source is CAPPED and needed in counted:
            return f"The rows of {needed} may not be counted; count with totals or breakdown."
    return None


def check_program(program: str) -> str | None:
    """Why the program breaks spec section 8, in plain words, or None."""
    if len(program) > MAX_PROGRAM:
        return f"The program is longer than {MAX_PROGRAM} characters."
    checker = Checker()
    for number, line in enumerate(program.split("\n"), 1):
        if reason := checker.feed(line):
            return f"Line {number}: {reason}"
    return checker.finish()


async def facts(session: AsyncSession, workspace: Workspace) -> dict[str, Any]:
    """What the model is told about a business: names only, never a row or a value of one."""
    policy = await active_policy(session, workspace)
    one, many = NOUNS.get(workspace.industry_template, OWN_NOUN)
    return {
        "one_order_is_called": one,
        "many_orders_are_called": many,
        "columns_for_group_by_column": sorted(feature_kinds(workspace, policy)),
        "problem_names": [name for name in policy.class_definitions if name not in policy.safe_classes]
        + [FINE],
    }


def messages_for(business: dict[str, Any], wanted: ScreenRequest) -> list[dict[str, Any]]:
    """The visitor's words go in as data. What protects the page is the check, not this."""
    system = (
        (PROMPTS / "screen_writer.txt").read_text()
        + CHECK_RULES
        + "\nThis business, as data:\n"
        + json.dumps(business)
    )
    asked: dict[str, str] = {"question": wanted.question}
    if wanted.program:
        asked["screen_to_change"] = wanted.program
    return [{"role": "system", "content": system}, {"role": "user", "content": json.dumps(asked)}]


async def written(
    llm: NebiusLLM, business: dict[str, Any], wanted: ScreenRequest
) -> AsyncIterator[tuple[str, Contract]]:
    """SCREEN_EVENTS, but for screen_error: raises NotWritten instead. Only whole lines that passed the check
    are sent; after a refusal the model continues from them once."""
    model, usage = llm.model("fast"), LlmUsage()
    messages = messages_for(business, wanted)
    checker, kept = Checker(), []
    for attempt in (1, 2):
        earlier = set(checker.sources)
        refused, buffer = None, ""
        try:
            stream = llm.stream("fast", messages, usage, max_tokens=MAX_ANSWER_TOKENS)
            async with aclosing(stream) as pieces:
                # The added None stands for the end of the reply, which closes the last line.
                async for piece in chain_end(pieces):
                    # A refused reply is still read to its end, where its tokens and cost arrive.
                    if refused:
                        continue
                    buffer += "\n" if piece is None else piece
                    *lines, buffer = buffer.split("\n")
                    for line in lines:
                        line = line.strip()
                        # A second try often repeats what was kept; the kept line stands.
                        if not line or line.startswith("```") or line.split("=")[0].strip() in earlier:
                            continue
                        if reason := checker.feed(line):
                            refused = f"{reason} The line was: {line[:200]}"
                            break
                        kept.append(line)
                        yield "screen_delta", ScreenDelta(text=line + "\n")
                    if not refused and len(buffer) > MAX_PROGRAM:
                        refused = "A line is too long."
        except LlmUnavailable as error:
            if isinstance(error, LlmSpent):
                raise NotWritten(str(error), "today's budget is used up") from error
            message = "Token Factory stopped answering. Ask again in a moment."
            raise NotWritten(message, "Token Factory stopped answering") from error
        refused = refused or checker.finish()
        if refused is None:
            yield "screen_done", ScreenDone(program="\n".join(kept), model=model, usage=usage)
            return
        if attempt == 1:
            if kept:
                messages.append({"role": "assistant", "content": "\n".join(kept)})
            messages.append(
                {
                    "role": "user",
                    "content": f"The check refused this: {refused}\nThe lines before it are kept. Write only "
                    "the lines still missing, with the refused one corrected.",
                }
            )
    # The reason quotes the model, figures and all, so the visitor is not shown it.
    message = "The model did not write a screen that passes the check. Ask again, or say it another way."
    raise NotWritten(message, "refused twice")


async def chain_end(pieces: AsyncIterator[str]) -> AsyncIterator[str | None]:
    async for piece in pieces:
        yield piece
    yield None


def _theirs(viewer: Viewer) -> ColumnElement[bool]:
    if viewer.team:
        return SavedScreen.owner_team_id == viewer.team.id
    if viewer.guest_hash:
        return SavedScreen.owner_guest_hash == viewer.guest_hash
    return false()


def _out(screen: SavedScreen) -> ScreenOut:
    return ScreenOut(
        id=screen.id,
        created_at=utc(screen.created_at),
        title=screen.title,
        question=screen.question,
        program=screen.program,
        source=screen.source,
    )


async def kept_screens(session: AsyncSession, viewer: Viewer, workspace: Workspace) -> list[ScreenOut]:
    """Newest first."""
    found = await session.scalars(
        select(SavedScreen)
        .where(SavedScreen.workspace_id == workspace.id, _theirs(viewer))
        .order_by(SavedScreen.created_at.desc(), SavedScreen.id.desc())
    )
    return [_out(screen) for screen in found]


async def keep(
    session: AsyncSession, viewer: Viewer, workspace: Workspace, wanted: ScreenCreate
) -> ScreenOut:
    """`viewer` is a Keeper: a guest has a hash by now."""
    if reason := check_program(wanted.program):
        raise Rejected(reason)
    # Savers take turns, so that two cannot both count the last free place: on Postgres by this lock, on
    # SQLite, which has none, by adding before counting.
    locked = select(Workspace.id).where(Workspace.id == workspace.id).with_for_update(key_share=True)
    await session.execute(locked)
    screen = SavedScreen(
        id=uuid.uuid4(),
        workspace_id=workspace.id,
        owner_team_id=viewer.team.id if viewer.team else None,
        owner_guest_hash=None if viewer.team else viewer.guest_hash,
        **wanted.model_dump(),
    )
    session.add(screen)
    await session.flush()
    held = select(func.count()).select_from(SavedScreen)
    mine = held.where(SavedScreen.workspace_id == workspace.id, _theirs(viewer))
    if await session.scalar(mine) > MAX_KEPT:
        raise Conflict(f"{MAX_KEPT} screens are kept here already. Delete one, then save this one.")
    record(session, "screen_saved", viewer, workspace, source=wanted.source)
    await session.commit()
    await session.refresh(screen)
    return _out(screen)


async def delete_screen(session: AsyncSession, viewer: Viewer, screen_id: uuid.UUID) -> None:
    screen, workspace = await get_owned(session, SavedScreen, screen_id, viewer)
    mine = select(SavedScreen.id).where(SavedScreen.id == screen.id, _theirs(viewer))
    if await session.scalar(mine) is None:
        raise NotFound(f"Nothing has the id {screen_id}.")
    await session.delete(screen)
    record(session, "screen_deleted", viewer, workspace, source=screen.source)
    await session.commit()
