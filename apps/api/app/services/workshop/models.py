"""One registry from family to model. Every model is async `answers(rows)`: chances for names (one column
per class, in the task's class order), one amount per row for numbers, or how unusual each row is."""

import asyncio
import time
from collections.abc import Callable
from typing import Any

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import (
    ExtraTreesClassifier,
    IsolationForest,
    RandomForestClassifier,
    RandomForestRegressor,
)
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.neighbors import KNeighborsClassifier, LocalOutlierFactor, NearestNeighbors
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from threadpoolctl import threadpool_limits
from xgboost import XGBClassifier, XGBRegressor

from app.schemas.gpu import FitPredictRequest
from app.schemas.workshop import Family
from app.services.gpu_client import GpuClient
from app.services.workshop.pool import MAX_LEARN_ROWS, Task, plain

SEED = 0
# The worker's names for NVIDIA's model. Any other answer came from its simple stand-in.
NVIDIA_ENGINES = frozenset({"kumo-tlp+kumo-tabular-large-cuda", "kumo-tabular-small-cpu"})
# Both read a set of rows over HTTP at every answer; which one a model is called follows who answered.
READERS: tuple[Family, ...] = ("nvidia_tabular", "stand_in")
THREADS = 2
ASK_ROWS = 200
TREES = 100

NAME_FAMILIES: dict[Family, Callable[[int], Any]] = {
    "logistic": lambda n: LogisticRegression(max_iter=2000),
    "random_forest": lambda n: RandomForestClassifier(TREES, random_state=SEED, n_jobs=1),
    "extra_trees": lambda n: ExtraTreesClassifier(TREES, random_state=SEED, n_jobs=1),
    "boosted_trees": lambda n: XGBClassifier(
        n_estimators=60, max_depth=3, learning_rate=0.2, random_state=SEED, n_jobs=THREADS
    ),
    "neighbours": lambda n: KNeighborsClassifier(min(7, n), weights="distance", n_jobs=1),
}
NUMBER_FAMILIES: dict[Family, Callable[[int], Any]] = {
    "ridge": lambda n: Ridge(),
    "random_forest": lambda n: RandomForestRegressor(TREES, random_state=SEED, n_jobs=1),
    "boosted_trees": lambda n: XGBRegressor(
        n_estimators=60, max_depth=3, learning_rate=0.1, random_state=SEED, n_jobs=THREADS
    ),
}
UNUSUAL_FAMILIES: dict[Family, Callable[[int], Any]] = {
    "nearest_rows": lambda n: NearestNeighbors(n_neighbors=min(3, n), n_jobs=1),
    "local_density": lambda n: LocalOutlierFactor(n_neighbors=min(10, n - 1), novelty=True, n_jobs=1),
    "isolation_forest": lambda n: IsolationForest(n_estimators=TREES, random_state=SEED, n_jobs=1),
}


def table(rows: list[dict[str, Any]], kinds: dict[str, str]) -> pd.DataFrame:
    """Numbers as floats, names as text; a missing name is the empty one."""
    columns = {}
    for name, kind in kinds.items():
        cells = [plain(row.get(name), kind) for row in rows]
        if kind == "numeric":
            columns[name] = np.array([np.nan if c is None else c for c in cells], dtype=float)
        else:
            columns[name] = np.array(["" if c is None else c for c in cells], dtype=object)
    return pd.DataFrame(columns)


def preprocess(kinds: dict[str, str]) -> ColumnTransformer:
    numbers = [name for name, kind in kinds.items() if kind == "numeric"]
    names = [name for name in kinds if name not in numbers]
    return ColumnTransformer(
        [
            (
                "numbers",
                make_pipeline(SimpleImputer(strategy="median", keep_empty_features=True), StandardScaler()),
                numbers,
            ),
            ("names", OneHotEncoder(handle_unknown="ignore", sparse_output=False), names),
        ]
    )


