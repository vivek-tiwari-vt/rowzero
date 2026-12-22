import json
from uuid import UUID

import pytest
from sqlalchemy import select

from app.models.entities import StreamDecision
from app.schemas.seed import SeedTemplate
from tests.conftest import Api, ScriptedTokenFactory

V1 = "/api/v1"
SLUG = "fintech_checkout"
SQL = (
    "SELECT count(*) AS orders, round(sum(value_at_risk_usd), 2) AS exposure "
    "FROM workspace_events WHERE is_ood OR p_safe < 0.55"
)


def sql_call(sql: str = SQL, label: str = "Risky cohort exposure", call_id: str = "call-1") -> dict:
    arguments = json.dumps({"sql": sql, "metric_label": label})
    return {
        "content": "<think>Measure the cohort first.</think>",
        "tool_calls": [
            {
                "id": call_id,
                "type": "function",
                "function": {"name": "run_readonly_sql", "arguments": arguments},
            }
        ],
    }


def tool_results(body: dict) -> list[dict]:
    return [json.loads(message["content"]) for message in body["messages"] if message["role"] == "tool"]


def grounded_brief(body: dict) -> dict:
    """What an obedient model writes: every figure copied from the query result it was shown."""
    result = tool_results(body)[-1]
    orders, exposure = result["rows"][0]
    brief = {
        "headline": f"{orders} risky orders carry ${exposure:,.2f} of exposure.",
        "root_cause_synthesis": "The row matches the gift-card pattern the policy describes.",
        "verified_metrics": [
            {"label": "Risky orders", "formatted_value": str(orders), "query_hash": result["query_hash"]},
            {
                "label": "Exposure (USD)",
                "formatted_value": f"${exposure:,.2f}",
                "query_hash": result["query_hash"],
            },
        ],
        "recommended_policy_refinement": None,
        "visual_evidence_note": "A bar chart of orders by category.",
    }
    return {"content": "```json\n" + json.dumps(brief) + "\n```"}


def invented_brief(_: dict) -> dict:
    brief = {
        "headline": "14 matching gift-card orders in the last 2 hours total $3,142.00 exposure.",
        "root_cause_synthesis": "About 87% of the cohort is new.",
        "verified_metrics": [
            {"label": "Exposure", "formatted_value": "$3,142.00", "query_hash": "a94f1c20e1"}
        ],
        "recommended_policy_refinement": None,
        "visual_evidence_note": None,
    }
    return {"content": json.dumps(brief)}


@pytest.fixture
async def flagged(api_with_llm: Api) -> dict:
    """A zero-day decision that has a Visual Evidence image, among a few dozen stored decisions."""
    queue = api_with_llm.app.state.streams.subscribe(SLUG)
    path = f"{V1}/workspaces/{SLUG}/stream/control"
    for _ in range(6):
        await api_with_llm.client.post(path, json={"action": "inject_anomaly_burst"})
    created = [
        data
        for event, data in (queue.get_nowait() for _ in range(queue.qsize()))
        if event == "decision_created"
    ]
    return next(item for item in created if item["evidence_image"])


async def test_a_brief_is_built_from_queries_the_model_ran(
    api_with_llm: Api, token_factory: ScriptedTokenFactory, flagged: dict, templates: list[SeedTemplate]
) -> None:
    token_factory.replies += [sql_call(), {"content": "I have what I need."}, grounded_brief]
    response = await api_with_llm.client.post(f"{V1}/decisions/{flagged['id']}/forensics")
    assert response.status_code == 200, response.text
    brief = response.json()

    assert brief["narrative_withheld"] is False
    assert (brief["rejected_metrics"], brief["ungrounded_numbers"]) == ([], [])
    assert brief["model"] == "nvidia/Nemotron-3.5-Super-VL"
    assert brief["usage"] == {"calls": 3, "prompt_tokens": 300, "completion_tokens": 60}
    [query] = brief["ledger"]
    assert query["sql"] == SQL and query["metric_label"] == "Risky cohort exposure"
    orders, exposure = query["rows"][0]
    assert orders > 0 and brief["headline"] == f"{orders} risky orders carry ${exposure:,.2f} of exposure."
    for metric in brief["verified_metrics"]:
        assert (metric["query_hash"], metric["sql"], metric["rows"]) == (
            query["query_hash"],
            SQL,
            query["rows"],
        )
    assert brief["evidence_image"] == flagged["evidence_image"]
    assert brief["visual_evidence_note"] == "A bar chart of orders by category."

    first, _, last = token_factory.requests
    assert first["tools"][0]["function"]["name"] == "run_readonly_sql"
    assert first["max_tokens"] >= 4096 and "chat_template_kwargs" not in first
    parts = first["messages"][1]["content"]
    assert [part["type"] for part in parts] == ["text", "image_url"]
    assert parts[1]["image_url"]["url"].startswith("data:image/png;base64,iVBOR")
    assert "workspace_events" in parts[0]["text"] and "anchor_events" in parts[0]["text"]
    assert last["response_format"]["type"] == "json_schema" and last["chat_template_kwargs"] == {
        "enable_thinking": False
    }

    sent = json.dumps(token_factory.requests)
    fintech = templates[0]
    assert fintech.target_column not in sent
    for row in fintech.stream + fintech.anchors:
        for column in fintech.pii_columns:
            assert str(row[column]) not in sent

    async with api_with_llm.app.state.sessions() as session:
        stored = await session.scalar(select(StreamDecision).where(StreamDecision.id == UUID(flagged["id"])))
    assert stored.forensic_report == brief
    lines = (await api_with_llm.client.get(f"{V1}/activity", params={"kind": "investigation_run"})).json()
    [line] = lines["items"]
    run = (await api_with_llm.client.get(f"{V1}/runs/{line['trace_id']}")).json()
    assert (run["name"], run["workspace_slug"]) == ("investigate", SLUG)
    assert "ai_call" in {span["name"] for span in run["spans"]}


