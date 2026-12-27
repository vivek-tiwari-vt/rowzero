"""Made-up rows (spec 6.3) and how alike they are to the real ones."""

from collections import Counter
from collections.abc import Callable
from itertools import combinations
from typing import Any

import numpy as np
from scipy.stats import ks_2samp, norm, rankdata
from sklearn.decomposition import PCA
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import make_pipeline
from threadpoolctl import threadpool_limits

from app.schemas.workshop import ColumnMatch, MadeUpReport, MapPoint, Origin, ShapeBin
from app.services.workshop.models import SEED, THREADS, preprocess, table
from app.services.workshop.pool import MAX_LEARN_ROWS, key, number, plain

PER_PROBLEM = 20
MOST_FOR_NUMBERS = 100
SHRINK = 0.2
BINS = 8
MOST_BINS = 10
MAP_POINTS = 300


def make(
    kinds: dict[str, str],
    rows: list[dict[str, Any]],
    answers: list[Any],
    numeric: bool,
    copied: Callable[[dict[str, Any], Any], bool],
    most: int = MOST_FOR_NUMBERS,
    *,
    distinct: bool = True,
) -> tuple[list[dict[str, Any]], list[Any]]:
    """New rows from `rows`, per problem (all together for a number answer), at most `most` for each,
    leaving out those `copied` names."""
    rng = np.random.default_rng(SEED)
    # Old model recipes must reproduce their original rows, including repeats, when refitted.
    inputs = {name: kind for name, kind in kinds.items() if kind != "free_text"}
    seen = {key(row, inputs) for row in rows} if distinct else set()
    groups: dict[Any, list[int]] = {}
    for i, answer in enumerate(answers):
        groups.setdefault(None if numeric else answer, []).append(i)
    made_rows, made_answers = [], []
    for answer, members in groups.items():
        count = min(most, min(len(members), MOST_FOR_NUMBERS) if numeric else PER_PROBLEM)
        if len(members) < 2 or count < 1:
            continue
        columns = {
            name: [number(rows[i].get(name)) for i in members]
            for name, kind in kinds.items()
            if kind == "numeric"
        }
        if numeric:
            columns[None] = [float(answers[i]) for i in members]
        drawn = copula(list(columns.values()), count, rng)
        for n, source in enumerate(rng.integers(len(members), size=count)):
            row = dict(rows[members[source]]) | {name: drawn[c][n] for c, name in enumerate(columns) if name}
            said = drawn[-1][n] if numeric else answer
            if copied(row, said):
                continue
            if distinct:
                identity = key(row, inputs)
                if identity in seen:
                    continue
                seen.add(identity)
            made_rows.append(row)
            made_answers.append(said)
    return made_rows, made_answers


def most_per_problem(answers: list[Any], numeric: bool) -> int:
    """How many made-up rows each problem may have beside all the real ones, within what a model reads."""
    return max(0, MAX_LEARN_ROWS - len(answers)) // (1 if numeric else len(set(answers)))


def copula(columns: list[list[float | None]], count: int, rng: np.random.Generator) -> list[list[Any]]:
    """Ranks joined by a shrunk Gaussian copula, values read back from each column's own range."""
    if not columns:
        return []
    size = len(columns[0])
    scores = np.zeros((size, len(columns)))
    for c, column in enumerate(columns):
        known = [i for i, value in enumerate(column) if value is not None]
        if known:
            ranks = rankdata([column[i] for i in known])
            scores[known, c] = norm.ppf((ranks - 0.5) / len(known))
    spread = scores.std(axis=0)
    spread[spread == 0] = 1.0
    centred = (scores - scores.mean(axis=0)) / spread
    together = (1 - SHRINK) * (centred.T @ centred) / size + SHRINK * np.eye(len(columns))
    np.fill_diagonal(together, 1.0)
    chances = norm.cdf(rng.multivariate_normal(np.zeros(len(columns)), together, count, method="eigh"))
    drawn = []
    for c, column in enumerate(columns):
        real = np.array([value for value in column if value is not None], dtype=float)
        if not len(real):
            drawn.append([None] * count)
            continue
        values = np.quantile(real, chances[:, c])
        if np.all(real == np.round(real)):
            values = np.round(values)
        missing = rng.random(count) < 1 - len(real) / size
        drawn.append([None if gone else float(v) for v, gone in zip(values, missing, strict=True)])
    return drawn


def shares(real: list[Any], made: list[Any]) -> tuple[list[str], np.ndarray, np.ndarray]:
    counted = [Counter(real), Counter(made)]
    labels = sorted(set(real) | set(made), key=lambda v: (-counted[0][v] - counted[1][v], str(v)))
    both = [np.array([c[v] for v in labels]) / max(1, sum(c.values())) for c in counted]
    return [str(v) for v in labels], both[0], both[1]


