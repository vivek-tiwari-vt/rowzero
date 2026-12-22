import random
import time

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.services.own_ai.examples import Row, check, screen_written, scrubbed, seal, split
from app.services.workspaces import Rejected

WORDS = [f"{a}{b}{c}" for a in "bdfgklm" for b in "aeiou" for c in "nprstxz"]


def sentence(seed: int, words: int = 12) -> str:
    return " ".join(random.Random(seed).choices(WORDS, k=words))


def rows(count: int, labels=("refund", "delivery"), source="typed", start=0) -> list[Row]:
    return [
        Row(f"r{i:05}", sentence(i), labels[i % len(labels)], source) for i in range(start, start + count)
    ]


def test_every_check():
    found = check(
        [
            Row("1", "Where is my parcel today please", "delivery", "typed"),
            Row("2", "where is  my parcel today PLEASE", "Delivery", "typed"),
            Row("3", "Where is my parcel today please?", "delivery", "typed"),
            Row("4", "I want my money back now", "refund", "typed"),
            Row("5", "I want my money back now", "delivery", "typed"),
            Row("6", "Something without an answer", None, "typed"),
            Row("7", "An answer nobody listed", "weather", "typed"),
            Row("8", "x" * 4001, "refund", "typed"),
            Row("9", "Please turn the sound on for me", "refund", "typed"),
            Row("10", "Please turn the sound on for me.", "delivery", "typed"),
        ],
        "sort",
        ["refund", "delivery"],
    )
    assert found.found == {
        "2": ["exact_copy"],
        "3": ["near_copy"],
        "4": ["two_answers"],
        "5": ["two_answers"],
        "6": ["no_answer"],
        "7": ["answer_not_listed"],
        "8": ["too_long"],
    }
    assert found.removed == {"2", "3"}


def test_under_ten_is_refused():
    with pytest.raises(Rejected):
        split(rows(9), "sort")


@settings(max_examples=30, deadline=None)
@given(st.integers(10, 400), st.integers(1, 6), st.randoms(use_true_random=False))
def test_split(count, kinds, shuffle):
    labels = [f"a{i}" for i in range(kinds)]
    every = rows(count, labels)
    # A near copy of every fifth row, which must land beside the row it copies.
    every += [Row(f"c{r.id}", r.question + ".", r.answer, "typed") for r in every[::5]]
    parts = split(every, "sort")
    mixed = list(every)
    shuffle.shuffle(mixed)
    assert split(mixed, "sort") == parts
    where = {r.id: name for name in ("learn", "tune", "exam") for r in getattr(parts, name)}
    assert sorted(where) == sorted(r.id for r in every)
    assert all(where[f"c{r.id}"] == where[r.id] for r in every[:count:5])
    assert 1 <= len(parts.exam) <= 240
    if count >= 100:
        for label in labels:
            whole = sum(r.answer == label for r in every) / len(every)
            share = sum(r.answer == label for r in parts.exam) / len(parts.exam)
            assert abs(whole - share) < 0.06


def test_exam_is_capped_and_written_rows_only_learn():
    every = rows(1500)
    exam = split(every, "sort").exam
    assert len(exam) == 240
    written = rows(30, source="made_up", start=1500)
    copied = Row("w-copy", exam[0].question, exam[0].answer, "made_up")
    parts = split([*every, *written, copied], "sort")
    assert parts.exam == exam and not any(r.source == "made_up" for r in parts.tune)
    assert {r.id for r in written} <= {r.id for r in parts.learn}
    assert copied not in parts.learn


def test_the_seal():
    a, b = Row("1", "ab", "c", "typed"), Row("2", "d", "e", "typed")
    assert seal([a, b]) == seal([b, a])
    assert seal([a, b]) != seal([Row("1", "a", "bc", "typed"), b])
    assert seal([a, b]) != seal([a])


def test_screen_written():
    exam, learn = rows(3), rows(3, start=10)
    fresh = Row("n1", sentence(100), "refund", "made_up")
    new = [
        fresh,
        Row("n2", exam[0].question + "!", "refund", "made_up"),
        Row("n3", learn[0].question, "refund", "made_up"),
        Row("n4", fresh.question + ".", "refund", "made_up"),
        Row("n5", sentence(101), None, "made_up"),
    ]
    kept, reasons = screen_written(new, learn, exam)
    assert kept == [fresh]
    assert reasons == {"near_exam": 1, "near_learn": 1, "near_another": 1, "no_answer": 1}


def test_personal_details_are_replaced():
    row = Row("1", "Write to jo@example.com", "Sent to jo@example.com", "typed")
    clean = scrubbed([row], b"key")[0]
    assert "jo@" not in clean.question + clean.answer


def test_two_thousand_rows_are_checked_quickly():
    every = [Row(f"r{i}", sentence(i, 40), "refund", "typed") for i in range(2000)]
    started = time.perf_counter()
    check(every, "sort", ["refund"])
    assert time.perf_counter() - started < 5
