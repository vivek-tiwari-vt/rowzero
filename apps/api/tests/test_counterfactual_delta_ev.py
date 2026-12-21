import operator

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.schemas.api import RescueAction
from app.schemas.profile import ControllableLever
from app.schemas.seed import SeedTemplate
from app.services.counterfactual import (
    MAX_CANDIDATES,
    ConstraintError,
    candidates,
    constraint_columns,
    constraint_holds,
    priced,
    rank,
)


def template(templates: list[SeedTemplate], slug: str) -> SeedTemplate:
    return next(item for item in templates if item.slug == slug)


def action(cost: float, friction: float = 0.0, **changes) -> RescueAction:
    return RescueAction(changes=changes, direct_cost_usd=cost, friction_rate=friction)


def test_delta_ev_is_gain_times_value_minus_total_cost() -> None:
    result = priced(
        action(12.0, friction=0.02, hold=60), p_safe_before=0.30, p_safe_after=0.75, value_at_risk=400.0
    )
    assert result.delta_p_safe == pytest.approx(0.45)
    assert result.total_cost_usd == pytest.approx(12.0 + 0.02 * 400.0)
    assert result.delta_ev_usd == pytest.approx(0.45 * 400.0 - 20.0)
    assert result.p_safe_after == 0.75


def test_only_actions_that_pay_for_themselves_are_kept_best_first_three_at_most() -> None:
    scored = [
        priced(action(5.0, a=1), 0.2, 0.9, 100.0),
        priced(action(80.0, a=2), 0.2, 0.9, 100.0),
        priced(action(1.0, a=3), 0.2, 0.25, 100.0),
        priced(action(2.0, a=4), 0.2, 0.6, 100.0),
        priced(action(0.0, a=5), 0.2, 0.1, 100.0),
        priced(action(9.0, a=6), 0.2, 0.5, 100.0),
    ]
    ranked = rank(scored)
    assert [item.changes["a"] for item in ranked] == [1, 4, 6]
    assert all(item.delta_ev_usd > 0 for item in ranked)
    assert rank([priced(action(50.0, a=1), 0.2, 0.3, 100.0)]) == []


def test_equal_delta_ev_goes_to_the_lower_total_cost() -> None:
    dear = priced(action(30.0, lever="dear"), 0.2, 0.9, 100.0)
    cheap = priced(action(10.0, lever="cheap"), 0.2, 0.7, 100.0)
    assert dear.delta_ev_usd == pytest.approx(cheap.delta_ev_usd)
    assert [item.changes["lever"] for item in rank([dear, cheap])] == ["cheap", "dear"]


@pytest.mark.parametrize(
    ("workload", "slack", "allowed"),
    [
        ("lora_ablation", 14.0, True),
        ("lora_ablation", 1.9, False),
        ("prod_realtime_inference", 14.0, False),
        ("lora_ablation", None, False),
    ],
)
def test_spot_capacity_is_never_offered_against_its_constraint(
    templates: list[SeedTemplate], workload: str, slack: float | None, allowed: bool
) -> None:
    finops = template(templates, "nebius_gpu_finops")
    row = finops.stream[0] | {
        "capacity_tier": "on_demand",
        "workload_kind": workload,
        "deadline_slack_hrs": slack,
    }
    offered = any(
        item.changes.get("capacity_tier") == "preemptible_spot"
        for item in candidates(row, finops.controllable_levers)
    )
    assert offered is allowed


def test_candidates_are_single_and_two_lever_changes_cheapest_first(templates: list[SeedTemplate]) -> None:
    finops = template(templates, "nebius_gpu_finops")
    row = finops.stream[0] | {
        "vram_peak_gb": 30.0,
        "deadline_slack_hrs": 10.0,
        "workload_kind": "lora_ablation",
    }
    found = candidates(row, finops.controllable_levers)
    assert {len(item.changes) for item in found} == {1, 2}
    assert [item.direct_cost_usd for item in found] == sorted(item.direct_cost_usd for item in found)
    assert all(row[column] != value for item in found for column, value in item.changes.items())
    assert len({tuple(sorted(item.changes.items())) for item in found}) == len(found)
    pair = next(item for item in found if set(item.changes) == {"capacity_tier", "gpu_sku"})
    assert pair.direct_cost_usd == pytest.approx(2.0 + 5.0)


def test_at_most_64_candidates_are_scored() -> None:
    levers = [
        ControllableLever(
            column=f"lever_{number}",
            options=[{"value": value, "direct_cost_usd": value, "friction_rate": 0.6} for value in range(4)],
        )
        for number in range(5)
    ]
    found = candidates({f"lever_{number}": 0 for number in range(5)}, levers)
    assert len(found) == MAX_CANDIDATES
    assert max(item.friction_rate for item in found) <= 1.0


def test_every_seed_constraint_parses_and_reads_real_columns(templates: list[SeedTemplate]) -> None:
    for item in templates:
        for lever in item.controllable_levers:
            for option in lever.options:
                assert constraint_columns(option.constraint_expr) <= set(item.column_descriptions)


@pytest.mark.parametrize(
    "expr",
    [
        "__import__('os').system('true')",
        "row.pop()",
        "cost.__class__",
        "values[0] > 1",
        "lambda: 1",
        "a if b else c",
        "[x for x in y]",
        "a + 1 > 2",
        "f'{a}' == 'x'",
        "a := 1",
        "1 +",
    ],
)
def test_anything_but_comparisons_and_boolean_logic_is_refused(expr: str) -> None:
    with pytest.raises(ConstraintError, match="not allowed|not a valid expression"):
        constraint_holds(expr, {"a": 1, "b": 2, "c": 3})
    with pytest.raises(ConstraintError):
        constraint_columns(expr)


def test_constraints_read_the_row() -> None:
    row = {"tier": "gold", "units": 4, "region": "eu"}
    assert constraint_holds("True", row)
    assert constraint_holds("tier != 'enterprise' and units >= 4", row)
    assert constraint_holds("not (units > 4) or region == 'us'", row)
    assert constraint_holds("region in ('eu', 'uk') and 1 <= units < 5", row)
    assert not constraint_holds("units > -1 and tier not in ['gold']", row)
    assert not constraint_holds("missing_column >= 2", row)
    assert constraint_columns("tier != 'enterprise' and units >= 4") == {"tier", "units"}


OPERATORS = {
    "<": operator.lt,
    "<=": operator.le,
    "==": operator.eq,
    "!=": operator.ne,
    ">": operator.gt,
    ">=": operator.ge,
}
numbers = st.integers(min_value=-5, max_value=5)


def compare(name: str, symbol: str, number: int):
    return f"{name} {symbol} {number}", lambda row: OPERATORS[symbol](row[name], number)


def both(left, right):
    return f"({left[0]}) and ({right[0]})", lambda row: left[1](row) and right[1](row)


def either(left, right):
    return f"({left[0]}) or ({right[0]})", lambda row: left[1](row) or right[1](row)


def negate(only):
    return f"not ({only[0]})", lambda row: not only[1](row)


expression = st.recursive(
    st.builds(compare, st.sampled_from(["a", "b", "c"]), st.sampled_from(sorted(OPERATORS)), numbers),
    lambda inner: st.one_of(
        st.builds(both, inner, inner), st.builds(either, inner, inner), st.builds(negate, inner)
    ),
    max_leaves=6,
)


@given(expression, st.fixed_dictionaries({"a": numbers, "b": numbers, "c": numbers}))
def test_the_evaluator_computes_what_the_expression_says(built, row: dict[str, int]) -> None:
    text, expected = built
    assert constraint_holds(text, row) is expected(row)
