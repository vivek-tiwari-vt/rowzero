from dataclasses import replace

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.schemas.own_ai import HubModel, TrainChoices
from app.services.own_ai.costs import Workload, estimate
from app.services.own_ai.prices import PRICES, gpus_for

EU = "eu-north1"


def model(weights: int, file_bytes: int | None = None) -> HubModel:
    return HubModel(
        name="a/b",
        weights=weights,
        file_bytes=file_bytes if file_bytes is not None else 2 * weights,
        family="qwen3",
        licence="apache-2.0",
        licence_use="open",
        downloads=0,
        fit="ready",
        reasons=[],
        smallest_gpu=None,
        is_suggested=False,
    )


def work(examples=1000, chars=450, kind="sort") -> Workload:
    return Workload(
        kind=kind,
        learning_examples=examples,
        learning_chars=examples * chars,
        tune_examples=100,
        exam_examples=200,
        asked_chars=300 * chars,
        answer_chars=30,
    )


def choose(*ways, **rest) -> TrainChoices:
    return TrainChoices(ways=list(ways) or ["trained"], base="a/b", **rest)


def cost(m, w, c, region=EU, **rest):
    return estimate(m, w, c, region=region, cannot_rent=None, **rest)


def test_every_price_says_when_and_where_it_was_read():
    prices = [gpu.price for gpu in PRICES.gpus]
    prices += [PRICES.lightning_in, PRICES.lightning_out, PRICES.super_in, PRICES.super_out, PRICES.disk]
    for price in prices:
        assert price.read_on and price.source.startswith("https://")


def test_worked_by_hand():
    # 1,000 examples of 450 characters: 150 tokens each on the high side, 100 on the low side.
    # 4.02e9 weights, 3 rounds, L40S at $1.549 an hour, 366 TFLOPS peak.
    #   training work, high: 6 * 4.02e9 * 150,000 * 3 = 1.0854e16
    #     at 10% of peak (3.66e13/s): 296.6 s = $0.1276, shown as $0.13
    #   training work, low: 6 * 4.02e9 * 100,000 * 3 = 7.236e15
    #     at 40% of peak (1.464e14/s): 49.4 s = $0.0213, shown as $0.03
    #   getting ready: 300 + 8.04e9/1e9 = 308.04 s = $0.1325 -> $0.14
    #                  1200 + 8.04e9/1e8 = 1280.4 s = $0.5509 -> $0.56
    #   exam: 2 * 300 answers of 30 characters = 18,000 characters
    #                  4,000 tokens / 400 = 10 s = $0.0043 -> $0.01
    #                  6,000 tokens / 20 = 300 s = $0.129 -> $0.13
    #   disk: 100 + 4 * 8.04e9 / 2^30 = 129.95 GiB at $0.071 a month of 730 hours
    #                  367.5 s -> $0.0013 -> $0.01;  1877 s -> $0.0066 -> $0.01
    #   total: low 0.14+0.03+0.01+0.01 = 0.19, high 0.56+0.13+0.13+0.01 = 0.83, limit 0.90.
    #   worst: one hour of GPU and disk is $1.562 -> $1.57, more than the limit.
    result = cost(model(4_020_000_000), work(), choose(rounds=3))
    by_part = {line.part: (line.low_usd, line.high_usd) for line in result.lines}
    assert by_part == {
        "get_ready": (0.14, 0.56),
        "training": (0.03, 0.13),
        "exam": (0.01, 0.13),
        "disk": (0.01, 0.01),
    }
    assert (result.low_usd, result.high_usd, result.limit_usd) == (0.19, 0.83, 0.9)
    assert result.worst_case_usd == 1.57
    assert result.chosen.gpu == "l40s"
    assert [other.gpu for other in result.others] == ["h100", "h200"]
    assert result.memory_needed_gb == pytest.approx(12.844)
    assert result.learning_tokens == 150_000


def test_only_simple_costs_nothing():
    result = cost(model(4_020_000_000), work(), choose("simple", written_examples=0))
    assert result.chosen is None and result.lines == [] and result.others == []
    assert (result.high_usd, result.limit_usd, result.worst_case_usd, result.open_per_day_usd) == (0, 0, 0, 0)
    assert not result.can_rent


def test_no_gpu_in_the_region_fits():
    result = cost(model(70_000_000_000), work(), choose(), region="uk-south2")
    assert result.chosen is None and result.others == [] and not result.can_rent
    assert result.memory_needed_gb == pytest.approx(158)


def test_measured_speed_replaces_the_band():
    w, c = work(examples=2000, chars=4000), choose(rounds=10)
    plain = cost(model(10_000_000_000), w, c)
    fast = cost(model(10_000_000_000), w, c, speeds={"l40s": 0.2})
    line = {x.part: x for x in fast.lines}["training"]
    assert line.basis == "measured" and fast.speed_basis == "measured" != plain.speed_basis
    # Same GPU, same work: 0.2 * 1.25 on the low side, 0.2 * 0.75 on the high side.
    seconds_high = 6 * 10e9 * (2000 * 4000 / 3) * 10 / (366e12 * 0.15)
    assert line.high_usd == pytest.approx(seconds_high * 1.549 / 3600, abs=0.011)


def test_a_cheaper_or_faster_gpu_can_be_chosen():
    result = cost(model(4_000_000_000), work(), choose(gpu="h100"))
    assert result.chosen.gpu == "h100" and [o.gpu for o in result.others] == ["l40s", "h200"]
    assert [g.name for g in gpus_for(4_000_000_000, "us-central1")] == ["rtx6000", "h200", "b200"]