def column_match(name: str, kind: str, real: list[dict], made: list[dict]) -> ColumnMatch:
    a, b = ([plain(row.get(name), kind) for row in rows] for rows in (real, made))
    if kind == "numeric":
        a, b = ([v for v in cells if v is not None] for cells in (a, b))
        if not a or not b:
            return ColumnMatch(column=name, match=float(not a and not b), bins=[])
        edges = np.histogram_bin_edges(a + b, BINS)
        in_real, in_made = (np.histogram(cells, edges)[0] / len(cells) for cells in (a, b))
        labels = [f"{low:g} to {high:g}" for low, high in zip(edges[:-1], edges[1:], strict=True)]
        match = 1 - ks_2samp(a, b).statistic
    else:
        labels, in_real, in_made = shares([v or "" for v in a], [v or "" for v in b])
        match = 1 - np.abs(in_real - in_made).sum() / 2
    bins = [
        ShapeBin(label=label, real=float(r), made_up=float(m))
        for label, r, m in zip(labels, in_real, in_made, strict=True)
    ]
    return ColumnMatch(column=name, match=float(np.clip(match, 0, 1)), bins=bins[:MOST_BINS])


def pair_match(kinds: dict[str, str], real: list[dict], made: list[dict]) -> float:
    """1 minus the mean total variation of every pair of columns, numbers cut at the real quartiles."""
    cut = []
    for name, kind in kinds.items():
        a, b = ([plain(row.get(name), kind) for row in rows] for rows in (real, made))
        if kind == "numeric":
            known = [v for v in a if v is not None]
            edges = np.quantile(known, [0.25, 0.5, 0.75]) if known else []
            a, b = ([-1 if v is None else int(np.searchsorted(edges, v)) for v in cells] for cells in (a, b))
        cut.append((a, b))
    matches = []
    for (a1, b1), (a2, b2) in combinations(cut, 2):
        _, in_real, in_made = shares(list(zip(a1, a2, strict=True)), list(zip(b1, b2, strict=True)))
        matches.append(1 - np.abs(in_real - in_made).sum() / 2)
    return float(np.mean(matches)) if matches else 1.0


def told_apart(kinds: dict[str, str], real: list[dict], made: list[dict]) -> float:
    if min(len(real), len(made)) < 5:
        return 0.5
    is_made = [0] * len(real) + [1] * len(made)
    model = make_pipeline(
        preprocess(kinds), RandomForestClassifier(60, random_state=SEED, min_samples_leaf=3)
    )
    folds = StratifiedKFold(5, shuffle=True, random_state=SEED)
    with threadpool_limits(THREADS):
        chances = cross_val_predict(
            model, table(real + made, kinds), is_made, cv=folds, method="predict_proba"
        )
    return float(roc_auc_score(is_made, chances[:, 1]))


def report(
    kinds: dict[str, str],
    real: list[dict[str, Any]],
    made: list[dict[str, Any]],
    score_without: float,
    score_with: float,
    used: bool,
) -> MadeUpReport:
    """The figures of one batch. `kinds` without free text."""
    originals = {key(row, kinds) for row in real}
    return MadeUpReport(
        method="pattern",
        rows=len(made),
        columns=[column_match(name, kind, real, made) for name, kind in kinds.items()],
        pair_match=pair_match(kinds, real, made),
        told_apart=told_apart(kinds, real, made),
        exact_copies=sum(key(row, kinds) in originals for row in made),
        score_without=score_without,
        score_with=score_with,
        used=used,
        sample=[{name: row.get(name) for name in kinds} for row in made[:5]],
    )


def flat_map(
    kinds: dict[str, str], rows: list[dict[str, Any]], problems: list[str], origins: list[Origin]
) -> list[MapPoint]:
    """At most 300 rows on the two directions in which the prepared inputs differ most."""
    if len(rows) < 2:
        return []
    shown = sorted(np.random.default_rng(SEED).permutation(len(rows))[:MAP_POINTS])
    with threadpool_limits(THREADS):
        inputs = preprocess(kinds).fit_transform(table(rows, kinds))
        flat = PCA(min(2, inputs.shape[1]), random_state=SEED).fit_transform(inputs)
    flat = np.pad(flat, ((0, 0), (0, 2 - flat.shape[1])))
    return [
        MapPoint(x=float(flat[i, 0]), y=float(flat[i, 1]), problem=problems[i], origin=origins[i])
        for i in shown
    ]
