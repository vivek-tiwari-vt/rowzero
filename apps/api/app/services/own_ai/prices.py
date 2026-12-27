"""The price list of "Train your own AI" (spec 9.5), and which GPU a model fits on."""

from dataclasses import dataclass
from datetime import date

from app.schemas.own_ai import GpuName

READ_ON = date(2026, 12, 21)
NEBIUS = "https://docs.nebius.com/compute/resources/pricing, without tax"
TOKEN_FACTORY = "https://docs.nebius.com, the Token Factory figures of docs/09-PLATFORM-SPEC.md 9.5"
DISK = "https://docs.nebius.com/compute/resources/pricing"


@dataclass(frozen=True)
class Price:
    usd: float
    read_on: date
    source: str


@dataclass(frozen=True)
class Gpu:
    """`peak_tflops` is BF16 without sparsity; `price` is per hour."""

    name: GpuName
    memory_gb: int
    peak_tflops: float
    price: Price
    regions: tuple[str, ...]


@dataclass(frozen=True)
class Prices:
    """Token prices are per million tokens, the disk price per GiB and hour."""

    gpus: tuple[Gpu, ...]
    lightning_in: Price
    lightning_out: Price
    super_in: Price
    super_out: Price
    disk: Price


def _gpu(name: GpuName, memory_gb: int, peak: float, usd: float, *regions: str) -> Gpu:
    return Gpu(name, memory_gb, peak, Price(usd, READ_ON, NEBIUS), regions)


PRICES = Prices(
    gpus=(
        # Intel L40S with 8 vCPUs and 32 GiB costs $1.5484 per hour, rounded up.
        _gpu("l40s", 48, 366, 1.549, "eu-north1"),
        _gpu("rtx6000", 96, 500, 1.80, "us-central1", "uk-south2", "eu-south1"),
        _gpu("h100", 80, 990, 4.50, "eu-north1"),
        _gpu("h200", 141, 990, 5.40, "eu-north1", "eu-north2", "eu-west1", "us-central1"),
        _gpu("b200", 180, 2250, 8.50, "us-central1", "me-west1"),
    ),
    lightning_in=Price(0.06, READ_ON, TOKEN_FACTORY),
    lightning_out=Price(0.24, READ_ON, TOKEN_FACTORY),
    super_in=Price(0.30, READ_ON, TOKEN_FACTORY),
    super_out=Price(0.90, READ_ON, TOKEN_FACTORY),
    disk=Price(0.071 / 730, READ_ON, DISK),  # $0.071 per GiB and month of 730 hours
)


def token_prices(model: str, prices: Prices = PRICES) -> tuple[float, float] | None:
    """Dollars per million input and output tokens of a Token Factory model, None when it is not listed."""
    name = model.lower().replace("_", "-").replace(".", "-")
    if "nemotron-3-5-lightning" in name:
        return prices.lightning_in.usd, prices.lightning_out.usd
    if "nemotron-3-5-super-vl" in name:
        return prices.super_in.usd, prices.super_out.usd
    return None


def memory_needed_gb(weights: int) -> float:
    return 2.2 * weights / 1e9 + 4


def gpus_for(weights: int, region: str, prices: Prices = PRICES) -> list[Gpu]:
    """The GPUs of a region the model fits on, cheapest first."""
    need = memory_needed_gb(weights)
    fitting = [gpu for gpu in prices.gpus if region in gpu.regions and need < 0.9 * gpu.memory_gb]
    return sorted(fitting, key=lambda gpu: gpu.price.usd)
