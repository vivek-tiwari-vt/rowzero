import hashlib
from dataclasses import dataclass
from typing import Any, Self

import numpy as np
import pandas as pd

from adapters.ood_sentinel import OodSentinel
from adapters.policy_predicates import Predicate, parse_policy, predicate_columns
from contracts import ColumnKind, GPUContextBundle, GPURowScore


def as_text(cell: Any) -> str:
    if isinstance(cell, bool):
        return "true" if cell else "false"
    return "" if pd.isna(cell) else str(cell)


def typed(rows: list[dict[str, Any]], column_kinds: dict[str, ColumnKind]) -> pd.DataFrame:
    """One column per declared feature, numbers as floats and everything else as text."""
    raw = pd.DataFrame(rows).reindex(columns=list(column_kinds))
    columns = {}
    for column, kind in column_kinds.items():
        if kind == "numeric":
            columns[column] = pd.to_numeric(raw[column], errors="coerce").astype(float)
        else:
            columns[column] = raw[column].map(as_text).astype(object)
    return pd.DataFrame(columns, index=raw.index)


def readable(
    rows: pd.DataFrame, column_kinds: dict[str, ColumnKind], predicates: list[Predicate]
) -> pd.DataFrame:
    """For engines that cannot read text: the policy as 0/1 columns in place of the free-text columns."""
    kept = [column for column, kind in column_kinds.items() if kind != "free_text"]
    return pd.concat([rows[kept], predicate_columns(predicates, rows)], axis=1)


@dataclass
class ScoringContext:
    """Everything derived from one bundle that scoring needs, independent of the engine."""

    bundle: GPUContextBundle
    with_predicates: bool
    key: str
    kinds: dict[str, ColumnKind]
    features: pd.DataFrame
    labels: pd.Series
    regression: pd.Series | None
    predicates: list[Predicate]
    clauses_not_applied: list[str]
    sentinel: OodSentinel

    @classmethod
    def build(cls, bundle: GPUContextBundle, with_predicates: bool) -> Self:
        anchors = typed([anchor.row_data for anchor in bundle.anchors], bundle.column_kinds)
        predicates, not_applied = [], []
        if with_predicates:
            predicates, not_applied = parse_policy(
                bundle.natural_language_policy, bundle.column_kinds, anchors
            )
        context = cls(
            bundle=bundle,
            with_predicates=with_predicates,
            key=hashlib.sha256(bundle.model_dump_json().encode()).hexdigest(),
            kinds={},
            features=anchors,
            labels=pd.Series([anchor.label for anchor in bundle.anchors]),
            regression=None,
            predicates=predicates,
            clauses_not_applied=not_applied,
            sentinel=OodSentinel(
                anchors[[c for c, kind in bundle.column_kinds.items() if kind == "numeric"]]
            ),
        )
        context.features = context.model_features(anchors)
        context.kinds = {
            column: bundle.column_kinds.get(column, "categorical") for column in context.features.columns
        }
        if bundle.regression_column is not None:
            context.regression = pd.Series(
                [anchor.row_data.get(bundle.regression_column) for anchor in bundle.anchors], dtype=float
            )
        return context

    def model_features(self, rows: pd.DataFrame) -> pd.DataFrame:
        """The rows as the engine reads them."""
        if not self.with_predicates:
            return rows
        return readable(rows, self.bundle.column_kinds, self.predicates)

    @property
    def classes(self) -> list[str]:
        return list(self.bundle.class_descriptions)

    @property
    def unobserved_classes(self) -> list[str]:
        observed = set(self.labels)
        return [name for name in self.classes if name not in observed]

    def frame(self, rows: list[dict[str, Any]]) -> pd.DataFrame:
        return self.model_features(typed(rows, self.bundle.column_kinds))

    def to_scores(
        self, frame: pd.DataFrame, probabilities: pd.DataFrame, quantiles: pd.DataFrame | None
    ) -> list[GPURowScore]:
        """Classes with no anchor get probability 0 (decision log O-11)."""
        table = probabilities.reindex(columns=self.classes, fill_value=0.0).to_numpy(dtype=float)
        table = table / table.sum(axis=1, keepdims=True)
        ood = self.sentinel.score(frame, table)
        safe = [self.classes.index(name) for name in self.bundle.safe_classes]
        scores = []
        for index, row in enumerate(table):
            scores.append(
                GPURowScore(
                    predicted_class=self.classes[int(np.argmax(row))],
                    class_probabilities={
                        name: float(value) for name, value in zip(self.classes, row, strict=True)
                    },
                    p_safe=float(row[safe].sum()),
                    quantiles=None
                    if quantiles is None
                    else {name: float(quantiles[name].iloc[index]) for name in ("p10", "p50", "p90")},
                    ood_score=float(ood[index]),
                )
            )
        return scores
