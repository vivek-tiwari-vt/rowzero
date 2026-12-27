"""What training will cost, worked out before anything is spent (spec 9.5). Pure: no clock, no network."""

import math
from collections.abc import Mapping
from dataclasses import dataclass

from app.schemas.own_ai import (
    CannotRent,
    CostLine,
    CostPart,
    Estimate,
    GpuChoice,
    GpuName,
    HubModel,
    OwnAiKind,
    TrainChoices,
)
from app.services.own_ai.prices import PRICES, Gpu, Prices, gpus_for, memory_needed_gb

# Each pair is (low side, high side). Characters are turned into tokens here and nowhere else.
CHARS_PER_TOKEN = (4.5, 3.0)
SPEED_SHARE = (0.40, 0.10)
READY_SECONDS = (5 * 60, 20 * 60)
FETCH_BYTES_PER_SECOND = (1000e6, 100e6)
WRITE_TOKENS_PER_SECOND = (400, 20)
DISK_GIB = 100
SHOWN_EXAMPLES = 10
CONTROL_PAIRS = 10


@dataclass(frozen=True)
class Workload:
    """The examples as counted. `learning_chars` includes the fixed instructions sent with each one,
    `asked_chars` likewise for the tune and exam questions, `answer_chars` is one typical answer."""

    kind: OwnAiKind
    learning_examples: int
    learning_chars: int
    tune_examples: int
    exam_examples: int
    asked_chars: int
    answer_chars: int


def _cents(usd: float) -> float:
    """Up to the next cent, so a small cost never shows as free."""
    return math.ceil(usd * 100 - 1e-7) / 100


def _line(part: CostPart, low: float, high: float, basis: str) -> CostLine:
    return CostLine(part=part, low_usd=_cents(low), high_usd=_cents(high), basis=basis)


def _token_lines(work: Workload, choices: TrainChoices, prices: Prices) -> list[CostLine]:
    """What Token Factory charges: examples written, the `instructions` way, and the second AI."""
    item = work.learning_chars / max(work.learning_examples, 1)
    asked = work.asked_chars / max(work.tune_examples + work.exam_examples, 1)
    answer = work.answer_chars
    lightning = (prices.lightning_in.usd / 1e6, prices.lightning_out.usd / 1e6)
    super_vl = (prices.super_in.usd / 1e6, prices.super_out.usd / 1e6)
    lines = []

    def both(part: CostPart, chars_usd: float) -> None:
        low, high = (chars_usd / per_token for per_token in CHARS_PER_TOKEN)
        lines.append(_line(part, low, high, "price_list"))

    if choices.written_examples:
        # Lightning reads some examples and writes one; Super VL reads its question and answers it.
        one = item * (SHOWN_EXAMPLES * lightning[0] + lightning[1] + super_vl[0] + super_vl[1])
        both("write_examples", choices.written_examples * one)
    if "instructions" in choices.ways:
        calls = choices.rounds * work.tune_examples + 2 * work.exam_examples
        one = (asked + SHOWN_EXAMPLES * item) * lightning[0] + answer * lightning[1]
        both("exam", calls * one)
    if work.kind == "write" and set(choices.ways) - {"simple"}:
        # Each pair is shown in both orders; the verdict is a few characters.
        calls = 2 * (work.exam_examples + CONTROL_PAIRS)
        both("second_ai", calls * ((asked + 2 * answer) * super_vl[0] + 20 * super_vl[1]))
    return lines


def _on_gpu(
    gpu: Gpu,
    model: HubModel,
    work: Workload,
    choices: TrainChoices,
    prices: Prices,
    measured: float | None,
) -> tuple[list[CostLine], tuple[float, float]]:
    """The GPU job's lines on one GPU, and its (low, high) seconds."""
    weights = model.weights
    file_bytes = model.file_bytes or 2 * weights
    # Only the simple sorter has a paired test for generated examples. The GPU always learns from real rows.
    train_chars = work.learning_chars
    answers = 2 * (work.tune_examples + work.exam_examples) * work.answer_chars
    shares = SPEED_SHARE if measured is None else (measured * 1.25, measured * 0.75)
    seconds = []
    for side in (0, 1):
        ready = READY_SECONDS[side] + file_bytes / FETCH_BYTES_PER_SECOND[side]
        tokens = train_chars / CHARS_PER_TOKEN[side]
        training = 6 * weights * tokens * choices.rounds / (gpu.peak_tflops * 1e12 * shares[side])
        exam = answers / CHARS_PER_TOKEN[side] / WRITE_TOKENS_PER_SECOND[side]
        seconds.append((ready, training, exam))
    per_second = gpu.price.usd / 3600
    bases = ("worked_out", "worked_out" if measured is None else "measured", "worked_out")
    parts: tuple[CostPart, ...] = ("get_ready", "training", "exam")
    lines = [
        _line(part, seconds[0][i] * per_second, seconds[1][i] * per_second, bases[i])
        for i, part in enumerate(parts)
    ]
    totals = (sum(seconds[0]), sum(seconds[1]))
    disk_gib = DISK_GIB + 4 * file_bytes / 2**30
    low, high = (disk_gib * total / 3600 * prices.disk.usd for total in totals)
    lines.append(_line("disk", low, high, "worked_out"))
    return lines, totals