def test_a_dearer_price_list_is_used():
    dearer = replace(PRICES, gpus=tuple(replace(g, price=replace(g.price, usd=100)) for g in PRICES.gpus))
    assert cost(model(10**9), work(), choose(), prices=dearer).high_usd > 1


small = st.fixed_dictionaries(
    {
        "examples": st.integers(10, 2000),
        "chars": st.integers(10, 8000),
        "rounds": st.integers(1, 10),
        "weights": st.integers(10**8, 80 * 10**9),
        "written": st.integers(0, 500),
        "kind": st.sampled_from(["sort", "write"]),
        "ways": st.sampled_from([("trained",), ("instructions",), ("simple", "instructions", "trained")]),
    }
)


def priced(p, region=EU):
    choices = choose(*p["ways"], rounds=p["rounds"], written_examples=p["written"])
    return cost(model(p["weights"]), work(p["examples"], p["chars"], p["kind"]), choices, region=region)


@settings(max_examples=60, deadline=None)
@given(small)
def test_the_totals_hold_together(p):
    result = priced(p)
    assert result.low_usd <= result.high_usd <= result.limit_usd <= result.worst_case_usd
    for low_or_high, total in (("low_usd", result.low_usd), ("high_usd", result.high_usd)):
        cents = sum(round(getattr(line, low_or_high) * 100) for line in result.lines)
        assert cents == round(total * 100)
    prices = [c.usd_per_hour for c in result.others]
    assert prices == sorted(prices)


REGIONS = ["eu-north1", "eu-north2", "eu-west1", "us-central1", "uk-south2", "eu-south1", "me-west1"]


@settings(max_examples=80, deadline=None)
@given(
    small,
    st.sampled_from(["examples", "rounds", "chars", "weights", "written"]),
    st.floats(1.01, 3),
    st.sampled_from(REGIONS),
)
def test_more_never_costs_less(p, what, factor, region):
    bigger = dict(p, **{what: int(p[what] * factor) + 1})
    bigger["rounds"] = min(bigger["rounds"], 10)
    bigger["written"] = min(bigger["written"], 500)
    before, after = priced(p, region), priced(bigger, region)
    if "trained" in p["ways"] and after.chosen is None:
        return  # too large for any GPU: nothing to compare
    assert after.low_usd >= before.low_usd
    assert after.high_usd >= before.high_usd


def test_the_default_gpu_is_the_cheapest_for_the_job_not_per_hour():
    result = cost(model(40_000_000_000), work(2000, 2000), choose(rounds=5), region="us-central1")
    assert result.chosen.gpu == "b200"
    assert [other.gpu for other in result.others] == ["h200"]
    assert result.chosen.usd_per_hour > result.others[0].usd_per_hour
    assert result.chosen.high_usd < result.others[0].high_usd


def test_a_model_over_nine_tenths_of_the_memory_needs_the_next_gpu():
    assert cost(model(17_700_000_000), work(), choose()).chosen.gpu == "l40s"  # 42.94 GB of 43.2
    assert cost(model(18_500_000_000), work(), choose()).chosen.gpu != "l40s"  # 44.7 GB


def test_who_may_not_rent_cannot():
    args = (model(10**9), work(), choose())
    refused = estimate(*args, region=EU, cannot_rent="sign_in")
    assert (refused.can_rent, refused.cannot_rent) == (False, "sign_in")
    assert cost(*args).can_rent


def test_token_factory_by_hand():
    # 1,000 examples of 450 characters; 100 tune and 200 exam questions of 450; answers of 30.
    # Lightning $0.06 in, $0.24 out; Super VL $0.30 in, $0.90 out, per million characters-as-tokens.
    #   written, one: 450 * (10*0.06 + 0.24 + 0.30 + 0.90) = 450 * 2.04 = 918; 200 of them = 183,600
    #     / 4.5 = 40,800 -> $0.05;  / 3 = 61,200 -> $0.07
    #   instructions: 3 rounds * 100 + 2 * 200 = 700 calls of (450 + 10*450) * 0.06 + 30 * 0.24 = 304.2
    #     = 212,940 / 4.5 = 47,320 -> $0.05;  / 3 = 70,980 -> $0.08
    #   second AI: 2 * (200 + 10) = 420 calls of (450 + 60) * 0.30 + 20 * 0.90 = 171 = 71,820
    #     / 4.5 = 15,960 -> $0.02;  / 3 = 23,940 -> $0.03
    choices = choose("instructions", rounds=3, written_examples=200)
    result = cost(model(10**9), work(kind="write"), choices)
    assert {line.part: (line.low_usd, line.high_usd) for line in result.lines} == {
        "write_examples": (0.05, 0.07),
        "exam": (0.05, 0.08),
        "second_ai": (0.02, 0.03),
    }


def test_minutes_and_the_cost_of_staying_open():
    # The hand-worked job: 367.5 s on the low side and 1,876.9 s on the high side.
    result = cost(model(4_020_000_000), work(), choose(rounds=3))
    assert result.chosen.low_minutes == pytest.approx(367.5 / 60, abs=0.02)
    assert result.chosen.high_minutes == pytest.approx(1876.9 / 60, abs=0.02)
    # $1.549 plus 129.95 GiB of disk comes to $1.5616 per hour or $37.48 per day.
    assert (result.open_per_hour_usd, result.open_per_day_usd) == (1.57, 37.48)
