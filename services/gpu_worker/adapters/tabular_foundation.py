"""The only module that imports `sdm` or `torch` (ADR-008). Picks one of the three engine tiers."""

import platform
from typing import Protocol

import pandas as pd

from adapters.context import ScoringContext
from adapters.fallback_engine import CalibratedHybridFallbackEngine
from contracts import ENGINE_CPU, ENGINE_CUDA

try:
    import sdm
    import torch
except ImportError:
    sdm = None
    torch = None

STYPES = {"numeric": "numerical", "categorical": "categorical", "free_text": "text"}
QUANTILE_COLUMNS = {"q100": "p10", "q500": "p50", "q900": "p90"}
ESTIMATORS = 8
SEED = 0


class Engine(Protocol):
    label: str
    device_name: str
    reads_policy_text: bool

    def vram_mb(self) -> float: ...

    def forget(self) -> None:
        """Lets go of every row it was fitted on."""

    def fit(self, context: ScoringContext) -> None: ...

    def predict(
        self, context: ScoringContext, frame: pd.DataFrame
    ) -> tuple[pd.DataFrame, pd.DataFrame | None]: ...


class KumoEngine:
    """`KumoLabsTLP` + `KumoTabular` large on CUDA, or `KumoTabular` small on CPU.

    One classifier scores every row of a request, so a baseline row and its what-if variants are
    comparable (decision log O-12). The regressor is used only for quantiles.
    """

    def __init__(self, cuda: bool) -> None:
        self.cuda = cuda
        self.device = "cuda" if cuda else "cpu"
        self.label = ENGINE_CUDA if cuda else ENGINE_CPU
        self.reads_policy_text = cuda
        self.size = "large" if cuda else "small"
        self.device_name = (
            torch.cuda.get_device_name(0) if cuda else (platform.processor() or platform.machine())
        )
        self.classifier = self._new_classifier()
        self.regressor = None

    def _new_classifier(self):
        if self.cuda:
            return sdm.models.KumoLabsTLP(device=self.device)
        return sdm.models.KumoTabular(task="classification", size=self.size, device=self.device)

    def forget(self) -> None:
        # The models keep their context rows. They are dropped here and made again by the next fit, so
        # that two never have to be in GPU memory at once.
        self.classifier = self.regressor = None

    def vram_mb(self) -> float:
        return torch.cuda.memory_allocated() / 2**20 if self.cuda else 0.0

    def _seeded(self):
        """The same bundle must always give the same scores, so every fit starts from one seed."""
        return torch.Generator(device=self.device).manual_seed(SEED)

    def _table(self, frame: pd.DataFrame, context: ScoringContext, outcome: dict[str, str] | None = None):
        stypes = {column: STYPES[kind] for column, kind in context.kinds.items()} | (outcome or {})
        return sdm.TableTensor.from_pandas(df=frame, stypes=stypes, device=self.device)

    def fit(self, context: ScoringContext) -> None:
        bundle = context.bundle
        target = bundle.target_column
        labelled = self._table(
            context.features.assign(**{target: context.labels.to_numpy()}), context, {target: "categorical"}
        )
        if self.cuda:
            options = {
                "description": bundle.natural_language_policy,
                "column_descriptions": {
                    column: text
                    for column, text in bundle.column_descriptions.items()
                    if column in context.kinds
                },
                "class_descriptions": bundle.class_descriptions,
            }
        else:
            options = {"num_estimators": ESTIMATORS}
        if self.classifier is None:
            self.classifier = self._new_classifier()
        self.classifier.fit(
            x=labelled.drop_columns(target), y=labelled[target], generator=self._seeded(), **options
        )

        if context.regression is not None:
            if self.regressor is None:
                self.regressor = sdm.models.KumoTabular(task="regression", size=self.size, device=self.device)
            value = bundle.regression_column
            known = context.regression.notna()
            valued = self._table(
                context.features[known].assign(**{value: context.regression[known].to_numpy()}),
                context,
                {value: "numerical"},
            )
            self.regressor.fit(
                x=valued.drop_columns(value),
                y=valued[value],
                num_estimators=ESTIMATORS,
                generator=self._seeded(),
            )

    def predict(
        self, context: ScoringContext, frame: pd.DataFrame
    ) -> tuple[pd.DataFrame, pd.DataFrame | None]:
        table = self._table(frame, context)
        probabilities = self.classifier.predict(table).to_pandas()
        probabilities.columns = [str(column) for column in probabilities.columns]
        if context.regression is None:
            return probabilities, None
        quantiles = self.regressor.predict(table).to_pandas()[list(QUANTILE_COLUMNS)]
        return probabilities, quantiles.rename(columns=QUANTILE_COLUMNS)


def sdm_available() -> bool:
    return sdm is not None


def select_engine(backend: str) -> Engine:
    """`cuda` demands the GPU tier; `auto` takes the best tier this machine can run."""
    has_cuda = sdm is not None and torch.cuda.is_available()
    if backend == "cuda":
        if not has_cuda:
            raise RuntimeError(
                "GPU_EXECUTION_BACKEND=cuda needs structured-data-models installed and a CUDA device. "
                "Install requirements-models.txt on a GPU machine, or set GPU_EXECUTION_BACKEND=auto "
                "to run a CPU tier."
            )
        return KumoEngine(cuda=True)
    if backend != "auto":
        raise ValueError(f"GPU_EXECUTION_BACKEND must be 'cuda' or 'auto', got {backend!r}.")
    if has_cuda:
        return KumoEngine(cuda=True)
    if sdm is not None:
        return KumoEngine(cuda=False)
    return CalibratedHybridFallbackEngine()
