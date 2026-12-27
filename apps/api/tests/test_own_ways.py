import json
import random

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.services.own_ai import portable, ways
from app.services.own_ai.examples import Row
from app.services.workspaces import Rejected

TOPICS = {
    "refund": "money back refund charged returned payment",
    "delivery": "parcel courier arrive late tracking shipping",
    "account": "password login email profile locked sign",
}


def rows(count: int, seed: int, labels=tuple(TOPICS)) -> list[Row]:
    rng = random.Random(seed)
    return [
        Row(f"{seed}-{i}", " ".join(rng.choices(TOPICS[label].split(), k=5)), label, "typed")
        for i, label in ((i, labels[i % len(labels)]) for i in range(count))
    ]


@pytest.mark.parametrize("labels", [("refund", "delivery"), tuple(TOPICS)])
def test_learns_and_survives_storing(labels):
    model = ways.fit(rows(90, 1, labels), rows(30, 2, labels), [*TOPICS])
    exam = rows(30, 3, labels)
    questions = [r.question for r in exam]
    assert model.answer_many(questions) == [r.answer for r in exam]
    again = ways.load(model.dump())
    assert again.chances_many(questions) == model.chances_many(questions)
    best, chances, is_clear = again.answer("my parcel is late, tracking says courier")
    assert best == "delivery" and is_clear and sum(chances.values()) == pytest.approx(1)
    assert set(chances) == set(TOPICS)


def test_what_cannot_be_learned_or_read_is_rejected():
    with pytest.raises(Rejected):
        ways.fit(rows(20, 1, ("refund",)), [], [*TOPICS])
    stored = json.loads(ways.fit(rows(30, 1), [], [*TOPICS]).dump())
    for broken in ("not json", "[]", json.dumps(stored | {"bias": [0.0]})):
        with pytest.raises(Rejected):
            ways.load(broken)


def test_reading_an_answer():
    answers = ["refund", "Not delivered.", "other"]
    assert ways.read_answer('  "Refund."\n', answers) == "refund"
    assert ways.read_answer("\u201cnot delivered\u201d", answers) == "Not delivered."
    for unsure in ("I think refund", "refund or other", "", "refunds"):
        assert ways.read_answer(unsure, answers) is None


@given(st.text(max_size=60))
def test_an_answer_is_only_ever_a_listed_one(text):
    assert ways.read_answer(text, ["refund", "other"]) in ("refund", "other", None)


def test_the_instructions_list_the_answers():
    prompt = ways.recipe_prompt("sort", "Sort messages", ["refund", "other"], rows(1, 1))
    assert "- refund\n- other" in prompt and "Examples:\nQuestion:" in prompt
    assert "- " not in ways.recipe_prompt("write", "Answer in our tone", [])


def test_single_characters_are_words_and_no_words_is_refused():
    ratings = [Row(f"r{i}", "51"[i % 2], ["good", "bad"][i % 2], "typed") for i in range(12)]
    model = ways.fit(ratings, [], ["good", "bad"])
    assert model.answer_many(["5", "1"]) == ["good", "bad"]
    assert ways.load(model.dump()).chances_many(["5"]) == model.chances_many(["5"])
    thumbs = [
        Row(r.id, {"5": "\U0001f44d", "1": "\U0001f44e"}[r.question], r.answer, "typed") for r in ratings
    ]
    with pytest.raises(Rejected):
        ways.fit(thumbs, [], ["good", "bad"])


def test_unknown_words_are_not_called_clear():
    model = ways.fit(rows(90, 1), rows(30, 2), [*TOPICS])
    assert model.margin > 0
    assert model.answer("zzzz qqqq")[2] is False


@pytest.mark.parametrize("labels", [("refund", "delivery"), tuple(TOPICS)])
def test_download_matches_runtime_on_tune_boundary_and_unseen_text(tmp_path, labels):
    tune = rows(30, 2, labels)
    model = ways.fit(rows(90, 1, labels), tune, labels)
    weights = tmp_path / "model.json"
    weights.write_text(model.dump(), encoding="utf-8")
    downloaded = portable.Sorter(weights)
    for question in [r.question for r in tune] + ["a", "8", "pay  now", "茶", "📦", "¿Pago?", "मदद"]:
        label, scores, clear = model.answer(question)
        result = downloaded.predict(question)
        assert result["label"] == label
        assert result["scores"] == pytest.approx(scores, abs=1e-12)
        assert result["review"] is (not clear)
    assert portable.clear_lead(0.03362538004675153, 0.03362538004675164)
    assert not portable.clear_lead(0.03362, 0.033625)
