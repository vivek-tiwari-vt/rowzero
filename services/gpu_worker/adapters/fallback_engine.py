import numpy as np
import pandas as pd

from adapters.context import ScoringContext
from contracts import ENGINE_FALLBACK

TEMPERATURES = (0.03, 0.06, 0.12, 0.25, 0.5)
PRIOR_WEIGHT = 0.5
QUANTILES = {"p10": 0.1, "p50": 0.5, "p90": 0.9}


class CalibratedHybridFallbackEngine:
    """Similarity-weighted vote over the anchors, for machines without `sdm` (unit tests, CI).

    Distance is the mean per-feature gap (numbers scaled by the anchors' range, text as match or
    mismatch). The sharpness of the vote is picked by leave-one-out log-loss on the anchors.
    """

    label = ENGINE_FALLBACK
    device_name = "cpu"
    reads_policy_text = False

    def vram_mb(self) -> float:
        return 0.0

    def forget(self) -> None:
        self.__dict__.clear()

    def fit(self, context: ScoringContext) -> None:
        self.numeric = [column for column, kind in context.kinds.items() if kind == "numeric"]
        self.textual = [column for column in context.kinds if column not in self.numeric]
        numbers = context.features[self.numeric].to_numpy(dtype=float)
        self.center = np.nan_to_num(np.nanmedian(numbers, axis=0)) if self.numeric else np.zeros(0)
        span = np.nanmax(numbers, axis=0) - np.nanmin(numbers, axis=0) if self.numeric else np.zeros(0)
        self.span = np.where(np.nan_to_num(span) > 0, span, 1.0)
        self.anchor_numbers, self.anchor_text = self._split(context.features)
        self.observed = sorted(set(context.labels))
        self.votes = (context.labels.to_numpy()[:, None] == np.array(self.observed)[None, :]).astype(float)
        self.prior = self.votes.mean(axis=0)
        self.values = None
        if context.regression is not None:
            valued = np.flatnonzero(context.regression.notna().to_numpy())
            self.valued = valued[np.argsort(context.regression.to_numpy(dtype=float)[valued])]
            self.values = context.regression.to_numpy(dtype=float)[self.valued]

        gaps = self._distances(self.anchor_numbers, self.anchor_text)
        np.fill_diagonal(gaps, np.inf)
        truth = self.votes.astype(bool)
        self.temperature = min(
            TEMPERATURES, key=lambda temperature: -np.log(self._vote(gaps, temperature)[truth]).mean()
        )

    def _split(self, frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        numbers = frame[self.numeric].to_numpy(dtype=float)
        numbers = np.where(np.isnan(numbers), self.center, numbers)
        return numbers, frame[self.textual].to_numpy(dtype=str)

    def _distances(self, numbers: np.ndarray, text: np.ndarray) -> np.ndarray:
        gaps = np.zeros((len(numbers), len(self.anchor_numbers)))
        if self.numeric:
            scaled = np.abs(numbers[:, None, :] - self.anchor_numbers[None, :, :]) / self.span
            gaps += np.minimum(scaled, 1.0).sum(axis=2)
        if self.textual:
            gaps += (text[:, None, :] != self.anchor_text[None, :, :]).sum(axis=2)
        return gaps / max(1, len(self.numeric) + len(self.textual))

    def _vote(self, gaps: np.ndarray, temperature: float) -> np.ndarray:
        weights = np.exp(-gaps / temperature)
        return (weights @ self.votes + PRIOR_WEIGHT * self.prior) / (
            weights.sum(axis=1, keepdims=True) + PRIOR_WEIGHT
        )

    def predict(
        self, context: ScoringContext, frame: pd.DataFrame
    ) -> tuple[pd.DataFrame, pd.DataFrame | None]:
        gaps = self._distances(*self._split(frame))
        probabilities = pd.DataFrame(self._vote(gaps, self.temperature), columns=self.observed)
        if self.values is None:
            return probabilities, None
        weights = np.exp(-gaps[:, self.valued] / self.temperature) + 1e-12
        cumulative = np.cumsum(weights, axis=1) / weights.sum(axis=1, keepdims=True)
        quantiles = {
            name: self.values[(cumulative >= level).argmax(axis=1)] for name, level in QUANTILES.items()
        }
        return probabilities, pd.DataFrame(quantiles)
