import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "seed_demo.py"
spec = importlib.util.spec_from_file_location("seed_demo", SCRIPT)
seed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seed)


def decision(name: str, status: str = "awaiting_approval", action: bool = True, **extra) -> dict:
    return {
        "id": name,
        "created_at": f"2026-01-01T00:00:{name}",
        "execution_status": status,
        "recommended_action": {"changes": {}} if action else None,
        "predicted_class": "safe",
        "ground_truth_label": None,
    } | extra


def test_sse_lines_become_events_across_blank_lines_and_crlf() -> None:
    lines = [
        "event: arena_progress\r\n",
        'data: {"done": 25}\r\n',
        "\r\n",
        ": ping\r\n",
        "event: arena_summary\n",
        'data: {"run_id": "r"}\n',
        "\n",
    ]
    assert list(seed.parse_sse(lines)) == [
        ("arena_progress", {"done": 25}),
        ("arena_summary", {"run_id": "r"}),
    ]


def test_a_block_without_an_event_name_is_dropped() -> None:
    assert list(seed.parse_sse(['data: {"a": 1}\n', "\n"])) == []


def test_approval_takes_the_newest_waiting_decisions_with_an_action_up_to_six() -> None:
    decisions = [decision(f"{i:02d}") for i in range(10)]
    decisions += [
        decision("50", status="approved"),
        decision("51", action=False),
        decision("52", "shadow_logged"),
    ]
    chosen = [d["id"] for d in seed.decisions_to_approve(decisions, executed=0)]
    assert chosen == ["52", "09", "08", "07", "06", "05"]


def test_approval_is_skipped_once_six_are_executed() -> None:
    assert seed.decisions_to_approve([decision("01")], executed=6) == []
    assert len(seed.decisions_to_approve([decision("01")], executed=5)) == 1


def test_only_budgets_without_a_stored_run_are_left() -> None:
    assert seed.budgets_to_run([4, 8, 16, 32], [{"anchor_count": 8}, {"anchor_count": 32}]) == [4, 16]
    assert seed.budgets_to_run([4, 8], [{"anchor_count": 8}, {"anchor_count": 8}]) == [4]
