"""The small rules that carry money or open a model to users."""

from datetime import UTC, datetime, timedelta

from hypothesis import given
from hypothesis import strategies as st

from app.services.own_ai.instructions import Budget
from app.services.own_ai.live import _agreed, needed
from app.services.own_ai.prices import PRICES, token_prices
from app.services.workspaces import Rejected


@given(st.sampled_from(["3_5-Lightning", "3.5-lightning", "3-5-LIGHTNING"]), st.text("abc/", max_size=12))
def test_a_model_is_priced_however_its_name_is_spelled(spelled: str, prefix: str) -> None:
    listed = (PRICES.lightning_in.usd, PRICES.lightning_out.usd)
    assert token_prices(f"{prefix}Nemotron-{spelled}") == listed
    assert token_prices(f"{prefix}other-model") is None


@given(st.floats(0, 5), st.lists(st.floats(0, 3), max_size=20))
def test_reserved_spending_never_passes_the_days_limit_and_starts_again_next_day(
    limit: float, costs: list[float]
) -> None:
    budget = Budget(limit)
    for cost in costs:
        try:
            budget.reserve(cost)
        except Rejected:
            pass
        assert budget.spent() <= limit
    assert budget.spent(datetime.now(UTC) + timedelta(days=1)) == 0


def test_a_replay_needs_19_of_20_to_sort_and_18_of_20_to_write() -> None:
    assert (needed("sort", 20), needed("write", 20)) == (19, 18)


@given(st.lists(st.sampled_from(["refund", "delivery"]), min_size=1, max_size=20), st.data())
def test_a_replayed_answer_counts_only_when_it_is_the_same(stored: list[str], data: st.DataObject) -> None:
    changed = data.draw(st.sets(st.integers(0, len(stored) - 1)))
    said = [("no idea" if i in changed else answer) for i, answer in enumerate(stored)]
    assert _agreed("sort", ["refund", "delivery"], stored, said) == len(stored) - len(changed)
    assert _agreed("write", [], stored, stored) == len(stored)
