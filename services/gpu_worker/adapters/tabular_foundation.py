"""The only module that imports `sdm` or `torch` (ADR-008). Picks one of the three engine tiers."""

import platform
from typing import Protocol

import numpy as np
import pandas as pd

from adapters.context import ScoringContext
from adapters.fallback_engine import CalibratedHybridFallbackEngine
from contracts import ENGINE_CPU, ENGINE_CUDA, FitPredictRequest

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
ANSWER = "__answer__"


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

    def spare(self) -> "Engine":
        """A second engine of the same kind, so checks never touch the fitted live one."""
        ...

    def fit_predict(
        self, request: FitPredictRequest, kinds: dict[str, str], learn: pd.DataFrame, ask: pd.DataFrame
    ) -> tuple[list[str] | None, np.ndarray]:
        """Classes and one row of chances each, or None and one (p10, p50, p90) each."""
        ...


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

    def _table(self, frame: pd.DataFrame, kinds: dict[str, str], outcome: dict[str, str] | None = None):
        stypes = {column: STYPES[kind] for column, kind in kinds.items()} | (outcome or {})
        return sdm.TableTensor.from_pandas(df=frame, stypes=stypes, device=self.device)

    def _fit_classifier(
        self,
        kinds: dict[str, str],
        features: pd.DataFrame,
        target: str,
        labels: np.ndarray,
        description: str,
        column_descriptions: dict[str, str],
        class_descriptions: dict[str, str],
    ) -> None:
        labelled = self._table(features.assign(**{target: labels}), kinds, {target: "categorical"})
        if self.cuda:
            options = {
                "description": description,
                "column_descriptions": {c: text for c, text in column_descriptions.items() if c in kinds},
                "class_descriptions": class_descriptions,
            }
        else:
            options = {"num_estimators": ESTIMATORS}
        if self.classifier is None:
            self.classifier = self._new_classifier()
        self.classifier.fit(
            x=labelled.drop_columns(target), y=labelled[target], generator=self._seeded(), **options
        )

    def _fit_regressor(
        self, kinds: dict[str, str], features: pd.DataFrame, value: str, values: np.ndarray
    ) -> None:
        if self.regressor is None:
            self.regressor = sdm.models.KumoTabular(task="regression", size=self.size, device=self.device)
        valued = self._table(features.assign(**{value: values}), kinds, {value: "numerical"})
        self.regressor.fit(
            x=valued.drop_columns(value),
            y=valued[value],
            num_estimators=ESTIMATORS,
            generator=self._seeded(),
        )

    def fit(self, context: ScoringContext) -> None:
        bundle = context.bundle
        self._fit_classifier(
            context.kinds,
            context.features,
            bundle.target_column,
            context.labels.to_numpy(),
            bundle.natural_language_policy,
            bundle.column_descriptions,
            bundle.class_descriptions,
        )
        if context.regression is not None:
            known = context.regression.notna()
            self._fit_regressor(
                context.kinds,
                context.features[known],
                bundle.regression_column,
                context.regression[known].to_numpy(),
            )

    def _chances(self, table) -> pd.DataFrame:
        probabilities = self.classifier.predict(table).to_pandas()
        probabilities.columns = [str(column) for column in probabilities.columns]
        return probabilities

    def _quantiles(self, table) -> pd.DataFrame:
        quantiles = self.regressor.predict(table).to_pandas()[list(QUANTILE_COLUMNS)]
        return quantiles.rename(columns=QUANTILE_COLUMNS)

    def predict(
        self, context: ScoringContext, frame: pd.DataFrame
    ) -> tuple[pd.DataFrame, pd.DataFrame | None]:
        table = self._table(frame, context.kinds)
        return self._chances(table), None if context.regression is None else self._quantiles(table)

    def spare(self) -> "KumoEngine":
        return KumoEngine(cuda=self.cuda)

    def fit_predict(
        self, request: FitPredictRequest, kinds: dict[str, str], learn: pd.DataFrame, ask: pd.DataFrame
    ) -> tuple[list[str] | None, np.ndarray]:
        if request.task == "classification":
            self._fit_classifier(
                kinds,
                learn,
                ANSWER,
                np.array(request.answers, dtype=object),
                request.natural_language_policy,
                request.column_descriptions,
                request.class_descriptions or {name: name for name in request.answers},
            )
            chances = self._chances(self._table(ask, kinds))
            return list(chances.columns), chances.to_numpy(dtype=float)
        self._fit_regressor(kinds, learn, ANSWER, np.array(request.answers, dtype=float))
        return None, self._quantiles(self._table(ask, kinds)).to_numpy(dtype=float)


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
