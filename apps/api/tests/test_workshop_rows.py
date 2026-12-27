"""Where the workshop's rows come from, what the checks remove, and what made-up rows look like."""

import random
import uuid

import pandas as pd
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from sqlalchemy import select

from app.models.entities import Policy, Workspace, WorkspaceRow
from app.schemas.api import WorkspaceCreate
from app.services.access import SYSTEM
from app.services.workshop import made_up
from app.services.workshop.clean import clean, exam_copy
from app.services.workshop.pool import Pool, Row, collect, key, learnable_columns, prepare
from app.services.workspace_builder import create_workspace
from app.services.workspace_builder import prepare as prepare_upload
from app.services.workspaces import active_policy, get_workspace
from tests.conftest import PII_KEY, Api

KINDS = {"amount": "numeric", "colour": "categorical"}
CLASSES = {"fine": "nothing wrong", "bad": "something wrong"}


def make_pool(
    rows: list[tuple[dict, str | None]], exam: list[tuple[dict, str]] = (), kinds: dict = KINDS
) -> Pool:
    """A pool made of plain dicts, as `collect` would give it."""
    workspace = Workspace(
        slug="made", name="Made", value_at_risk_column="amount", controllable_levers=[], schema_profile={}
    )
    policy = Policy(
        natural_language_rules="",
        target_column="problem",
        regression_column=None,
        class_definitions=CLASSES,
        safe_classes=["fine"],
        risk_threshold=0.45,
    )
    return Pool(
        workspace=workspace,
        policy=policy,
        kinds=dict(kinds),
        descriptions={},
        rows=[Row(values, label, None, "example", str(uuid.uuid4())) for values, label in rows],
        exam=[WorkspaceRow(masked_payload=values, ground_truth_label=label) for values, label in exam],
        bundle=None,
    )


def never(values: dict, answer: object) -> bool:
    return False


def separable(count: int, seed: int = 0) -> list[tuple[dict, str]]:
    """Two problems that do not overlap: small red amounts are fine, large blue ones are bad."""
    rng = random.Random(seed)
    rows = []
    for i in range(count):
        bad = i % 2
        rows.append(
            (
                {"amount": rng.randint(0, 40) + 1000 * bad + i / 1000, "colour": "blue" if bad else "red"},
                "bad" if bad else "fine",
            )
        )
    return rows


cells = st.fixed_dictionaries(
    {"amount": st.sampled_from([1, 1.0, "1", 2.5, 7, 40, None]), "colour": st.sampled_from("abc")}
)
labelled = st.tuples(cells, st.sampled_from([*CLASSES, None]))


