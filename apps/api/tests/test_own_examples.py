import random
import time

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from test_own_ways import rows as learnable

from app.services.own_ai import scoring, ways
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
        "9": ["two_answers"],
        "10": ["two_answers"],
    }
    assert found.removed == {"2", "3"}
    assert found.group["3"] == found.group["2"] == "1" and found.group["10"] == "9"
    assert found.group["6"] == "6" and found.rows[1].answer == "delivery"


def test_under_ten_is_refused():
    with pytest.raises(Rejected):
        split(rows(9), "sort", ["refund", "delivery"])


@settings(max_examples=30, deadline=None)
@given(st.integers(10, 400), st.integers(1, 6), st.randoms(use_true_random=False))
def test_split(count, kinds, shuffle):
    labels = [f"a{i}" for i in range(kinds)]
    every = rows(count, labels)
    # A near copy of every fifth row, which must land beside the row it copies.
    every += [Row(f"c{r.id}", r.question + ".", r.answer, "typed") for r in every[::5]]
    parts = split(every, "sort", labels)
    mixed = list(every)
    shuffle.shuffle(mixed)
    assert split(mixed, "sort", labels) == parts
    where = {r.id: name for name in ("learn", "tune", "exam") for r in getattr(parts, name)}
    assert sorted(where) == sorted(r.id for r in every)
    assert all(where[f"c{r.id}"] == where[r.id] for r in every[:count:5])
    assert 1 <= len(parts.exam) <= 240
    if count >= 100:
        assert abs(len(parts.tune) / len(every) - 0.1) < 0.03
    if count >= 100:
        for label in labels:
            whole = sum(r.answer == label for r in every) / len(every)
            share = sum(r.answer == label for r in parts.exam) / len(parts.exam)
            assert abs(whole - share) < 0.06


def test_exam_is_capped_and_written_rows_only_learn():
    every = rows(1500)
    listed = ["refund", "delivery"]
    exam = split(every, "sort", listed).exam
    assert len(exam) == 240
    written = rows(30, source="made_up", start=1500)
    copied = Row("w-copy", exam[0].question, exam[0].answer, "made_up")
    parts = split([*every, *written, copied], "sort", listed)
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


def test_another_spelling_of_an_answer_is_the_listed_one_all_the_way():
    listed = ["Card arrival", "Why"]
    every = [
        Row(r.id, r.question, ("card  ARRIVAL", "why")[r.answer == "delivery"], "hugging_face")
        for r in learnable(100, 1, ("refund", "delivery"))
    ]
    checked = check(every, "sort", listed)
    flags = {flag for found in checked.found.values() for flag in found}
    assert "answer_not_listed" not in flags and {r.answer for r in checked.rows} == set(listed)
    parts = split(every, "sort", listed)
    assert {r.answer for r in parts.learn + parts.tune + parts.exam} == set(listed)
    model = ways.fit(parts.learn, parts.tune, listed)
    truth = {r.id: r.answer for r in parts.exam}
    said = dict(zip(truth, model.answer_many([r.question for r in parts.exam]), strict=True))
    assert said == truth
    assert scoring.macro_f1(truth, said) == 100 and set(scoring.by_answer(truth, said)) == set(listed)


def test_an_answer_off_the_list_never_reaches_the_exam():
    listed = ["refund", "delivery"]
    parts = split(rows(150, ("refund", "delivery", "weather")), "sort", listed)
    assert {r.answer for r in parts.learn + parts.tune + parts.exam} == set(listed)


def test_the_answered_one_of_two_near_written_answers_is_kept():
    question = "How do I return a jacket I bought last week"
    unanswered = Row("1", question, None, "typed")
    answered = Row("2", question + "?", "Send it back within 30 days.", "typed")
    assert check([unanswered, answered], "write", []).removed == set()
    assert check([answered, unanswered], "write", []).removed == {"1"}
    other = Row("3", question + "!", "Post it to us.", "typed")
    assert check([answered, other], "write", []).removed == {"3"}


# 44 distinct letters give 123 patterns of 3 to 5. Changing the tail changes a known number of them, so
# the likeness of two such texts is the share they have in common.
LETTERS = (
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQR".lower()[:26]
    + "\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1"
)


@pytest.mark.parametrize(("tail", "near"), [(3, True), (6, False)])
def test_near_means_nine_tenths_alike(tail, near):
    other = LETTERS[:-tail] + "0123456789"[:tail]
    every = [Row("1", LETTERS, "refund", "typed"), Row("2", other, "refund", "typed")]
    assert (check(every, "sort", ["refund"]).removed == {"2"}) is near


@pytest.mark.parametrize("letters", ["abcdefghijklmnopqrstuvwxyz ", "bdkaeiou "])
def test_two_thousand_long_rows_are_checked_quickly(letters):
    rng = random.Random(1)
    every = [Row(f"r{i}", "".join(rng.choices(letters, k=4000)), "refund", "typed") for i in range(2000)]
    every += [Row("copy", every[7].question[:-1] + "!", "refund", "typed")]
    started = time.perf_counter()
    found = check(every, "sort", ["refund"])
    assert time.perf_counter() - started < 5
    assert found.removed == {"copy"}


@pytest.mark.parametrize("shape", ["one text bent 2,000 ways", "few words after varied rows"])
def test_rows_that_are_all_about_nine_tenths_alike_are_checked_quickly(shape):
    rng = random.Random(2)
    letters = "abcdefghijklmnopqrstuvwxyz "
    if shape == "one text bent 2,000 ways":
        base = "".join(rng.choices(letters, k=4000))
        texts = []
        for _ in range(2000):
            bent = list(base)
            for at in rng.sample(range(4000), 40):
                bent[at] = rng.choice(letters)
            texts.append("".join(bent))
    else:
        texts = ["".join(rng.choices(letters, k=60)) for _ in range(500)]
        texts += [sentence(i, 1000) for i in range(1500)]
    every = [Row(f"r{i}", text, "refund", "typed") for i, text in enumerate(texts)]
    started = time.perf_counter()
    check(every, "sort", ["refund"])
    assert time.perf_counter() - started < 8
