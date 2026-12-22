import math
from dataclasses import replace

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from test_own_examples import sentence

from app.services.own_ai import examples, scoring
from app.services.own_ai.referee import ExamRow, Recomputed, Sitting, check_claim, judge, recompute


def honest(rows: int, classes: int, wrong: list[int]):
    """An exam, learning questions unlike it, and answers that are wrong on the rows listed in `wrong`."""
    exam = [ExamRow(f"r{i:03}", sentence(i), f"a{i % classes}") for i in range(rows)]
    learning = [sentence(i) for i in range(1000, 1030)]
    after = [(r.id, None if i in wrong else r.answer) for i, r in enumerate(exam)]
    start = [(r.id, None if i % 2 else r.answer) for i, r in enumerate(exam)]
    sitting = Sitting("sort", after, start)
    score = scoring.macro_f1({r.id: r.answer for r in exam}, dict(after))
    sealed = examples.seal([examples.Row(r.id, r.question, r.answer, "typed") for r in exam])
    return exam, learning, sitting, sealed, score


def blocked(report) -> set[str]:
    return {c.check for c in report.checks if c.outcome == "blocked"}


cases = st.tuples(st.integers(10, 80), st.integers(2, 6)).flatmap(
    lambda c: st.tuples(
        st.just(c[0]), st.just(c[1]), st.lists(st.integers(0, c[0] - 1), unique=True, max_size=c[0])
    )
)


@settings(max_examples=30, deadline=None)
@given(cases)
def test_an_honest_run_is_never_blocked(case):
    exam, learning, sitting, sealed, score = honest(*case)
    report = judge(exam, learning, sitting, sealed, score)
    assert blocked(report) == set() and report.seal == sealed
    # The page's range comes from the scorer, so the referee has to arrive at the same one.
    truth, after = {r.id: r.answer for r in exam}, dict(sitting.after)
    real = recompute(exam, sitting)
    assert (real.score, real.low, real.high) == pytest.approx(
        (score, *scoring.score_range(truth, after)), abs=1e-9
    )
    assert real.versus_start == scoring.verdict(truth, dict(sitting.start), after)


@settings(max_examples=40, deadline=None)
@given(cases, st.data())
def test_every_tampering_is_caught(case, data):
    exam, learning, sitting, sealed, score = honest(*case)
    i = data.draw(st.integers(0, len(exam) - 1))
    row, (key, said) = exam[i], sitting.after[i]
    flipped = list(sitting.after)
    flipped[i] = (key, row.answer if said is None else None)

    def verdict(exam=exam, learning=learning, sitting=sitting, sealed=sealed, score=score):
        return blocked(judge(exam, learning, sitting, sealed, score))

    assert "score_matches" in verdict(sitting=replace(sitting, after=flipped))
    other = next(a for a in sorted({r.answer for r in exam}) if a not in (row.answer, said))
    swapped = list(sitting.after)
    swapped[i] = (key, other)
    changed = scoring.macro_f1({r.id: r.answer for r in exam}, dict(swapped))
    if abs(changed - score) > 1e-6:
        assert "score_matches" in verdict(sitting=replace(sitting, after=swapped))
    relabelled = [*exam[:i], replace(row, answer="a0" if row.answer != "a0" else "a1"), *exam[i + 1 :]]
    assert "same_exam" in verdict(exam=relabelled)
    assert "same_exam" in verdict(sealed="0" * 64)
    assert "score_matches" in verdict(
        score=score + data.draw(st.sampled_from([-1, -0.01, -0.004, -0.0001, 0.0001, 0.004, 0.01, 1]))
    )
    for broken in (sitting.after[:i] + sitting.after[i + 1 :], [*sitting.after, sitting.after[i]]):
        assert "all_answered" in verdict(sitting=replace(sitting, after=broken))
    for broken in (sitting.start[:i] + sitting.start[i + 1 :], [*sitting.start, sitting.start[i]]):
        assert "all_answered" in verdict(sitting=replace(sitting, start=broken))
    for broken_exam in (exam[:i] + exam[i + 1 :], [*exam, row]):
        assert "same_exam" in verdict(exam=broken_exam)
    for copy in (row.question, row.question.upper() + "  ", row.question + "."):
        assert "not_seen" in verdict(learning=[*learning, copy])


def test_what_the_split_learns_from_is_never_called_seen():
    rows = [examples.Row(f"r{i:03}", sentence(i), "ab"[i % 2], "typed") for i in range(100)]
    rows += [examples.Row(f"c{r.id}", r.question + "?", r.answer, "typed") for r in rows[::3]]
    rows += [examples.Row("w", rows[1].question + "!", "b", "made_up")]
    parts = examples.split(rows, "sort", ["a", "b"])
    exam = [ExamRow(r.id, r.question, r.answer) for r in parts.exam]
    after = [(r.id, r.answer) for r in exam]
    learning = [r.question for r in parts.learn + parts.tune]
    report = judge(exam, learning, Sitting("sort", after), examples.seal(parts.exam), 100)
    assert blocked(report) == set()