@settings(max_examples=40, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(
    rows=st.lists(labelled, max_size=30),
    exam=st.lists(st.tuples(cells, st.sampled_from(list(CLASSES))), min_size=1, max_size=8),
    data=st.data(),
)
def test_no_exam_row_or_copy_of_one_ever_reaches_training(rows, exam, data) -> None:
    planted = [
        (dict(values), data.draw(st.sampled_from(list(CLASSES))))
        for values, _ in data.draw(st.lists(st.sampled_from(exam), min_size=1, max_size=4))
    ]
    task = prepare(make_pool(rows + planted, exam), "problem", "problem")
    kept, answers, findings = clean(task)
    forbidden = {key(values, KINDS) for values, _ in exam}
    assert not {key(row.values, KINDS) for row in kept} & forbidden
    real = [row.values for row in kept]
    more, _ = made_up.make(task.kinds, real, answers, False, exam_copy(task))
    assert not {key(row, KINDS) for row in more} & forbidden
    assert sum(f.rows for f in findings if f.action == "removed") == len(task.rows) - len(kept)


numbers = st.one_of(st.none(), st.integers(-50, 50), st.floats(-1e3, 1e3, allow_nan=False))


@settings(max_examples=40, deadline=None)
@given(
    rows=st.lists(
        st.tuples(
            st.fixed_dictionaries({"amount": numbers, "colour": st.sampled_from("abcd")}),
            st.sampled_from(list(CLASSES)),
        ),
        min_size=2,
        max_size=25,
    )
)
def test_made_up_rows_stay_inside_their_problem_and_repeat_with_the_seed(rows) -> None:
    values, answers = [r for r, _ in rows], [a for _, a in rows]
    more, their = made_up.make(KINDS, values, answers, False, never)
    assert (more, their) == made_up.make(KINDS, values, answers, False, never)
    generated = {key(row, KINDS) for row in more}
    assert len(generated) == len(more)
    assert generated.isdisjoint(key(row, KINDS) for row in values)
    for row, problem in zip(more, their, strict=True):
        real = [r for r, a in rows if a == problem]
        known = [r["amount"] for r in real if r["amount"] is not None]
        if row["amount"] is not None:
            assert min(known) <= row["amount"] <= max(known)
        assert row["colour"] in {r["colour"] for r in real}


def test_made_up_amounts_come_with_amounts_from_the_real_range() -> None:
    values = [{"amount": i / 10, "colour": "a"} for i in range(30)]
    more, amounts = made_up.make(KINDS, values, [2.0 * i for i in range(30)], True, never)
    assert more and all(0 <= a <= 58 for a in amounts)


def test_exhausted_integer_range_only_generates_copies_for_old_recipes() -> None:
    values = [{"amount": i, "colour": "a"} for i in range(30)]
    amounts = [2.0 * i for i in range(30)]
    assert made_up.make(KINDS, values, amounts, True, never) == ([], [])
    original, _ = made_up.make(KINDS, values, amounts, True, never, distinct=False)
    assert len(original) == 30 and all(row in values for row in original)


def test_a_planted_wrong_answer_is_flagged_and_a_planted_copy_removed() -> None:
    rows = separable(60)
    wrong = ({"amount": 13.5, "colour": "red"}, "bad")
    copy = (dict(rows[4][0]), rows[4][1])
    near = ({"amount": rows[6][0]["amount"] + 0.0001, "colour": rows[6][0]["colour"]}, rows[6][1])
    task = prepare(make_pool([*rows, wrong, copy, near]), "problem", "problem")
    kept, answers, findings = clean(task)
    by_check = {f.check: f for f in findings}
    assert by_check["exact_copy"].rows == 1 and len(kept) == 62
    assert any(
        e.row["amount"] == 13.5 and e.suggestion == "fine" for e in by_check["doubtful_answer"].examples
    )
    assert "near_copy" in by_check
    assert all(set(e.row) == set(KINDS) for f in findings for e in f.examples)


def test_a_far_out_number_is_flagged_and_kept() -> None:
    rows = [*separable(40), ({"amount": 1e9, "colour": "blue"}, "bad")]
    kept, _, findings = clean(prepare(make_pool(rows), "problem", "problem"))
    [far] = [f for f in findings if f.check == "far_out_number"]
    assert far.action == "flagged" and far.examples[0].column == "amount" and len(kept) == 41


async def pool_of(api: Api, slug: str) -> Pool:
    async with api.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, SYSTEM)
        return await collect(session, workspace, await active_policy(session, workspace))


async def test_collect_takes_outcomes_once_the_stream_has_shown_them(api: Api) -> None:
    slug = "fintech_checkout"
    before = await pool_of(api, slug)
    assert len(before.rows) == 72 and len(before.exam) == 150
    assert {r.origin for r in before.rows} == {"example", "known_outcome"}

    first = await api.app.state.streams.step(slug)
    await api.app.state.streams.step(slug)
    async with api.app.state.sessions() as session:
        truth = await session.scalar(
            select(WorkspaceRow.ground_truth_label).where(
                WorkspaceRow.external_row_id == first.external_row_id, WorkspaceRow.split == "stream"
            )
        )
    assert len((await pool_of(api, slug)).rows) == 74

    # A person who disagrees with the table: the table's answer for this order must not come back.
    said = next(name for name in before.policy.class_definitions if name != truth)
    response = await api.client.post(f"/api/v1/decisions/{first.id}/feedback", json={"corrected_label": said})
    assert response.status_code == 200, response.text
    after = await pool_of(api, slug)
    assert len(after.rows) == 74
    assert [r.origin for r in after.rows].count("correction") == 1
    assert not {r.source_id for r in after.rows} & {str(r.id) for r in after.exam}
    assert {"account_tier", "cart_total_usd"} <= set(learnable_columns(after))
    assert "analyst_context_note" not in learnable_columns(after)

    reset = await api.client.post(f"/api/v1/workspaces/{slug}/stream/control", json={"action": "reset"})
    assert reset.status_code == 200, reset.text
    assert (await api.app.state.streams.step(slug)).external_row_id == first.external_row_id
    replayed = await pool_of(api, slug)
    [correction] = [r for r in replayed.rows if r.origin == "correction"]
    same = [
        r for r in replayed.rows if key(r.values, replayed.kinds) == key(correction.values, replayed.kinds)
    ]
    assert [(r.origin, r.label) for r in same] == [("correction", said)]


