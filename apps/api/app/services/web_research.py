"""One search a day on official sites for each known problem, and the pages it keeps.

Only the fixed texts of `TOPICS` are ever searched. No language model reads what comes back: it is stored and
shown as text, and the one thing it can lead to, after a person's click, is a rule that asks a person.
"""

import asyncio
import logging
import re
import uuid
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from typing import Any, NamedTuple
from urllib.parse import urlsplit

import httpx
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import OutsideCall, WebAnswer, WebFind, Workspace
from app.schemas.apps import State
from app.schemas.automations import AutomationCreate, Condition
from app.schemas.news import FindOut, LookupState
from app.services.access import SYSTEM
from app.services.activity import record, utc
from app.services.tracing import recorder

URL = "https://api.tavily.com/search"
TIMEOUT_S = 10.0
EVERY = timedelta(hours=24)
APP = "web_research"
LISTED = 20
QUOTE_CHARS = 240
TITLE_CHARS = 160
logger = logging.getLogger(__name__)


class Topic(NamedTuple):
    query: str
    sites: tuple[str, ...]
    words: tuple[str, ...]


# (kind of business, problem). Nothing about an order, a name or a figure is ever part of a search.
TOPICS = {
    ("fintech_checkout", "gift_card_triangulation"): Topic(
        "gift card scam warning online shopping", ("consumer.ftc.gov", "ftc.gov"), ("gift card",)
    ),
    ("fintech_checkout", "credential_stuffing_ato"): Topic(
        "account takeover stolen passwords payment fraud alert",
        ("corporate.visa.com", "usa.visa.com", "mastercard.com", "blog.pcisecuritystandards.org"),
        ("account takeover", "credential stuffing", "stolen password"),
    ),
    ("supply_chain_tariff", "customs_inspection_hold"): Topic(
        "customs duty entry rule change low-value shipments",
        ("cbp.gov", "federalregister.gov"),
        ("customs", "duty"),
    ),
    ("nebius_gpu_finops", "spot_arbitrage_opportunity"): Topic(
        "GPU on-demand or spot price change announcement",
        ("nebius.com", "aws.amazon.com", "docs.cloud.google.com"),
        ("price", "pricing"),
    ),
    ("cnc_yield_guard", "micro_fracture_scrap_hazard"): Topic(
        "recall machined metal part crack fracture",
        ("nhtsa.gov", "fda.gov", "gov.uk"),
        ("fracture", "crack"),
    ),
}


def clean(text: str) -> str:
    """White space joined, control characters removed."""
    return " ".join("".join(c for c in text if c.isprintable() or c.isspace()).split())


def quote_of(title: str, content: str, words: tuple[str, ...]) -> str | None:
    """The first sentence holding one of the words, out of one piece of the content; when only the title
    holds one, the start of the first piece."""

    def holds(text: str) -> bool:
        # Whole words, with a simple ending: "cracked" is a crack, "crackdown" and "heavy-duty" are not.
        return any(
            re.search(rf"(?<![\w-]){re.escape(word)}(?:s|d|es|ed|ing)?\b", text.lower()) for word in words
        )

    # The content is up to three places of the page joined by " [...] "; a quote never runs two together.
    pieces = content.split(" [...] ")
    sentences = (clean(s) for piece in pieces for s in re.split(r"(?<=[.!?])\s+", piece))
    quote = next((sentence for sentence in sentences if holds(sentence)), None)
    if quote is None:
        if not holds(clean(title)):
            return None
        quote = clean(pieces[0])
    if len(quote) > QUOTE_CHARS:
        quote = quote[: QUOTE_CHARS + 1].rsplit(" ", 1)[0][:QUOTE_CHARS]
    return quote or None


def official_host(url: str, sites: tuple[str, ...]) -> str | None:
    """The host of an https address on one of the sites, with no user name or port; else None."""
    if not url.isprintable() or " " in url or "\\" in url:
        return None
    try:
        parts = urlsplit(url)
        host, port = parts.hostname or "", parts.port
    except ValueError:
        return None
    if parts.scheme != "https" or "@" in parts.netloc or port is not None:
        return None
    return host if any(host == site or host.endswith(f".{site}") for site in sites) else None