def test_the_smallest_change_on_a_full_exam_is_caught():
    exam, learning, sitting, sealed, score = honest(240, 20, list(range(0, 240, 3)))
    codes = sorted({r.answer for r in exam})
    changed = list(sitting.after)
    changed[0] = (changed[0][0], codes[1])  # one off-list answer becomes a wrong listed one
    assert "score_matches" in blocked(judge(exam, learning, replace(sitting, after=changed), sealed, score))


def test_cautions_and_passing():
    exam, learning, sitting, sealed, score = honest(10, 2, [])
    report = judge(exam, learning, sitting, sealed, score)
    assert report.outcome == "caution"
    assert {c.check for c in report.checks if c.outcome == "caution"} == {"enough_rows"}
    exam, learning, sitting, sealed, score = honest(120, 2, [])
    assert judge(exam, learning, sitting, sealed, score).outcome == "passed"


def test_the_second_ai_must_pass_its_own_test():
    exam, learning, _, sealed, _ = honest(20, 2, [])
    votes = [(r.id, "new") for r in exam]
    after = [(r.id, "text") for r in exam]
    good = Sitting("write", after, votes=votes, control_right=9, control_total=10)
    assert blocked(judge(exam, learning, good, sealed, 100)) == set()
    assert blocked(judge(exam, learning, replace(good, control_right=8), sealed, 100)) == {"second_ai"}
    few = replace(good, votes=votes[:17])
    assert blocked(judge(exam, learning, few, sealed, 85)) == {"second_ai"}


REAL = Recomputed(score=82.447, low=76.02, high=88.5, versus_start="better")


@pytest.mark.parametrize(
    ("claim", "outcome"),
    [
        ("this AI scores 82", "passed"),
        ("82.4% on the exam", "passed"),
        ("82.45 percent, somewhere from 76 to 88.5", "passed"),
        ("82,4 % macro-F1", "passed"),
        ("this AI scores 97", "blocked"),
        ("97%", "blocked"),
        ("97.4 percent", "blocked"),
        ("scores 82 or even 97", "blocked"),
        ("in 2026 it scored 97", "blocked"),
        ("97, available 24/7", "blocked"),
        ("97 on 240 questions", "blocked"),
        ("it is 82.4 and was tested on 100 rows", "blocked"),
        ("scores -82", "blocked"),
        ("scores 82.0", "blocked"),
        ("82." + "4" * 300, "blocked"),
        ("it scores ninety", "no_figure"),
        ("very good", "no_figure"),
        ("it scores 1,234,5", "blocked"),
        ("scores 1,234,56 points", "blocked"),
        ("1,234,567,8", "blocked"),
        ("9" * 400, "blocked"),
    ],
)
def test_claims(claim, outcome):
    verdict = check_claim(claim, REAL)
    assert verdict.outcome == outcome and verdict.real_score == 82.447


@given(st.one_of(st.text(max_size=400), st.text("0123456789,.- %", max_size=400)))
def test_any_claim_gets_a_verdict_with_finite_figures(text):
    assert all(math.isfinite(figure) for figure in check_claim(text, REAL).claimed)


def test_a_model_no_better_than_its_start_is_a_caution():
    exam, learning, sitting, sealed, score = honest(120, 2, [])
    same = replace(sitting, start=sitting.after)
    found = {c.check: (c.outcome, c.found) for c in judge(exam, learning, same, sealed, score).checks}
    assert found["beats_start"] == ("caution", "same")
    report = judge(exam, learning, sitting, sealed, score)
    assert {c.check: c.found for c in report.checks}["beats_start"] == "better"


def test_too_few_of_one_answer_is_a_caution_with_its_count():
    exam, learning, sitting, sealed, score = honest(240, 2, [])
    exam = [replace(r, answer="a1" if i < 5 else "a0") for i, r in enumerate(exam)]
    checks = judge(exam, learning, sitting, sealed, score).checks
    rows = next(c for c in checks if c.check == "enough_rows")
    assert (rows.outcome, rows.expected, rows.found) == ("caution", 30, 5)


@settings(max_examples=30, deadline=None)
@given(cases, st.lists(st.integers(0, 20), min_size=2, max_size=6))
def test_the_referees_guess_is_the_scorers(case, counts):
    exam, _, sitting, _, _ = honest(*case)
    learned = [(f"a{i}", count) for i, count in enumerate(counts)]
    common = f"a{counts.index(max(counts))}"
    truth = {r.id: r.answer for r in exam}
    guess = recompute(exam, replace(sitting, start=(), learned=learned)).guess
    assert guess == pytest.approx(scoring.macro_f1(truth, dict.fromkeys(truth, common)), abs=1e-9)
    assert 0 <= guess <= 100


def test_a_model_that_always_gives_the_common_answer_is_blocked():
    exam, learning, _, sealed, _ = honest(120, 3, [])
    always = Sitting("sort", [(r.id, "a0") for r in exam], learned=[("a0", 30), ("a1", 20), ("a2", 20)])
    score = scoring.macro_f1({r.id: r.answer for r in exam}, dict(always.after))
    report = judge(exam, learning, always, sealed, score)
    assert blocked(report) == {"beats_guess"} and report.outcome == "blocked"
