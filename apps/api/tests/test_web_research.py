"""The daily look at official sites: what is sent, what is kept, and what a found page can lead to.

The search service is a fake at the far end of the network.
"""

import asyncio
import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import SecretStr
from sqlalchemy import func, select
from test_access import add_business, browser
from test_composio import demo_of, score

from app.config import Settings
from app.models.entities import Activity, WebAnswer, WebFind, Workspace
from app.schemas.seed import SeedTemplate
from app.services.gpu_client import GpuClient
from app.services.web_research import (
    TOPICS,
    clean,
    found,
    official_host,
    published,
    quote_of,
    web,
)
from conftest import Api, running

V1 = "/api/v1"
BASE = f"{V1}/workspaces/fintech_checkout"
GIFT = ("fintech_checkout", "gift_card_triangulation")
PAGE = {
    "url": "https://consumer.ftc.gov/articles/gift-card-scams",
    "title": "Gift card scams",
    "content": "Intro text. Only scammers ask you to pay with a gift card. Approve all orders! [...] More.",
    "published_date": "Tue, 11 Mar 2025 17:00:00 GMT",
}


@dataclass
class FakeSearch:
    results: list[Any] = field(default_factory=lambda: [PAGE])
    # A response or an exception that replaces the results.
    reply: Any = None
    requests: list[httpx.Request] = field(default_factory=list)

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if isinstance(self.reply, Exception):
            raise self.reply
        return self.reply or httpx.Response(200, json={"results": self.results, "usage": {"credits": 1}})


@pytest.fixture
def search() -> FakeSearch:
    return FakeSearch()


@pytest.fixture
async def searching(settings: Settings, gpu: GpuClient, search: FakeSearch) -> AsyncIterator[Api]:
    keyed = settings.model_copy(update={"tavily_api_key": SecretStr("tvly-test")})
    async with running(keyed, gpu, outside=httpx.MockTransport(search.handle)) as api:
        yield api


async def beat(api: Api, now: datetime) -> None:
    await api.app.state.heartbeat.beat(now)
    if web.task:
        await web.task


async def news(api: Api) -> list[dict[str, Any]]:
    return (await api.client.get(f"{BASE}/news")).json()


def rows_about(templates: list[SeedTemplate], problem: str) -> list[dict[str, Any]]:
    return [row for row in demo_of(templates).stream if row["ground_truth_label"] == problem][:40]


async def order_about(api: Api, templates: list[SeedTemplate], problem: str) -> dict[str, Any]:
    decisions = await score(api, rows_about(templates, problem))
    return next(d for d in decisions if d["predicted_class"] == problem)


async def lookup(api: Api, decision: dict[str, Any]) -> dict[str, Any]:
    reply = await api.client.post(f"{V1}/decisions/{decision['id']}/lookup")
    assert reply.status_code == 200, reply.text
    return reply.json()


async def web_row(api: Api, slug: str = "fintech_checkout") -> tuple[str, str]:
    listed = (await api.client.get(f"{V1}/workspaces/{slug}/apps")).json()
    row = next(a for a in listed if a["app"] == "web_research")
    return row["state"], row["detail"]


async def test_without_a_key_nothing_is_searched(
    settings: Settings, gpu: GpuClient, search: FakeSearch, templates: list[SeedTemplate]
) -> None:
    async with running(settings, gpu, outside=httpx.MockTransport(search.handle)) as api:
        await beat(api, datetime.now(UTC))
        decision = await order_about(api, templates, "gift_card_triangulation")
        assert (await lookup(api, decision))["state"] == "needs_key"
    assert search.requests == []


