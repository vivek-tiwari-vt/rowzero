import asyncio
import io
import json

import httpx
import pandas as pd
import pytest
from sqlalchemy import func, select, update

from app.models.entities import AnchorRow, Policy, StreamDecision, Workspace, WorkspaceRow
from app.schemas.api import RescueAction
from app.schemas.seed import SeedTemplate
from app.services.counterfactual import rank
from tests.conftest import Api
from worker import Worker

V1 = "/api/v1"
FINTECH = "fintech_checkout"
FINOPS = "nebius_gpu_finops"


def template(templates: list[SeedTemplate], slug: str) -> SeedTemplate:
    return next(item for item in templates if item.slug == slug)


def sse_events(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.replace("\r\n", "\n").split("\n\n"):
        fields = dict(
            line.split(": ", 1) for line in block.split("\n") if ": " in line and not line.startswith(":")
        )
        if "event" in fields:
            events.append((fields["event"], json.loads(fields["data"])))
    return events


async def test_health_reports_the_answering_worker_and_no_token_factory(api: Api) -> None:
    body = (await api.client.get(f"{V1}/health")).json()
    assert body["status"] == "ok"
    assert body["nebius_token_factory"] == {
        "connected": False,
        "base_url": "https://api.tokenfactory.nebius.com/v1",
        "fast_model": None,
        "reasoning_model": None,
    }
    worker = body["gpu_worker"]
    assert (worker["connected"], worker["tier"], worker["engine_used"]) == (
        True,
        "primary",
        "cpu-dev-fallback",
    )
    assert worker["device_name"] == "cpu" and worker["checkpoint_store"] == "memory (not durable)"


async def test_health_names_the_models_picked_from_the_live_list(api_with_llm: Api) -> None:
    factory = (await api_with_llm.client.get(f"{V1}/health")).json()["nebius_token_factory"]
    assert factory["connected"] is True
    assert factory["fast_model"] == "nvidia/Nemotron-3_5-Lightning"
    assert factory["reasoning_model"] == "nvidia/Nemotron-3.5-Super-VL"


async def test_workspaces_are_listed_and_described(api: Api, templates: list[SeedTemplate]) -> None:
    listed = (await api.client.get(f"{V1}/workspaces")).json()
    assert sorted(item["slug"] for item in listed) == sorted(item.slug for item in templates)
    assert all(item["anchor_count"] == 32 and item["policy_version"] == 1 for item in listed)

    detail = (await api.client.get(f"{V1}/workspaces/{FINTECH}")).json()
    fintech = template(templates, FINTECH)
    assert detail["policy"]["natural_language_rules"] == fintech.natural_language_policy
    assert detail["policy"]["execution_mode"] == "copilot"
    assert len(detail["anchors"]) == 32 and detail["recent_decisions"] == []
    assert detail["stream"] == {"running": False, "position": 0, "total": 200, "speed_ms": 900}
    assert [lever["column"] for lever in detail["controllable_levers"]] == [
        lever.column for lever in fintech.controllable_levers
    ]
    described = {column["name"]: column["description"] for column in detail["schema_profile"]["columns"]}
    assert described["cart_total_usd"] == fintech.column_descriptions["cart_total_usd"]

    missing = await api.client.get(f"{V1}/workspaces/nope")
    assert missing.status_code == 404 and "No workspace has the slug" in missing.json()["detail"]


async def test_the_seeder_stores_every_split_masked_and_without_outcomes(
    api: Api, templates: list[SeedTemplate]
) -> None:
    async with api.app.state.sessions() as session:
        counts = dict(
            (
                await session.execute(select(WorkspaceRow.split, func.count()).group_by(WorkspaceRow.split))
            ).all()
        )
        assert counts == {"validation": 6 * 40, "stream": 6 * 200, "holdout": 6 * 150}
        rows = (await session.scalars(select(WorkspaceRow))).all()
    stored = json.dumps([row.masked_payload for row in rows])
    for item in templates:
        assert item.target_column not in stored
        if item.regression_column:
            assert item.regression_column not in stored
        for row in item.stream[:20]:
            for column in item.pii_columns:
                assert str(row[column]) not in stored
    finops = template(templates, FINOPS)
    zero_day = [
        row
        for row in rows
        if row.is_zero_day and row.split == "stream" and row.external_row_id.startswith("GPU")
    ]
    assert len(zero_day) == 200 - finops.zero_day.stream_start
    assert sum(row.evidence_image is not None for row in rows) == 6 * 3
    assert all(row.ground_truth_label for row in rows)


async def test_scoring_stores_masked_decisions_with_ranked_rescue_actions(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    sent = fintech.stream[:24]
    response = await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": sent})
    assert response.status_code == 200, response.text
    body = response.json()
    decisions = body["decisions"]
    assert [item["external_row_id"] for item in decisions] == [row[fintech.id_column] for row in sent]
    assert body["telemetry"]["engine_used"] == "cpu-dev-fallback" and body["telemetry"]["tier"] == "primary"
    assert body["telemetry"]["rows_scored"] > len(sent), "risky rows had their lever changes scored too"

    text = json.dumps(decisions)
    for row in sent:
        for column in fintech.pii_columns:
            assert str(row[column]) not in text
    risky = [item for item in decisions if 1 - item["p_safe"] >= 0.45]
    assert risky and len(risky) < len(decisions)
    for item in decisions:
        assert fintech.target_column not in item["masked_payload"]
        assert item["ground_truth_label"] is None and item["forensic_report"] is None
        assert abs(sum(item["class_probabilities"].values()) - 1) < 1e-6
        assert item["value_at_risk_usd"] == item["masked_payload"]["cart_total_usd"]
        actions = ([item["recommended_action"]] if item["recommended_action"] else []) + item[
            "alternative_actions"
        ]
        if item not in risky:
            assert (item["execution_status"], actions) == ("no_action", [])
            continue
        assert item["execution_status"] in ("awaiting_approval", "no_viable_action")
        assert (item["execution_status"] == "awaiting_approval") is bool(actions)
        assert len(actions) <= 3
        assert [action["delta_ev_usd"] for action in actions] == sorted(
            (action["delta_ev_usd"] for action in actions), reverse=True
        )
        for action in actions:
            assert action["delta_ev_usd"] > 0
            assert action["delta_p_safe"] == pytest.approx(action["p_safe_after"] - item["p_safe"], abs=1e-9)
            total = action["direct_cost_usd"] + action["friction_rate"] * item["value_at_risk_usd"]
            assert action["total_cost_usd"] == pytest.approx(total)
            assert action["delta_ev_usd"] == pytest.approx(
                action["delta_p_safe"] * item["value_at_risk_usd"] - total
            )
    assert any(item["recommended_action"] for item in risky)

    detail = (await api.client.get(f"{V1}/workspaces/{FINTECH}")).json()
    assert len(detail["recent_decisions"]) == 24


async def test_recent_decisions_list_rows_in_exact_reverse_scoring_order(
    api: Api, templates: list[SeedTemplate]
) -> None:
    stream = template(templates, FINTECH).stream
    path = f"{V1}/workspaces/{FINTECH}"
    scored: list[str] = []
    for rows in (stream[10:16], stream[20:26]):
        batch = (await api.client.post(f"{path}/score", json={"rows": rows})).json()["decisions"]
        scored += [item["external_row_id"] for item in batch]
        for _ in range(2):
            step = await api.app.state.streams.step(FINTECH)
            scored.append(step.external_row_id)
    detail = (await api.client.get(path)).json()
    assert [item["external_row_id"] for item in detail["recent_decisions"]] == scored[::-1]


async def test_unknown_keys_and_oversized_batches_are_rejected(
    api: Api, templates: list[SeedTemplate]
) -> None:
    rows = template(templates, FINTECH).stream
    for path, body in [
        ("score", {"rows": rows[:1], "extra": 1}),
        ("score", {"rows": rows[:65]}),
        ("score", {"rows": []}),
        ("what-if", {"row": rows[0], "overide": {}}),
        ("stream/control", {"action": "explode"}),
        ("stream/control", {"action": "start", "speed_ms": 5}),
        ("arena/run", {"anchor_count": 2}),
    ]:
        response = await api.client.post(f"{V1}/workspaces/{FINTECH}/{path}", json=body)
        assert response.status_code == 422, (path, body, response.text)
    response = await api.client.put(f"{V1}/workspaces/{FINTECH}/policy", json={"execution_mode": "yolo"})
    assert response.status_code == 422


async def test_what_if_prices_the_operators_own_lever_setting(
    api: Api, templates: list[SeedTemplate]
) -> None:
    finops = template(templates, FINOPS)
    row = finops.stream[0] | {
        "capacity_tier": "on_demand",
        "gpu_sku": "H100_80GB",
        "workload_kind": "lora_ablation",
        "deadline_slack_hrs": 14.0,
        "vram_peak_gb": 30.0,
    }
    path = f"{V1}/workspaces/{FINOPS}/what-if"
    plain = (await api.client.post(path, json={"row": row})).json()
    assert plain["override"] is None and plain["override_blocked_by"] == []
    assert plain["candidates_scored"] >= 5
    assert plain["telemetry"]["rows_scored"] == plain["candidates_scored"] + 1, (
        "one batch: the row and its changes"
    )
    assert plain["baseline"]["value_at_risk_usd"] == row["projected_waste_or_sla_penalty_usd"]
    assert set(plain["baseline"]["quantiles"]) == {"p10", "p50", "p90"}

    assert (await api.client.post(path, json={"row": row, "overrides": {}})).json()["sweep"] == plain["sweep"]
    assert len(plain["sweep"]) == plain["candidates_scored"]
    assert plain["recommended_action"] in plain["sweep"]
    ranked = rank([RescueAction.model_validate(action) for action in plain["sweep"]])
    assert [action.model_dump() for action in ranked] == (
        [plain["recommended_action"]] + plain["alternative_actions"]
    )

    chosen = (
        await api.client.post(path, json={"row": row, "overrides": {"capacity_tier": "preemptible_spot"}})
    ).json()
    assert chosen["override"]["changes"] == {"capacity_tier": "preemptible_spot"}
    assert chosen["override"]["direct_cost_usd"] == 2.0
    assert chosen["override"]["delta_p_safe"] == pytest.approx(
        chosen["override"]["p_safe_after"] - chosen["baseline"]["p_safe"]
    )
    assert chosen["baseline"] == plain["baseline"]

    tight = row | {"deadline_slack_hrs": 0.5}
    blocked = (
        await api.client.post(path, json={"row": tight, "overrides": {"capacity_tier": "preemptible_spot"}})
    ).json()
    assert blocked["override"] is None
    assert blocked["override_blocked_by"] == [
        "workload_kind != 'prod_realtime_inference' and deadline_slack_hrs >= 2.0"
    ]

    same = (
        await api.client.post(path, json={"row": row, "overrides": {"capacity_tier": "on_demand"}})
    ).json()
    assert same["override"] is None and same["override_blocked_by"] == []

    for overrides in ({"capacity_tier": "free_lunch"}, {"workload_kind": "lora_ablation"}):
        refused = await api.client.post(path, json={"row": row, "overrides": overrides})
        assert refused.status_code == 422 and "is not an option of lever" in refused.json()["detail"]

    async with api.app.state.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(StreamDecision)) == 0


async def test_a_policy_update_makes_a_new_version_and_reaches_the_worker(
    api: Api, worker: Worker, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    path = f"{V1}/workspaces/{FINTECH}/policy"
    rules = "Block when cart_total_usd exceeds 900. Review when payment_velocity_1h is above 6."
    body = (
        await api.client.put(path, json={"natural_language_rules": rules, "execution_mode": "autonomous"})
    ).json()
    assert body["policy"]["version"] == 2 and body["policy"]["execution_mode"] == "autonomous"
    assert body["policy"]["natural_language_rules"] == rules
    assert body["policy"]["safe_classes"] == fintech.safe_classes
    assert body["persisted"] is True and body["tier"] == "primary"
    assert any("cart_total_usd" in name for name in body["policy_predicates"])
    assert worker.contexts[FINTECH].bundle.natural_language_policy == rules
    assert FINTECH in "".join(worker.store.objects.keys("contexts/"))

    async with api.app.state.sessions() as session:
        versions = (
            await session.execute(select(Policy.version, Policy.is_active).order_by(Policy.version))
        ).all()
        assert [tuple(row) for row in versions if row[0] == 2] == [(2, True)]
        assert sum(active for _, active in versions) == 6

    levers = [lever.model_dump() for lever in fintech.controllable_levers]
    levers[0]["options"][-1]["direct_cost_usd"] = 99.0
    costed = (await api.client.put(path, json={"controllable_levers": levers})).json()
    assert costed["policy"]["version"] == 2, "a lever change alone keeps the policy version"
    assert costed["controllable_levers"][0]["options"][-1]["direct_cost_usd"] == 99.0

    levers[0]["options"][-1]["constraint_expr"] = "__import__('os').getcwd() == ''"
    refused = await api.client.put(path, json={"controllable_levers": levers})
    assert refused.status_code == 422 and "not allowed" in refused.json()["detail"]
    levers[0]["options"][-1]["constraint_expr"] = "no_such_column > 1"
    refused = await api.client.put(path, json={"controllable_levers": levers})
    assert refused.status_code == 422 and "no_such_column" in refused.json()["detail"]


async def test_autonomous_mode_executes_only_within_the_cost_limit(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    path = f"{V1}/workspaces/{FINTECH}"
    await api.client.put(
        f"{path}/policy", json={"execution_mode": "autonomous", "auto_approve_max_cost_usd": 3.0}
    )
    decisions = (await api.client.post(f"{path}/score", json={"rows": fintech.stream[:40]})).json()[
        "decisions"
    ]
    acted = [item for item in decisions if item["recommended_action"]]
    assert {item["execution_status"] for item in acted} == {"auto_executed", "awaiting_approval"}
    for item in acted:
        within = item["recommended_action"]["total_cost_usd"] <= 3.0
        assert (item["execution_status"] == "auto_executed") is within
        assert (item["executed_action"] == item["recommended_action"]) is within

    await api.client.put(f"{path}/policy", json={"execution_mode": "shadow"})
    shadow = (await api.client.post(f"{path}/score", json={"rows": fintech.stream[:40]})).json()["decisions"]
    assert {item["execution_status"] for item in shadow if item["recommended_action"]} == {"shadow_logged"}


async def test_approving_executes_the_chosen_action_once(api: Api, templates: list[SeedTemplate]) -> None:
    fintech = template(templates, FINTECH)
    decisions = (
        await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": fintech.stream[:40]})
    ).json()["decisions"]
    pending = next(item for item in decisions if len(item["alternative_actions"]) >= 1)
    approved = await api.client.post(f"{V1}/decisions/{pending['id']}/approve", json={"action_index": 1})
    assert approved.status_code == 200, approved.text
    assert approved.json()["execution_status"] == "approved"
    assert approved.json()["executed_action"] == pending["alternative_actions"][0]

    again = await api.client.post(f"{V1}/decisions/{pending['id']}/approve", json={})
    assert again.status_code == 409 and again.json()["detail"] == "This was already answered."
    safe = next(item for item in decisions if item["execution_status"] == "no_action")
    assert (await api.client.post(f"{V1}/decisions/{safe['id']}/approve", json={})).status_code == 409
    single = next(
        item for item in decisions if item["recommended_action"] and not item["alternative_actions"]
    )
    beyond = await api.client.post(f"{V1}/decisions/{single['id']}/approve", json={"action_index": 2})
    assert beyond.status_code == 409 and "no action 2" in beyond.json()["detail"]
    unknown = await api.client.post(f"{V1}/decisions/00000000-0000-0000-0000-000000000000/approve", json={})
    assert unknown.status_code == 404


async def test_scores_are_rate_limited_per_address(api: Api, templates: list[SeedTemplate]) -> None:
    rows = template(templates, FINTECH).stream[:60]
    path = f"{V1}/workspaces/{FINTECH}/score"
    for _ in range(5):
        assert (await api.client.post(path, json={"rows": rows})).status_code == 200
    blocked = await api.client.post(path, json={"rows": rows[:1]})
    assert blocked.status_code == 429
    assert "limit of 300 per 15 minutes" in blocked.json()["detail"]
    assert 0 < int(blocked.headers["retry-after"]) <= 901
    other = await api.client.post(path, json={"rows": rows[:1]}, headers={"x-forwarded-for": "203.0.113.9"})
    assert other.status_code == 429, "a forwarded address is ignored unless a proxy is trusted"

    api.app.state.settings.trusted_proxy_hops = 1
    elsewhere = await api.client.post(
        path, json={"rows": rows[:1]}, headers={"x-forwarded-for": "6.6.6.6, 203.0.113.9"}
    )
    assert elsewhere.status_code == 200


async def test_llm_features_say_what_is_missing_without_a_key(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    [decision] = (
        await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": fintech.stream[:1]})
    ).json()["decisions"]
    refused = await api.client.post(f"{V1}/decisions/{decision['id']}/forensics")
    assert refused.status_code == 503
    assert "Token Factory" in refused.json()["detail"]
    image = (
        api.app.state.settings.datasets_dir / "templates/generated/connect_samples/memo_policy.png"
    ).read_bytes()
    drafted = await api.client.post(
        f"{V1}/workspaces/new_one/ingest", files={"file": ("memo.png", image, "image/png")}
    )
    assert drafted.status_code == 503 and "Token Factory" in drafted.json()["detail"]


async def test_the_preemption_drill_reports_measured_recovery(
    api: Api, templates: list[SeedTemplate]
) -> None:
    for slug in (FINTECH, FINOPS):
        rows = template(templates, slug).stream[:2]
        await api.client.post(f"{V1}/workspaces/{slug}/score", json={"rows": rows})
    queue = api.app.state.streams.subscribe(FINTECH)
    drill = (await api.client.post(f"{V1}/finops/simulate-preemption")).json()
    assert drill["zero_loss"] is True and drill["tier"] == "primary"
    assert (drill["bundles_restored"], drill["anchors_restored"]) == (2, 64)
    # Timed end to end, so it is a little more than its parts; each is rounded to a hundredth.
    assert drill["recovery_ms"] >= drill["flush_ms"] + drill["restore_ms"] + drill["refit_ms"] - 0.05
    assert queue.get_nowait() == ("spot_failover_recovered", drill)
    after = await api.client.post(
        f"{V1}/workspaces/{FINTECH}/score", json={"rows": template(templates, FINTECH).stream[:2]}
    )
    assert after.status_code == 200


async def test_evidence_images_are_served_and_templates_are_not(api: Api) -> None:
    async with api.app.state.sessions() as session:
        name = await session.scalar(
            select(WorkspaceRow.evidence_image).where(WorkspaceRow.evidence_image.is_not(None))
        )
    image = await api.client.get(f"{V1}/assets/{name}")
    assert image.status_code == 200 and image.content.startswith(b"\x89PNG")
    assert (await api.client.get(f"{V1}/assets/connect_samples/memo_policy.png")).status_code == 200
    for path in (
        "evidence/../fintech_checkout.json",
        "fintech_checkout.json",
        "evidence/%2e%2e/manifest.json",
    ):
        assert (await api.client.get(f"{V1}/assets/{path}")).status_code == 404


def upload(frame: pd.DataFrame, config: dict) -> dict:
    return {
        "files": {"file": ("orders.csv", frame.to_csv(index=False).encode(), "text/csv")},
        "data": {"config": json.dumps(config)},
    }


def custom_rows(count: int = 120) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "ticket_id": [f"T-{number:04d}" for number in range(count)],
            "contact": [f"user{number}@example.com" for number in range(count)],
            "amount_usd": [50.0 + (number * 37) % 400 for number in range(count)],
            "channel": ["chat" if number % 2 else "phone" for number in range(count)],
            "priority_queue": ["standard" if number % 4 else "express" for number in range(count)],
            "outcome": [
                None if number >= 90 else ("escalate" if (number * 37) % 400 > 250 else "resolve")
                for number in range(count)
            ],
        }
    )


CUSTOM = {
    "slug": "support_desk",
    "name": "Support desk",
    "target_column": "outcome",
    "value_at_risk_column": "amount_usd",
    "natural_language_policy": "Escalate when amount_usd exceeds 300.",
    "class_descriptions": {"resolve": "Closed by the first agent", "escalate": "Needs a senior agent"},
    "safe_classes": ["resolve"],
    "controllable_levers": [
        {
            "column": "priority_queue",
            "options": [
                {"value": "standard", "direct_cost_usd": 0, "friction_rate": 0},
                {
                    "value": "express",
                    "direct_cost_usd": 4,
                    "friction_rate": 0,
                    "constraint_expr": "channel == 'chat'",
                },
            ],
        }
    ],
}


async def test_an_uploaded_table_becomes_a_scoring_workspace(api: Api) -> None:
    frame = custom_rows()
    profiled = await api.client.post(
        f"{V1}/workspaces/support_desk/ingest",
        files={"file": ("orders.csv", frame.to_csv(index=False).encode(), "text/csv")},
    )
    assert profiled.status_code == 200, profiled.text
    profile = profiled.json()
    kinds = {
        column["name"]: (column["kind"], column["pii_masked"])
        for column in profile["schema_profile"]["columns"]
    }
    assert kinds["contact"] == ("categorical", True) or kinds["contact"][1] is True
    assert kinds["ticket_id"][0] == "id" and kinds["amount_usd"][0] == "numeric"
    assert {"channel", "priority_queue"} <= set(profile["lever_candidates"])
    assert profile["kind"] == "table" and len(profile["sample_rows"]) == 5
    assert "@example.com" not in json.dumps(profile["sample_rows"])

    created = await api.client.post(f"{V1}/workspaces", **upload(frame, CUSTOM))
    assert created.status_code == 201, created.text
    body = created.json()
    assert (body["anchors_created"], body["validation_rows"], body["stream_rows"], body["rows_dropped"]) == (
        32,
        40,
        48,
        0,
    )
    assert body["workspace"]["slug"] == "support_desk" and body["workspace"]["industry_template"] is None

    async with api.app.state.sessions() as session:
        anchors = (await session.scalars(select(AnchorRow).where(AnchorRow.source == "upload"))).all()
        assert {anchor.assigned_label for anchor in anchors} == {"resolve", "escalate"}
        assert "@example.com" not in json.dumps([anchor.row_payload for anchor in anchors])

    scored = await api.client.post(
        f"{V1}/workspaces/support_desk/score",
        json={"rows": json.loads(frame.tail(20).to_json(orient="records"))},
    )
    assert scored.status_code == 200, scored.text
    decisions = scored.json()["decisions"]
    assert decisions[0]["external_row_id"] == "T-0100"
    assert {item["predicted_class"] for item in decisions} <= {"resolve", "escalate"}
    assert "@example.com" not in scored.text

    state = (
        await api.client.post(
            f"{V1}/workspaces/support_desk/stream/control", json={"action": "inject_anomaly_burst"}
        )
    ).json()
    # The 20 scored rows are the last of the stream, so the stream is already used up and a burst adds none.
    assert state == {"running": False, "position": 48, "total": 48, "speed_ms": 900}

    duplicate = await api.client.post(f"{V1}/workspaces", **upload(frame, CUSTOM))
    assert duplicate.status_code == 409 and "already exists" in duplicate.json()["detail"]


async def test_a_workspace_can_be_created_from_json_rows(api: Api) -> None:
    rows = json.loads(custom_rows(40).to_json(orient="records"))
    created = await api.client.post(f"{V1}/workspaces", json=CUSTOM | {"slug": "from_json", "rows": rows})
    assert created.status_code == 201, created.text
    assert created.json()["anchors_created"] == 32


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"database_uri": "postgresql://user:pw@10.0.0.5/prod"}, "Connecting to a database is switched off"),
        ({"target_column": "verdict"}, "target column 'verdict' is not in the data"),
        ({"value_at_risk_column": "channel"}, "must be a numeric column"),
        ({"safe_classes": ["fine"]}, "Every safe answer needs a description."),
        (
            {"class_descriptions": {"yes": "y", "no": "n"}, "safe_classes": ["yes"]},
            "At least 2 rows need a value",
        ),
        ({"slug": "Bad Slug"}, "slug"),
        ({"surprise": True}, "surprise"),
        (
            {
                "controllable_levers": [
                    {
                        "column": "nope",
                        "options": [{"value": 1, "direct_cost_usd": 0, "friction_rate": 0}] * 2,
                    }
                ]
            },
            "Lever column 'nope'",
        ),
    ],
)
async def test_a_bad_workspace_request_says_what_is_wrong(api: Api, change: dict, message: str) -> None:
    response = await api.client.post(f"{V1}/workspaces", **upload(custom_rows(), CUSTOM | change))
    assert response.status_code == 422, response.text
    assert message in json.dumps(response.json()["detail"])
    assert len((await api.client.get(f"{V1}/workspaces")).json()) == 6