async def test_invented_figures_are_sent_back_once_and_then_withheld(
    api_with_llm: Api, token_factory: ScriptedTokenFactory, flagged: dict
) -> None:
    token_factory.replies += [sql_call(), {"content": "done"}, invented_brief, invented_brief]
    brief = (await api_with_llm.client.post(f"{V1}/decisions/{flagged['id']}/forensics")).json()

    assert brief["narrative_withheld"] is True
    assert brief["headline"] == "Narrative withheld: it cited figures that no query in this session supports."
    assert brief["root_cause_synthesis"] == "" and brief["verified_metrics"] == []
    assert {"$3,142.00", "87%"} <= set(brief["ungrounded_numbers"])
    assert [(item["query_hash"], item["reason"]) for item in brief["rejected_metrics"]] == [
        ("a94f1c20e1", "No query with this hash ran in this session.")
    ]
    assert len(brief["ledger"]) == 1, "the queries that really ran are still shown"
    assert "$3,142.00" not in json.dumps({key: brief[key] for key in ("headline", "root_cause_synthesis")})

    complaint = token_factory.requests[-1]["messages"][-1]
    assert complaint["role"] == "user"
    assert "the figure $3,142.00 is in no query result" in complaint["content"]
    assert "No query with this hash ran in this session." in complaint["content"]


async def test_a_corrected_brief_is_accepted_on_the_second_try(
    api_with_llm: Api, token_factory: ScriptedTokenFactory, flagged: dict
) -> None:
    token_factory.replies += [sql_call(), {"content": "done"}, invented_brief, grounded_brief]
    brief = (await api_with_llm.client.post(f"{V1}/decisions/{flagged['id']}/forensics")).json()
    assert brief["narrative_withheld"] is False and len(brief["verified_metrics"]) == 2
    assert brief["usage"]["calls"] == 4


async def test_a_refused_query_is_explained_to_the_model_and_never_recorded(
    api_with_llm: Api, token_factory: ScriptedTokenFactory, flagged: dict
) -> None:
    bad_arguments = {
        "content": "",
        "tool_calls": [
            {
                "id": "call-3",
                "type": "function",
                "function": {"name": "run_readonly_sql", "arguments": "{not json"},
            },
            {"id": "call-4", "type": "function", "function": {"name": "send_email", "arguments": "{}"}},
        ],
    }
    token_factory.replies += [
        sql_call("DROP TABLE workspace_events", "cleanup", "call-2"),
        bad_arguments,
        sql_call(),
        {"content": "done"},
        grounded_brief,
    ]
    brief = (await api_with_llm.client.post(f"{V1}/decisions/{flagged['id']}/forensics")).json()
    results = tool_results(token_factory.requests[-1])
    assert "this is a DROP statement" in results[0]["error"] and "read-only" in results[0]["error"]
    assert "JSON object with the keys sql and metric_label" in results[1]["error"]
    assert "The only tool is run_readonly_sql" in results[2]["error"]
    assert [query["sql"] for query in brief["ledger"]] == [SQL]
    assert brief["narrative_withheld"] is False


async def test_a_reply_that_is_not_a_brief_is_a_gateway_error(
    api_with_llm: Api, token_factory: ScriptedTokenFactory, flagged: dict
) -> None:
    token_factory.replies += [{"content": "done"}, {"content": "I would rather chat."}]
    response = await api_with_llm.client.post(f"{V1}/decisions/{flagged['id']}/forensics")
    assert response.status_code == 502 and "no JSON object" in response.json()["detail"]