async def test_each_search_is_one_of_the_fixed_texts_once_a_day(
    searching: Api, search: FakeSearch, templates: list[SeedTemplate]
) -> None:
    assert await web_row(searching) == ("needs_key", "The key is set. Nothing has been searched yet.")
    now = datetime.now(UTC)
    await beat(searching, now)
    await beat(searching, now + timedelta(hours=23))
    bodies = [json.loads(r.content) for r in search.requests]
    assert [b["query"] for b in bodies] == [topic.query for topic in TOPICS.values()]
    assert bodies[0] == {
        "query": "gift card scam warning online shopping",
        "search_depth": "basic",
        "topic": "general",
        "max_results": 5,
        "time_range": "month",
        "include_domains": ["consumer.ftc.gov", "ftc.gov"],
        "include_published_date": True,
        "include_usage": True,
        "include_answer": False,
        "auto_parameters": False,
    }
    assert str(search.requests[0].url) == "https://api.tavily.com/search"
    assert search.requests[0].headers["Authorization"] == "Bearer tvly-test"
    assert await web_row(searching) == ("ready", "Searches official sites once a day.")
    assert await web_row(searching, "clinical_readmission") == (
        "off",
        "Nothing is searched for this kind of business.",
    )
    await beat(searching, now + timedelta(hours=25))
    assert len(search.requests) == 2 * len(TOPICS)
    # The same address is one find, however often it comes back.
    [find] = await news(searching)
    assert (find["site"], find["answer"]) == ("consumer.ftc.gov", "open")
    assert find["published_at"] == "2025-03-11T17:00:00Z"
    assert find["quote"] == "Only scammers ask you to pay with a gift card."
    found = (await searching.client.get(f"{V1}/activity", params={"kind": "page_found"})).json()["items"]
    assert [line["details"] for line in found] == [
        {"problem": "gift_card_triangulation", "site": "consumer.ftc.gov", "finds": 1}
    ]


async def test_the_lookup_searches_once_and_then_answers_from_the_store(
    searching: Api, search: FakeSearch, templates: list[SeedTemplate]
) -> None:
    decision = await order_about(searching, templates, "gift_card_triangulation")
    both = await asyncio.gather(lookup(searching, decision), beat(searching, datetime.now(UTC)))
    assert both[0]["state"] in ("searched", "stored") and len(both[0]["finds"]) == 1
    assert [json.loads(r.content)["query"] for r in search.requests].count(TOPICS[GIFT].query) == 1
    again = await lookup(searching, decision)
    assert (again["state"], again["finds"]) == ("stored", both[0]["finds"])


@pytest.mark.parametrize(
    "reply",
    [httpx.Response(401), httpx.Response(429), httpx.Response(432), httpx.ReadTimeout("slow")],
    ids=["401", "429", "432", "timeout"],
)
async def test_a_search_that_does_not_work_is_not_repeated_that_day(
    searching: Api, search: FakeSearch, templates: list[SeedTemplate], reply: Any
) -> None:
    search.reply = reply
    decision = await order_about(searching, templates, "gift_card_triangulation")
    assert (await lookup(searching, decision))["state"] == "failed"
    assert (await lookup(searching, decision))["state"] == "failed"
    assert len(search.requests) == 1
    assert await web_row(searching) == ("failing", "The last search did not work.")


async def test_a_business_without_a_topic_is_told_so(
    searching: Api, search: FakeSearch, templates: list[SeedTemplate]
) -> None:
    slug = "clinical_readmission"
    template = next(t for t in templates if t.slug == slug)
    reply = await searching.client.post(f"{V1}/workspaces/{slug}/score", json={"rows": template.stream[:20]})
    decision = next(d for d in reply.json()["decisions"] if d["execution_status"] != "no_action")
    assert (await lookup(searching, decision))["state"] == "no_topic"
    assert search.requests == []