async def test_uploads_that_are_not_tables_are_refused(api: Api) -> None:
    path = f"{V1}/workspaces/x/ingest"
    wrong = await api.client.post(path, files={"file": ("notes.txt", b"hello", "text/plain")})
    assert wrong.status_code == 422 and "upload a .csv or .parquet file" in wrong.json()["detail"]
    nameless = await api.client.post(path, data={"other": "x"})
    assert nameless.status_code == 422 and "field named 'file'" in nameless.json()["detail"]
    buffer = io.BytesIO()
    custom_rows(10).to_parquet(buffer)
    parquet = await api.client.post(
        path, files={"file": ("rows.parquet", buffer.getvalue(), "application/octet-stream")}
    )
    assert parquet.status_code == 200 and parquet.json()["schema_profile"]["row_count"] == 10


async def test_the_stream_scores_rows_in_order_and_broadcasts_them(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    streams = api.app.state.streams
    queue = streams.subscribe(FINTECH)
    path = f"{V1}/workspaces/{FINTECH}/stream/control"
    started = (await api.client.post(path, json={"action": "start", "speed_ms": 50})).json()
    assert started["running"] is True

    seen = []
    while len([event for event, _ in seen if event == "decision_created"]) < 3:
        seen.append(await asyncio.wait_for(queue.get(), timeout=10))
    paused = (await api.client.post(path, json={"action": "pause", "speed_ms": 50})).json()
    assert paused["running"] is False and paused["position"] >= 3
    created = [data for event, data in seen if event == "decision_created"]
    assert [item["external_row_id"] for item in created] == [
        row[fintech.id_column] for row in fintech.stream[:3]
    ]
    telemetry = [data for event, data in seen if event == "finops_telemetry"]
    assert (
        telemetry
        and telemetry[0]["engine_used"] == "cpu-dev-fallback"
        and telemetry[0]["gpu_inference_ms"] > 0
    )

    while not queue.empty():
        queue.get_nowait()
    burst = (await api.client.post(path, json={"action": "inject_anomaly_burst", "speed_ms": 50})).json()
    start = fintech.zero_day.stream_start
    assert burst == {"running": False, "position": start + 5, "total": 200, "speed_ms": 50}
    events = [queue.get_nowait() for _ in range(queue.qsize())]
    events = [(event, data) for event, data in events if event != "activity_added"]
    burst_rows = [data["external_row_id"] for event, data in events if event == "decision_created"]
    assert burst_rows == [row[fintech.id_column] for row in fintech.stream[start : start + 5]]
    assert events[-1] == ("stream_status", burst)
    with_evidence = [data for event, data in events if event == "decision_created" and data["evidence_image"]]
    assert len(with_evidence) >= 1

    reset = (await api.client.post(path, json={"action": "reset"})).json()
    assert reset == {"running": False, "position": 0, "total": 200, "speed_ms": 900}
    assert (await api.client.get(f"{V1}/workspaces/{FINTECH}")).json()["recent_decisions"] == []
    assert (
        await api.client.post(f"{V1}/workspaces/nope/stream/control", json={"action": "start"})
    ).status_code == 404


def slow_scoring(api: Api) -> tuple[asyncio.Event, asyncio.Event]:
    """Makes every score wait for `release`; `inside` is set once a score has begun."""
    inside, release = asyncio.Event(), asyncio.Event()
    gpu = api.app.state.gpu
    score = gpu.score

    async def slow(*args, **kwargs):
        inside.set()
        await release.wait()
        return await score(*args, **kwargs)

    gpu.score = slow
    return inside, release


async def stream_ids(api: Api) -> list[str]:
    async with api.app.state.sessions() as session:
        return list(
            await session.scalars(
                select(StreamDecision.external_row_id).order_by(StreamDecision.created_at, StreamDecision.id)
            )
        )


async def test_a_reset_during_a_burst_runs_wholly_after_it(api: Api) -> None:
    streams = api.app.state.streams
    inside, release = slow_scoring(api)
    burst = asyncio.create_task(streams.control(FINTECH, "inject_anomaly_burst", 50))
    await asyncio.wait_for(inside.wait(), timeout=10)
    reset = asyncio.create_task(streams.control(FINTECH, "reset", 50))
    await asyncio.sleep(0.1)
    release.set()
    await asyncio.wait_for(asyncio.gather(burst, reset), timeout=30)

    ids = await stream_ids(api)
    assert len(ids) == len(set(ids))
    assert ids == [] and streams.stream(FINTECH).position == 0


async def test_two_bursts_at_once_score_ten_distinct_consecutive_rows(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    streams = api.app.state.streams
    inside, release = slow_scoring(api)
    bursts = [asyncio.create_task(streams.control(FINTECH, "inject_anomaly_burst", 50)) for _ in range(2)]
    await asyncio.wait_for(inside.wait(), timeout=10)
    release.set()
    await asyncio.wait_for(asyncio.gather(*bursts), timeout=30)

    start = fintech.zero_day.stream_start
    assert await stream_ids(api) == [row[fintech.id_column] for row in fintech.stream[start : start + 10]]
    assert streams.stream(FINTECH).position == start + 10


async def test_a_pause_while_a_row_is_being_scored_leaves_no_half_step(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    streams = api.app.state.streams
    stream = streams.stream(FINTECH)
    inside, release = slow_scoring(api)
    await streams.control(FINTECH, "start", 50)
    await asyncio.wait_for(inside.wait(), timeout=10)
    paused = await asyncio.wait_for(streams.control(FINTECH, "pause", 50), timeout=5)
    release.set()

    assert paused.running is False and stream.running is False and not stream.lock.locked()
    ids = await stream_ids(api)
    assert len(ids) == stream.position  # no decision without an advance, no advance without a decision
    await asyncio.wait_for(streams.control(FINTECH, "inject_anomaly_burst", 50), timeout=30)
    ids = await stream_ids(api)
    start = fintech.zero_day.stream_start
    assert len(ids) == len(set(ids)) and ids[-5:] == [
        row[fintech.id_column] for row in fintech.stream[start : start + 5]
    ]
    assert stream.position == start + 5 and not stream.lock.locked()


async def test_a_reset_while_the_run_is_scoring_ends_empty(api: Api) -> None:
    streams = api.app.state.streams
    stream = streams.stream(FINTECH)
    inside, release = slow_scoring(api)
    await streams.control(FINTECH, "start", 50)
    await asyncio.wait_for(inside.wait(), timeout=10)
    reset = asyncio.create_task(streams.control(FINTECH, "reset", 50))
    await asyncio.sleep(0.1)
    release.set()
    await asyncio.wait_for(reset, timeout=10)

    assert await stream_ids(api) == [] and stream.position == 0
    assert not stream.running and not stream.lock.locked()


async def test_a_stream_stops_at_its_last_row_and_reports_a_lost_worker(api: Api, worker: Worker) -> None:
    streams = api.app.state.streams
    async with api.app.state.sessions() as session:
        # Uploaded, so it has an end: the replay of a demo business goes round again.
        await session.execute(
            update(Workspace).where(Workspace.slug == FINTECH).values(industry_template=None)
        )
        await session.commit()
    queue = streams.subscribe(FINTECH)
    streams.stream(FINTECH).position, streams.stream(FINTECH).restored = 199, True
    await streams.control(FINTECH, "start", 50)
    events = []
    while not events or events[-1][0] != "stream_status" or events[-1][1]["running"]:
        events.append(await asyncio.wait_for(queue.get(), timeout=10))
    assert events[-1][1] == {"running": False, "position": 200, "total": 200, "speed_ms": 50}
    assert sum(event == "decision_created" for event, _ in events) == 1

    streams.stream(FINTECH).position = 0

    def unreachable(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    api.app.state.gpu.tiers[0].http = httpx.AsyncClient(
        transport=httpx.MockTransport(unreachable), base_url="http://primary"
    )

    async def no_pause(_: float) -> None:
        pass

    streams.sleep = no_pause
    await streams.control(FINTECH, "start", 50)
    while events[-1][0] != "stream_error":
        events.append(await asyncio.wait_for(queue.get(), timeout=10))
    assert "The scoring engine does not answer" in events[-1][1]["message"]


async def test_the_arena_runs_its_lanes_and_leaves_the_live_workspace_alone(
    api: Api, worker: Worker, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    rows = fintech.stream[:6]
    before = (await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": rows})).json()[
        "decisions"
    ]
    stored = dict(worker.store.objects.blobs) if hasattr(worker.store.objects, "blobs") else None
    keys_before = worker.store.objects.keys("contexts/")

    response = await api.client.post(
        f"{V1}/workspaces/{FINTECH}/arena/run", json={"anchor_count": 8, "test_rows": 60}
    )
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/event-stream")
    events = sse_events(response.text)
    assert events[-1][0] == "arena_summary", events[-1]
    progress = [data for event, data in events if event == "arena_progress"]
    assert [item["done"] for item in progress if item["lane"] == "rowzero_gpu"] == [25, 50, 60]
    assert [item["done"] for item in progress if item["lane"] == "cold_start_xgboost"] == [25, 50, 60]
    summary = events[-1][1]
    assert (summary["anchor_count"], summary["test_row_count"]) == (8, 60)
    assert summary["zero_day_rows"] == 150 - fintech.zero_day.holdout_start
    lanes = {lane["lane"]: lane for lane in summary["lanes"]}
    assert list(lanes) == ["cold_start_xgboost", "csv_prompt_llm", "rowzero_gpu"]
    assert (
        lanes["csv_prompt_llm"]["status"] == "skipped"
        and "Token Factory" in lanes["csv_prompt_llm"]["detail"]
    )
    assert lanes["csv_prompt_llm"]["macro_f1"] is None
    for name in ("cold_start_xgboost", "rowzero_gpu"):
        lane = lanes[name]
        assert lane["status"] == "completed" and lane["rows"] == 60
        assert 0 <= lane["macro_f1"] <= 1 and 0 <= lane["ece"] <= 1
        assert lane["p95_latency_ms"] > 0 and lane["cost_per_10k_usd"] is None
        assert lane["exposure_caught_usd"] + lane["exposure_missed_usd"] == pytest.approx(
            sum(
                row["cart_total_usd"]
                for row in fintech.holdout[-60:]
                if row[fintech.target_column] not in fintech.safe_classes
            )
        )
        assert lane["net_saved_usd"] <= lane["exposure_caught_usd"]
        assert sum(map(sum, lane["confusion"]["counts"])) == lane["rows"]
    assert lanes["csv_prompt_llm"]["confusion"] is None
    assert "cpu-dev-fallback" in lanes["rowzero_gpu"]["detail"]

    assert worker.store.objects.keys("contexts/") == keys_before, "the arena context is never checkpointed"
    if stored is not None:
        assert dict(worker.store.objects.blobs) == stored
    assert f"arena:{FINTECH}:8" in worker.unpersisted
    after = (await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": rows})).json()[
        "decisions"
    ]
    assert [item["class_probabilities"] for item in after] == [item["class_probabilities"] for item in before]
