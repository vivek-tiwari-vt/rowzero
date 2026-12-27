import importlib.util
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "seed_demo.py"
spec = importlib.util.spec_from_file_location("seed_demo", SCRIPT)
seed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seed)


@pytest.mark.parametrize("skip", [True, False])
def test_cloud_seeding_keeps_the_engine_under_test(monkeypatch, skip: bool) -> None:
    slug = "supply_chain_tariff"
    improved = []
    monkeypatch.setattr(sys, "argv", ["seed_demo", "--skip-arena"] + (["--skip-workshop"] if skip else []))
    monkeypatch.setattr(seed, "call", lambda *_: [{"slug": slug}])
    for name in ("check_health", "clear_the_way", "apply_settings", "fill_rows", "answer_waiting"):
        monkeypatch.setattr(seed, name, lambda *_: None)
    monkeypatch.setattr(seed, "improve", lambda api, slug: improved.append(slug))
    monkeypatch.setattr(seed, "holdings", lambda *_: (slug, 60, 0, 0, 0, 0, 0, 0, 0))
    seed.main()
    assert improved == ([] if skip else [slug])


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


def waiting(count: int) -> list[dict]:
    return [
        {"id": f"d{i:03d}", "created_at": f"{i:03d}", "external_row_id": f"R{i}", "predicted_class": "fraud"}
        for i in range(count)
    ]


ENDINGS = {f"R{i}": ["fraud", "fine", "abuse"][i % 3] for i in range(100)}


@pytest.mark.parametrize("count", [0, 5, 12, 13, 47, 100])
def test_a_person_leaves_five_to_twelve_waiting_and_answers_what_truly_happened(count: int) -> None:
    orders = waiting(count)
    answers = seed.answers_for(orders, ENDINGS, ["fine"], "seed")
    assert answers == seed.answers_for(list(reversed(orders)), ENDINGS, ["fine"], "seed")
    if count <= 5:
        assert answers == []
        return
    assert count - len(answers) == 5 if count <= 12 else 5 <= count - len(answers) <= 12
    corrected = sum(label is not None for *_, label in answers)
    assert corrected >= 3 or count < 47
    assert len({decision for decision, *_ in answers}) == len(answers)
    assert corrected <= 5
    for decision, verb, label in answers:
        ended = ENDINGS[f"R{int(decision[1:])}"]
        assert verb == ("decline" if ended == "fine" else "approve")
        assert label in (None, ended) and label != "fraud"


@pytest.mark.parametrize("count", [6, 8, 12])
def test_a_business_a_person_has_been_to_is_not_answered_again(count: int) -> None:
    assert seed.answers_for(waiting(count), ENDINGS, ["fine"], "seed", answered_before=True) == []


def test_another_seed_answers_other_orders() -> None:
    first, second = (seed.answers_for(waiting(60), ENDINGS, ["fine"], s) for s in ("a", "b"))
    assert first != second


def test_only_budgets_without_a_stored_run_are_left() -> None:
    assert seed.budgets_to_run([4, 8, 16, 32], [{"anchor_count": 8}, {"anchor_count": 32}]) == [4, 16]
    assert seed.budgets_to_run([4, 8], [{"anchor_count": 8}, {"anchor_count": 8}]) == [4]