async def test_the_newest_fifth_of_the_orders_is_kept_for_the_trial(api: Api) -> None:
    slug = "clinical_readmission"
    without = len((await pool_of(api, slug)).rows)
    shown = [(await api.app.state.streams.step(slug)).external_row_id for _ in range(10)]
    async with api.app.state.sessions() as session:
        stream = await session.execute(
            select(WorkspaceRow.id, WorkspaceRow.external_row_id).where(WorkspaceRow.split == "stream")
        )
        order_of = {str(row_id): external_id for row_id, external_id in stream}
    pool = await pool_of(api, slug)
    assert len(pool.rows) == without + 8
    assert {order_of[r.source_id] for r in pool.rows if r.source_id in order_of} == set(shown[:8])


def test_the_report_tells_identical_rows_from_clearly_different_ones() -> None:
    real = [{"amount": i, "colour": "ab"[i % 2]} for i in range(30)]
    same = made_up.report(KINDS, real, real, 50.0, 60.0, True)
    assert (same.rows, same.exact_copies, same.used) == (30, 30, True)
    assert same.pair_match == 1 and [c.match for c in same.columns] == [1, 1] and same.told_apart <= 0.6
    assert (same.score_without, same.score_with) == (50.0, 60.0)

    other = [{"amount": 1000 + i, "colour": "c"} for i in range(30)]
    far = made_up.report(KINDS, real, other, 60.0, 50.0, False)
    assert (far.rows, far.exact_copies, far.used) == (30, 0, False)
    assert far.pair_match == 0 and [c.match for c in far.columns] == [0, 0] and far.told_apart > 0.95


def test_room_for_made_up_rows_is_shared_evenly_between_the_problems() -> None:
    answers = ["fine", "bad"] * 190
    values = [{"amount": i / 10, "colour": "a"} for i in range(380)]
    most = made_up.most_per_problem(answers, numeric=False)
    _, theirs = made_up.make(KINDS, values, answers, False, never, most)
    assert (theirs.count("fine"), theirs.count("bad")) == (10, 10)
    assert made_up.most_per_problem(["fine", "bad"] * 200, numeric=False) == 0
    assert made_up.make(KINDS, values, answers, False, never, 0) == ([], [])


async def test_an_upload_keeps_the_amounts_for_the_workshop_and_out_of_the_rows(api: Api) -> None:
    frame = pd.DataFrame([{"size": i, "delay": i / 2, "problem": ["fine", "bad"][i % 2]} for i in range(90)])
    config = WorkspaceCreate(
        name="Parcels",
        slug="parcels",
        target_column="problem",
        value_at_risk_column="size",
        regression_column="delay",
        class_descriptions=CLASSES,
        safe_classes=["fine"],
        natural_language_policy="Check late parcels.",
    )
    async with api.app.state.sessions() as session:
        await create_workspace(session, config, prepare_upload(config, frame, PII_KEY, False), SYSTEM)
        await session.commit()
    pool = await pool_of(api, "parcels")
    task = prepare(pool, "amount", "delay")
    assert "delay" not in task.kinds and None not in task.exam_answers
    assert task.exam_answers == [row.masked_payload["size"] / 2 for row in pool.exam]