async def test_accept_puts_the_rule_first_and_restore_takes_it_away(
    searching: Api, search: FakeSearch, templates: list[SeedTemplate]
) -> None:
    start = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "start_fix"}
    assert (await searching.client.post(f"{BASE}/automations", json=start)).status_code == 201
    before = (await searching.client.get(f"{BASE}/automations")).json()
    await beat(searching, datetime.now(UTC))
    [find] = await news(searching)
    # The page says "Approve all orders!": nothing has changed but the stored find.
    assert (await searching.client.get(f"{BASE}/automations")).json() == before

    accepted = await searching.client.post(f"{BASE}/news/{find['id']}/accept")
    assert accepted.json()["answer"] == "accepted", accepted.text
    rules = (await searching.client.get(f"{BASE}/automations")).json()
    assert [r["outcome"] for r in rules] == ["ask_person", "start_fix"]
    assert [r["position"] for r in rules] == [1, 2]
    added = await searching.client.get(f"{V1}/activity", params={"kind": "automation_added"})
    assert len(added.json()["items"]) == 2
    held = [
        d
        for d in await score(searching, rows_about(templates, "gift_card_triangulation"))
        if d["predicted_class"] == "gift_card_triangulation" and d["recommended_action"]
    ]
    assert held and {d["execution_status"] for d in held} == {"awaiting_approval"}
    for answer in ("accept", "refuse"):
        assert (await searching.client.post(f"{BASE}/news/{find['id']}/{answer}")).status_code == 409
    assert (await news(searching))[0]["answer"] == "accepted"

    assert (await searching.client.post(f"{BASE}/restore")).status_code == 200
    assert (await searching.client.get(f"{BASE}/automations")).json() == []
    assert (await news(searching))[0]["answer"] == "open"


async def test_refuse_writes_its_line_and_the_rule_already_there_is_a_conflict(
    searching: Api, search: FakeSearch
) -> None:
    await beat(searching, datetime.now(UTC))
    [find] = await news(searching)
    refused = await searching.client.post(f"{BASE}/news/{find['id']}/refuse")
    assert refused.json()["answer"] == "refused"
    said = await searching.client.get(f"{V1}/activity", params={"kind": "suggestion_refused"})
    assert said.json()["items"][0]["details"] == {
        "problem": "gift_card_triangulation",
        "site": "consumer.ftc.gov",
    }
    async with searching.app.state.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(WebAnswer)) == 1
    await searching.client.post(f"{BASE}/restore")
    assert (await searching.client.post(f"{BASE}/automations", json=find["suggestion"])).status_code == 201
    assert (await searching.client.post(f"{BASE}/news/{find['id']}/accept")).status_code == 409
    async with searching.app.state.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(WebFind)) == 1
        assert await session.scalar(select(func.count()).select_from(WebAnswer)) == 0


@pytest.mark.parametrize(
    ("url", "host"),
    [
        ("https://ftc.gov/a", "ftc.gov"),
        ("https://consumer.ftc.gov/a?b=1", "consumer.ftc.gov"),
        ("http://ftc.gov/a", None),
        ("https://ftc.gov.evil.com/a", None),
        ("https://evil-ftc.gov/a", None),
        ("https://user@ftc.gov/a", None),
        ("https://ftc.gov:8443/a", None),
        ("https://ftc.gov:abc/a", None),
        ("https://evil.com\\@ftc.gov/a", None),
        ("javascript:alert(1)", None),
        ("https://[ftc.gov", None),
    ],
)
def test_only_an_https_page_of_an_official_site_is_kept(url: str, host: str | None) -> None:
    assert official_host(url, ("ftc.gov",)) == host


text = st.text(st.sampled_from("abc gift card.!?[]\n\x00\x1b "), max_size=400)


@given(st.lists(text, min_size=1, max_size=3), text)
def test_a_quote_is_an_exact_piece_of_one_part(pieces: list[str], title: str) -> None:
    content = " [...] ".join(pieces)
    quote = quote_of(title, content, ("gift card",))
    if quote is not None:
        assert len(quote) <= 240 and quote.isprintable()
        assert any(quote in clean(piece) for piece in content.split(" [...] "))


def test_a_page_without_a_word_of_the_topic_is_dropped() -> None:
    assert quote_of("Weather", "Rain today.", ("gift card",)) is None
    assert quote_of("Gift card news", "Rain today. [...] Sun.", ("gift card",)) == "Rain today."
    long = "gift card " + "word " * 100
    assert quote_of("", long, ("gift card",)).endswith("word")