class Trained:
    """A family fitted with its preprocessing inside one pipeline."""

    def __init__(
        self,
        family: Family,
        kinds: dict[str, str],
        rows: list[dict[str, Any]],
        answers: list[Any] | None,
        classes: list[str],
    ) -> None:
        self.family, self.kinds, self.classes = family, kinds, classes
        self.present: list[int] = []
        self.model = None
        with threadpool_limits(THREADS):
            if family in UNUSUAL_FAMILIES:
                self.prepare = preprocess(kinds)
                self.model = UNUSUAL_FAMILIES[family](len(rows)).fit(
                    self.prepare.fit_transform(table(rows, kinds))
                )
            elif classes:
                # Codes over the classes this fit has, so XGBoost copes with a fold that lacks one.
                self.present = sorted({classes.index(a) for a in answers})
                if len(self.present) > 1:
                    codes = [self.present.index(classes.index(a)) for a in answers]
                    self.model = make_pipeline(preprocess(kinds), NAME_FAMILIES[family](len(rows)))
                    self.model.fit(table(rows, kinds), codes)
            else:
                self.model = make_pipeline(preprocess(kinds), NUMBER_FAMILIES[family](len(rows)))
                self.model.fit(table(rows, kinds), np.array(answers, dtype=float))

    def chances(self, rows: list[dict[str, Any]]) -> np.ndarray:
        out = np.zeros((len(rows), len(self.classes)))
        if self.model is None:
            out[:, self.present[0]] = 1.0
            return out
        with threadpool_limits(THREADS):
            out[:, self.present] = self.model.predict_proba(table(rows, self.kinds))
        return out

    def amounts(self, rows: list[dict[str, Any]]) -> np.ndarray:
        with threadpool_limits(THREADS):
            return np.asarray(self.model.predict(table(rows, self.kinds)), dtype=float)

    def unusual(self, rows: list[dict[str, Any]]) -> np.ndarray:
        """Higher is odder."""
        with threadpool_limits(THREADS):
            inputs = self.prepare.transform(table(rows, self.kinds))
            if self.family == "nearest_rows":
                return self.model.kneighbors(inputs)[0][:, -1]
            return -self.model.score_samples(inputs)

    async def answers(self, rows: list[dict[str, Any]]) -> np.ndarray:
        if self.family in UNUSUAL_FAMILIES:
            answer = self.unusual
        else:
            answer = self.chances if self.classes else self.amounts
        return await asyncio.to_thread(answer, rows)


class Nvidia:
    """NVIDIA's model, read over HTTP from the worker: it has no fit, it reads the rows at every answer."""

    family: Family = "nvidia_tabular"

    def __init__(self, gpu: GpuClient, task: Task, rows: list[dict[str, Any]], answers: list[Any]) -> None:
        self.gpu, self.task = gpu, task
        self.rows = [{name: row.get(name) for name in task.kinds} for row in rows[:MAX_LEARN_ROWS]]
        self.learned = answers[:MAX_LEARN_ROWS]
        self.engines: set[str] = set()

    async def answers(self, rows: list[dict[str, Any]]) -> np.ndarray:
        classes = self.task.classes
        out = np.zeros((len(rows), len(classes))) if classes else np.zeros(len(rows))
        if classes and len(set(self.learned)) == 1:
            out[:, classes.index(self.learned[0])] = 1.0
            return out
        pool = self.task.pool
        for start in range(0, len(rows), ASK_ROWS):
            ask = rows[start : start + ASK_ROWS]
            request = FitPredictRequest(
                task="classification" if classes else "regression",
                column_kinds=self.task.kinds,
                rows=self.rows,
                answers=self.learned,
                ask=[{name: row.get(name) for name in self.task.kinds} for row in ask],
                natural_language_policy=pool.policy.natural_language_rules,
                column_descriptions={k: v for k, v in pool.descriptions.items() if k in self.task.kinds},
                class_descriptions=pool.policy.class_definitions if self.task.job == "problem" else {},
            )
            reply, _ = await self.gpu.fit_predict(request)
            self.engines.add(reply.engine_used)
            if classes:
                columns = [classes.index(name) for name in reply.classes]
                out[np.ix_(range(start, start + len(ask)), columns)] = reply.chances
            else:
                out[start : start + len(ask)] = [quantiles[1] for quantiles in reply.quantiles]
        return out


class Blend:
    """The average of its members' chances."""

    family: Family = "blend"

    def __init__(self, members: list[Trained | Nvidia]) -> None:
        self.members = members

    async def answers(self, rows: list[dict[str, Any]]) -> np.ndarray:
        return np.mean([await member.answers(rows) for member in self.members], axis=0)


Model = Trained | Nvidia | Blend


def engines_of(model: Model) -> set[str]:
    """The worker engines that have answered for this model. Empty for a model that never asked."""
    members = model.members if isinstance(model, Blend) else [model]
    return set().union(*(m.engines for m in members if isinstance(m, Nvidia)))


def reader_name(engines: set[str]) -> Family | None:
    """The name a reading model may be reported under; None when the engine changed half way or never answered."""
    if not engines or (engines & NVIDIA_ENGINES and engines - NVIDIA_ENGINES):
        return None
    return "nvidia_tabular" if engines <= NVIDIA_ENGINES else "stand_in"


async def timed_answers(model: Model, rows: list[dict[str, Any]]) -> tuple[np.ndarray, float]:
    """The answers and the milliseconds per row."""
    started = time.perf_counter()
    answers = await model.answers(rows)
    return answers, (time.perf_counter() - started) * 1000 / len(rows)
