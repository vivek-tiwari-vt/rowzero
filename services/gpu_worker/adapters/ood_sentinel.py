import numpy as np
import pandas as pd

NUMERIC_WEIGHT = 0.65
ENTROPY_WEIGHT = 0.35
IQR_TO_SIGMA = 1.349
DISTANCE_CAP_SIGMAS = 3.0
MIN_PROBABILITY = 1e-9
Z_LIMIT = 1e6


class OodSentinel:
    """Spec §3.2: 0.65 * robust numeric distance from the anchors + 0.35 * normalised entropy."""

    def __init__(self, reference: pd.DataFrame) -> None:
        numbers = reference.apply(pd.to_numeric, errors="coerce")
        self.columns = list(numbers.columns)
        self.median = numbers.median().fillna(0.0)
        spread = (numbers.quantile(0.75) - numbers.quantile(0.25)) / IQR_TO_SIGMA
        # Counts and lever-like columns often have an IQR near 0 among the anchors, which would make
        # one unit an enormous distance: the scale is never below the standard deviation, and a
        # constant column is measured against the size of its value.
        scale = np.maximum(spread.fillna(0.0), numbers.std(ddof=0).fillna(0.0))
        self.scale = scale.where(scale > 0, self.median.abs().clip(lower=1.0))

    def numeric_distance(self, rows: pd.DataFrame) -> np.ndarray:
        if not self.columns:
            return np.zeros(len(rows))
        numbers = rows.reindex(columns=self.columns).apply(pd.to_numeric, errors="coerce")
        z = ((numbers - self.median) / self.scale).fillna(0.0).clip(-Z_LIMIT, Z_LIMIT).to_numpy(dtype=float)
        distance = np.linalg.norm(z, axis=1) / (DISTANCE_CAP_SIGMAS * np.sqrt(len(self.columns)))
        return np.minimum(1.0, distance)

    @staticmethod
    def normalised_entropy(probabilities: np.ndarray) -> np.ndarray:
        classes = probabilities.shape[1]
        if classes < 2:
            return np.zeros(len(probabilities))
        entropy = -(probabilities * np.log(np.maximum(probabilities, MIN_PROBABILITY))).sum(axis=1)
        return np.clip(entropy / np.log(classes), 0.0, 1.0)

    def score(self, rows: pd.DataFrame, probabilities: np.ndarray) -> np.ndarray:
        combined = NUMERIC_WEIGHT * self.numeric_distance(rows) + ENTROPY_WEIGHT * self.normalised_entropy(
            probabilities
        )
        return np.clip(combined, 0.0, 1.0)