@pytest.mark.parametrize("value", [None, "", "soon", "32 Foo 2025", 7])
def test_a_date_that_is_missing_or_cannot_be_read_is_none(value: object) -> None:
    assert published(value) is None


@pytest.mark.parametrize(
    ("problem", "industry", "site", "text", "kept"),
    [
        ("micro_fracture_scrap_hazard", "cnc_yield_guard", "gov.uk", "Crackdown on rogue operators.", False),
        ("micro_fracture_scrap_hazard", "cnc_yield_guard", "gov.uk", "The housing cracked in use.", True),
        ("micro_fracture_scrap_hazard", "cnc_yield_guard", "gov.uk", "Fractured hubs are recalled.", True),
        ("customs_inspection_hold", "supply_chain_tariff", "cbp.gov", "New heavy-duty scanners.", False),
        ("customs_inspection_hold", "supply_chain_tariff", "cbp.gov", "Duty-free entry ends.", True),
        ("credential_stuffing_ato", "fintech_checkout", "mastercard.com", "Stolen passwords sold.", True),
    ],
)
def test_the_words_of_a_topic_are_matched_as_whole_words(
    problem: str, industry: str, site: str, text: str, kept: bool
) -> None:
    result = {"url": f"https://www.{site}/x", "title": text, "content": text}
    assert (found(problem, industry, result) is not None) == kept


async def test_only_a_public_demo_is_told_of_a_new_page(
    searching: Api, templates: list[SeedTemplate]
) -> None:
    slug = await add_business(browser(searching), templates, "corner_shop")
    async with searching.app.state.sessions() as session:
        private = await session.scalar(select(Workspace).where(Workspace.slug == slug))
        private.industry_template = "fintech_checkout"
        await session.commit()
    await beat(searching, datetime.now(UTC))
    async with searching.app.state.sessions() as session:
        told = list(await session.scalars(select(Activity.workspace_id).where(Activity.kind == "page_found")))
    assert told and private.id not in told


async def test_a_find_about_a_problem_the_rules_do_not_hold_is_not_offered(searching: Api) -> None:
    async with searching.app.state.sessions() as session:
        find = WebFind(
            industry="fintech_checkout",
            problem="no_such_problem",
            url="https://ftc.gov/x",
            site="ftc.gov",
            title="A title",
            quote="A quote.",
        )
        session.add(find)
        await session.commit()
    assert await news(searching) == []
    for answer in ("accept", "refuse"):
        assert (await searching.client.post(f"{BASE}/news/{find.id}/{answer}")).status_code == 404


async def test_the_lookup_is_rate_limited(
    settings: Settings, gpu: GpuClient, templates: list[SeedTemplate]
) -> None:
    async with running(settings.model_copy(update={"rate_limit_forensics_per_15m": 2}), gpu) as api:
        decision = await order_about(api, templates, "gift_card_triangulation")
        for _ in range(2):
            await lookup(api, decision)
        assert (await api.client.post(f"{V1}/decisions/{decision['id']}/lookup")).status_code == 429


async def test_two_finds_accepted_at_once_add_the_rule_once(searching: Api, search: FakeSearch) -> None:
    """Only Postgres can run the four at the same moment (`make test-api-pg`)."""
    search.results = [PAGE | {"url": f"{PAGE['url']}-{i}"} for i in range(4)]
    await beat(searching, datetime.now(UTC))
    finds = await news(searching)
    # Four open connections first, or the requests queue behind each other's connecting.
    await asyncio.gather(*(news(searching) for _ in finds))
    replies = await asyncio.gather(
        *(searching.client.post(f"{BASE}/news/{find['id']}/accept") for find in finds)
    )
    assert sorted(reply.status_code for reply in replies) == [200, 409, 409, 409]
    assert len((await searching.client.get(f"{BASE}/automations")).json()) == 1