def published(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return utc(parsedate_to_datetime(value))
    except (ValueError, TypeError, OverflowError):
        return None


def found(problem: str, industry: str, result: Any) -> WebFind | None:
    """A search result as it is kept, or None when it is not a page we keep."""
    topic = TOPICS[industry, problem]
    if not isinstance(result, dict):
        return None
    url, title, content = (result.get(key) for key in ("url", "title", "content"))
    if not (isinstance(url, str) and isinstance(title, str) and isinstance(content, str)):
        return None
    host = official_host(url, topic.sites)
    quote = host and quote_of(title, content, topic.words)
    if not quote:
        return None
    return WebFind(
        industry=industry,
        problem=problem,
        url=url,
        site=host,
        title=clean(title)[:TITLE_CHARS],
        quote=quote,
        published_at=published(result.get("published_date")),
    )


def suggestion(problem: str) -> AutomationCreate:
    return AutomationCreate(
        conditions=[Condition(field="problem", op="is", value=problem)], outcome="ask_person"
    )


def find_out(find: WebFind, answer: str | None) -> FindOut:
    return FindOut(
        id=find.id,
        problem=find.problem,
        site=find.site,
        title=find.title,
        quote=find.quote,
        url=find.url,
        published_at=utc(find.published_at) if find.published_at else None,
        found_at=utc(find.created_at),
        answer=answer or "open",
        suggestion=suggestion(find.problem),
    )


async def finds_of(session: AsyncSession, workspace: Workspace, problems: list[str]) -> list[FindOut]:
    """The finds for this business' kind about these problems, newest first, with its answers."""
    rows = await session.execute(
        select(WebFind, WebAnswer.answer)
        .outerjoin(WebAnswer, and_(WebAnswer.find_id == WebFind.id, WebAnswer.workspace_id == workspace.id))
        .where(WebFind.industry == workspace.industry_template, WebFind.problem.in_(problems))
        .order_by(WebFind.created_at.desc(), WebFind.id)
        .limit(LISTED)
    )
    return [find_out(find, answer) for find, answer in rows]


class WebResearch:
    def __init__(self) -> None:
        self.sessions: async_sessionmaker[AsyncSession] | None = None
        self.client: httpx.AsyncClient | None = None
        self.task: asyncio.Task | None = None
        self.one_search = asyncio.Lock()

    def start(
        self,
        sessions: async_sessionmaker[AsyncSession],
        key: str,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.__init__()
        self.sessions = sessions
        if key:
            self.client = httpx.AsyncClient(
                headers={"Authorization": f"Bearer {key}"}, timeout=TIMEOUT_S, transport=transport
            )

    async def stop(self) -> None:
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        if self.client:
            await self.client.aclose()
        self.task = self.client = None

    async def state(self, session: AsyncSession, workspace: Workspace) -> State:
        if not any(kind == workspace.industry_template for kind, _ in TOPICS):
            return State("off", "Nothing is searched for this kind of business.")
        if not self.client:
            return State("needs_key", "Not connected: needs a Tavily key.")
        answered = await session.scalar(
            select(OutsideCall.ok)
            .where(OutsideCall.app == APP, OutsideCall.ok.is_not(None))
            .order_by(OutsideCall.created_at.desc())
            .limit(1)
        )
        if answered is None:
            return State("needs_key", "The key is set. Nothing has been searched yet.")
        if not answered:
            return State("failing", "The last search did not work.")
        return State("ready", "Searches official sites once a day.")

    async def due(self, now: datetime) -> None:
        """For the heartbeat: starts a task that searches every topic that is due, and does not wait."""
        if self.client and (self.task is None or self.task.done()):
            self.task = asyncio.create_task(self._search_all(now))

    async def _search_all(self, now: datetime) -> None:
        for industry, problem in TOPICS:
            try:
                await self.search(industry, problem, now)
            except Exception:
                logger.exception("A search could not be done")

    async def search(self, industry: str, problem: str, now: datetime) -> tuple[LookupState, datetime]:
        """Searches the topic unless that was done in the last 24 hours. One try a day, whatever comes of it."""
        about = f"{industry}:{problem}"
        async with self.one_search, self.sessions() as session:
            last = await session.scalar(
                select(OutsideCall)
                .where(OutsideCall.app == APP, OutsideCall.about == about)
                .order_by(OutsideCall.created_at.desc())
                .limit(1)
            )
            if last and now - utc(last.created_at) < EVERY:
                return "stored" if last.ok else "failed", utc(last.created_at)
            call = OutsideCall(app=APP, about=about, created_at=now)
            session.add(call)
            await session.commit()
            with recorder.run("web_search", part="apps") as run:
                run.set(problem=problem)
                answer = await self._ask(TOPICS[industry, problem])
                if answer is None:
                    run.error = "SearchFailed: the search did not work"
            call.ok = answer is not None
            await self._keep(session, industry, problem, answer["results"] if answer else [])
            await session.commit()
            return "searched" if call.ok else "failed", now

    async def _ask(self, topic: Topic) -> dict[str, Any] | None:
        """The service's answer, with a list as `results`; None when the search did not work."""
        body = {
            "query": topic.query,
            "search_depth": "basic",
            "topic": "general",
            "max_results": 5,
            "time_range": "month",
            "include_domains": list(topic.sites),
            "include_published_date": True,
            "include_usage": True,
            "include_answer": False,
            # Left on, the service could choose the dearer search by itself.
            "auto_parameters": False,
        }
        try:
            response = await self.client.post(URL, json=body)
            response.raise_for_status()
            answer = response.json()
            results = answer["results"]
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            logger.warning("A search did not work: %s", type(error).__name__)
            return None
        return answer if isinstance(results, list) else None

    async def _keep(self, session: AsyncSession, industry: str, problem: str, results: list[Any]) -> None:
        """Stores the pages not stored before, and tells each public demo of this kind about them."""
        finds = {find.url: find for result in results if (find := found(problem, industry, result))}
        stored = await session.scalars(
            select(WebFind.url).where(WebFind.problem == problem, WebFind.url.in_(finds))
        )
        for url in stored.all():
            del finds[url]
        if not finds:
            return
        for find in finds.values():
            find.id = uuid.uuid4()
            session.add(find)
        demos = await session.scalars(
            select(Workspace).where(
                Workspace.industry_template == industry,
                Workspace.owner_team_id.is_(None),
                Workspace.owner_guest_hash.is_(None),
            )
        )
        site = next(iter(finds.values())).site
        for demo in demos.all():
            record(session, "page_found", SYSTEM, demo, problem=problem, site=site, finds=len(finds))


web = WebResearch()
