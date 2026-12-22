"""The only module that imports `sdm` or `torch` (ADR-008). Picks one of the three engine tiers."""

import copy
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
# Fitted businesses kept at once (ADR-008). On CUDA two contexts must never be in GPU memory at once.
KEEP_CPU = 8
KEEP_CUDA = 1
# A fit grows with its examples, so the kept ones are also bounded by size, as sdm's `Cache.size` counts
# it; they hold about 1.5 times that in memory. The six samples (32 examples) count 59 to 151 MB each, eight
# businesses on them 776, one business with 400 examples 432 (Apple M2, 2026-12-22). The weights are shared.
KEEP_CPU_BYTES = 800_000_000


class Engine(Protocol):
    label: str
    device_name: str
    reads_policy_text: bool

    def vram_mb(self) -> float: ...

    def forget(self) -> None:
        """Lets go of every row it was fitted on."""

    def fitted(self, context: ScoringContext) -> bool:
        """Whether `predict` can answer for this context without a fit."""
        ...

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
        self.keep = KEEP_CUDA if cuda else KEEP_CPU
        # context key -> (place, classifier, regressor or None, bytes), the least recently used first.
        self.kept: dict[str, tuple] = {}

    def _new_classifier(self):
        if self.cuda:
            return sdm.models.KumoLabsTLP(device=self.device)
        return sdm.models.KumoTabular(task="classification", size=self.size, device=self.device)

    def forget(self) -> None:
        # The models keep their context rows; `clear` lets those go and keeps the weights.
        self.kept.clear()
        for model in (self.classifier, self.regressor):
            if model is not None:
                model.clear()

    def fitted(self, context: ScoringContext) -> bool:
        return context.key in self.kept

    def _hold(self, model):
        """The model as just fitted. With room for one it is the model itself. Otherwise a copy that shares
        the weights and keeps this context while the model is fitted on the next one: a fit of
        structured-data-models 0.4.0 replaces a model's context and never changes it. NVIDIA documents no
        copies, hence the pinned version."""
        if self.keep == 1:
            return model
        held = copy.copy(model)
        model.clear()
        return held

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
        # A business has one place, and one more for its comparison runs: those are named
        # `arena:{business}:{number of examples}`, and every number a visitor picks must not take a place.
        name = bundle.workspace_id
        place = name.rsplit(":", 1)[0] if name.startswith("arena:") else name
        # Room is made first, so the number of fits is never passed.
        for key in [key for key, kept in self.kept.items() if kept[0] == place]:
            del self.kept[key]
        while len(self.kept) >= self.keep:
            del self.kept[next(iter(self.kept))]
        self._fit_classifier(
            context.kinds,
            context.features,
            bundle.target_column,
            context.labels.to_numpy(),
            bundle.natural_language_policy,
            bundle.column_descriptions,
            bundle.class_descriptions,
        )
        regressor = None
        if context.regression is not None:
            known = context.regression.notna()
            self._fit_regressor(
                context.kinds,
                context.features[known],
                bundle.regression_column,
                context.regression[known].to_numpy(),
            )
            regressor = self._hold(self.regressor)
        classifier = self._hold(self.classifier)
        size = sum(model._cache.size() for model in (classifier, regressor) if model is not None)
        self.kept[context.key] = (place, classifier, regressor, size)
        # The size is known only now. The newest fit stays, however big it is.
        while len(self.kept) > 1 and sum(kept[3] for kept in self.kept.values()) > KEEP_CPU_BYTES:
            del self.kept[next(iter(self.kept))]

    def _chances(self, classifier, table) -> pd.DataFrame:
        probabilities = classifier.predict(table).to_pandas()
        probabilities.columns = [str(column) for column in probabilities.columns]
        return probabilities

    def _quantiles(self, regressor, table) -> pd.DataFrame:
        quantiles = regressor.predict(table).to_pandas()[list(QUANTILE_COLUMNS)]
        return quantiles.rename(columns=QUANTILE_COLUMNS)

    def predict(
        self, context: ScoringContext, frame: pd.DataFrame
    ) -> tuple[pd.DataFrame, pd.DataFrame | None]:
        kept = self.kept[context.key] = self.kept.pop(context.key)  # now the most recently used
        _, classifier, regressor, _ = kept
        table = self._table(frame, context.kinds)
        chances = self._chances(classifier, table)
        return chances, None if regressor is None else self._quantiles(regressor, table)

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
            chances = self._chances(self.classifier, self._table(ask, kinds))
            return list(chances.columns), chances.to_numpy(dtype=float)
        self._fit_regressor(kinds, learn, ANSWER, np.array(request.answers, dtype=float))
        return None, self._quantiles(self.regressor, self._table(ask, kinds)).to_numpy(dtype=float)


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