def _merged(lines: list[CostLine]) -> list[CostLine]:
    """One line per part; the exam can be paid for both on the GPU and at Token Factory."""
    merged: dict[CostPart, CostLine] = {}
    for line in lines:
        first = merged.get(line.part)
        if first is not None:
            line = _line(line.part, first.low_usd + line.low_usd, first.high_usd + line.high_usd, first.basis)
        merged[line.part] = line
    return list(merged.values())


def _total(amounts) -> float:
    return round(sum(amounts), 2)


def estimate(
    model: HubModel | None,
    examples: Workload,
    choices: TrainChoices,
    prices: Prices = PRICES,
    speeds: Mapping[GpuName, float] | None = None,
    *,
    region: str,
    cannot_rent: CannotRent | None,
) -> Estimate:
    """The cost of `choices` on these examples, on the chosen GPU, else the one with the lowest high side.

    `speeds` holds the share of peak speed measured on finished jobs. `cannot_rent` comes from the rental
    rules and is passed through. Once examples have been written, pass `choices.written_examples=0`
    to leave out that charge. When the model fits no GPU of the region, `chosen` is None and
    `hub.judge_model` says why.
    """
    speeds = speeds or {}
    trains = "trained" in choices.ways and model is not None and model.weights is not None
    fitting = gpus_for(model.weights, region, prices) if trains and model.fit != "cannot" else []
    # Written examples cost tokens also when the way that learns from them is free.
    uses_tokens = bool(set(choices.ways) - {"simple"}) or choices.written_examples > 0
    token_lines = _token_lines(examples, choices, prices) if uses_tokens else []

    options: list[tuple[GpuChoice, Gpu, list[CostLine]]] = []
    for gpu in fitting:
        lines, (low_s, high_s) = _on_gpu(gpu, model, examples, choices, prices, speeds.get(gpu.name))
        lines = _merged(token_lines + lines)
        choice = GpuChoice(
            gpu=gpu.name,
            memory_gb=gpu.memory_gb,
            usd_per_hour=gpu.price.usd,
            low_usd=_total(line.low_usd for line in lines),
            high_usd=_total(line.high_usd for line in lines),
            low_minutes=low_s / 60,
            high_minutes=high_s / 60,
        )
        options.append((choice, gpu, lines))
    if choices.gpu is None:
        # Cheapest for this job, not per hour: a faster GPU can cost less in all.
        picked = min(options, key=lambda o: (o[0].high_usd, o[0].usd_per_hour), default=None)
    else:
        picked = next((o for o in options if o[1].name == choices.gpu), None)
    lines = picked[2] if picked else _merged(token_lines)

    low = _total(line.low_usd for line in lines)
    high = _total(line.high_usd for line in lines)
    limit = max(0.5, math.ceil(high * 10 - 1e-7) / 10) if uses_tokens else 0.0
    hour = 0.0
    if picked:
        disk_gib = DISK_GIB + 4 * (model.file_bytes or 2 * model.weights) / 2**30
        hour = picked[1].price.usd + disk_gib * prices.disk.usd
    written = 0 if trains else choices.written_examples
    written_chars = written * examples.learning_chars / max(examples.learning_examples, 1)
    measured = picked is not None and picked[1].name in speeds
    every_price = [gpu.price for gpu in prices.gpus] + [
        prices.lightning_in,
        prices.lightning_out,
        prices.super_in,
        prices.super_out,
        prices.disk,
    ]
    return Estimate(
        base=choices.base if "trained" in choices.ways else None,
        learning_examples=examples.learning_examples + written,
        learning_tokens=math.ceil((examples.learning_chars + written_chars) / CHARS_PER_TOKEN[1]),
        memory_needed_gb=memory_needed_gb(model.weights) if trains else None,
        chosen=picked[0] if picked else None,
        others=[o[0] for o in options if o is not picked],
        lines=lines,
        low_usd=low,
        high_usd=high,
        limit_usd=limit,
        worst_case_usd=max(limit, _cents(hour)),
        open_per_hour_usd=_cents(hour),
        open_per_day_usd=_cents(hour * 24),
        speed_basis=("measured" if measured else "worked_out") if picked else "price_list",
        prices_read_on=min(price.read_on for price in every_price),
        can_rent=picked is not None and cannot_rent is None,
        cannot_rent=cannot_rent,
    )
