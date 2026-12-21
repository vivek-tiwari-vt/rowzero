#!/usr/bin/env python3
"""CPU smoke test of sdm.models.KumoTabular(size="small") on the seeded workspaces.

It answers the questions the worker adapter depends on (docs/07 §7): load time, memory, latency,
whether predictions repeat, whether query rows may be converted apart from the anchors, how an
unseen category behaves, whether lever changes move P(safe), and the quantile column names.
Exit code 1 means an API assumption broke; missing the speed/memory bar only prints MISS.
"""

from __future__ import annotations

import inspect
import json
import resource
import sys
import time
from importlib.metadata import version
from pathlib import Path

import pandas as pd
import sdm
import torch

SEEDS = Path(__file__).resolve().parents[1] / "datasets" / "templates" / "generated"
MAX_RSS_GB, MAX_PREDICT_S = 2.5, 1.5
N_QUERY = 65


def load(slug: str) -> tuple[dict, pd.DataFrame, pd.DataFrame, list[str]]:
    tpl = json.loads((SEEDS / f"{slug}.json").read_text(encoding="utf-8"))
    skipped = {tpl["id_column"], tpl["free_text_column"], *tpl["pii_columns"]}
    features = [c for c in tpl["column_descriptions"] if c not in skipped and c != tpl["regression_column"]]
    return tpl, pd.DataFrame(tpl["anchors"]), pd.DataFrame(tpl["holdout"][:N_QUERY]), features


def to_table(df: pd.DataFrame, categorical: list[str]) -> sdm.TableTensor:
    overrides = {c: "categorical" for c in categorical if c in df.columns}
    return sdm.TableTensor.from_pandas(df=df, stypes=sdm.infer_stypes(df, overrides=overrides), device="cpu")


def timed(fn):
    start = time.perf_counter()
    out = fn()
    return out, round(time.perf_counter() - start, 3)


def peak_rss_gb() -> float:
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(rss / (1024**3 if sys.platform == "darwin" else 1024**2), 2)


def main() -> int:
    report: dict[str, object] = {"sdm": version("structured-data-models"), "torch": torch.__version__}
    failures: list[str] = []

    tpl, anchors, queries, features = load("fintech_checkout")
    target, safe = tpl["target_column"], tpl["safe_classes"]
    categorical = [c for c in features if not pd.api.types.is_numeric_dtype(anchors[c])] + [target]

    joint = to_table(pd.concat([anchors, queries], ignore_index=True)[features + [target]], categorical)
    context, query = joint[: len(anchors)], joint[len(anchors) :]

    model, report["load_s"] = timed(
        lambda: sdm.models.KumoTabular(task="classification", size="small", device="cpu")
    )
    report["fit_signature"] = str(inspect.signature(model.fit))
    report["predict_signature"] = str(inspect.signature(model.predict))
    _, report["fit_32_anchors_s"] = timed(
        lambda: model.fit(x=context.drop_columns(target), y=context[target], num_estimators=8)
    )
    x_query = query.drop_columns(target)
    probs, report["predict_65_rows_s"] = timed(lambda: model.predict(x_query).to_pandas())
    _, report["predict_1_row_s"] = timed(lambda: model.predict(x_query[:1]))

    report["probability_columns"] = [str(c) for c in probs.columns]
    if set(report["probability_columns"]) != set(tpl["classes"]):
        failures.append("probability columns are not the class names")
    if (probs.sum(axis=1) - 1).abs().max() > 1e-4:
        failures.append("class probabilities do not sum to 1")
    predicted = probs.idxmax(axis=1).to_numpy()
    truth = queries[target].to_numpy()
    report["accuracy_65_rows"] = round(float((predicted == truth).mean()), 3)
    report["majority_share_65_rows"] = round(float(queries[target].value_counts(normalize=True).iloc[0]), 3)

    again = model.predict(x_query).to_pandas()
    report["repeat_predict_max_abs_diff"] = float((again[probs.columns] - probs).abs().to_numpy().max())

    apart = model.predict(to_table(queries[features], categorical)).to_pandas()
    report["separately_converted_max_abs_diff"] = float((apart[probs.columns] - probs).abs().to_numpy().max())

    unseen = queries[features].head(1).assign(auth_challenge="hardware_key")
    try:
        out = model.predict(to_table(unseen, categorical)).to_pandas()
        report["unseen_category"] = f"predicts; probabilities sum to {float(out.sum(axis=1).iloc[0]):.4f}"
    except (ValueError, KeyError, IndexError, RuntimeError, TypeError) as exc:
        report["unseen_category"] = f"raises {type(exc).__name__}: {exc}"

    risky = queries[(~queries[target].isin(safe)) & (queries["auth_challenge"] == "none")].head(8)
    variants = pd.concat(
        [risky[features], risky[features].assign(auth_challenge="biometric_3ds"), anchors[features]],
        ignore_index=True,
    )
    lever_probs = model.predict(to_table(variants, categorical)[: 2 * len(risky)]).to_pandas()
    p_safe = lever_probs[safe].sum(axis=1).to_numpy()
    report["p_safe_before_vs_after_biometric_3ds"] = [
        (round(float(a), 3), round(float(b), 3))
        for a, b in zip(p_safe[: len(risky)], p_safe[len(risky) :], strict=True)
    ]
    model.clear()

    tpl, anchors, queries, features = load("supply_chain_tariff")
    target = tpl["regression_column"]
    categorical = [c for c in features if not pd.api.types.is_numeric_dtype(anchors[c])]
    joint = to_table(pd.concat([anchors, queries], ignore_index=True)[features + [target]], categorical)
    context, query = joint[: len(anchors)], joint[len(anchors) :]
    regressor, report["regression_load_s"] = timed(
        lambda: sdm.models.KumoTabular(task="regression", size="small", device="cpu")
    )
    regressor.fit(x=context.drop_columns(target), y=context[target], num_estimators=8)
    quantiles, report["regression_predict_65_rows_s"] = timed(
        lambda: regressor.predict(query.drop_columns(target)).to_pandas()
    )
    report["quantile_columns"] = (
        f"{len(quantiles.columns)} columns, {quantiles.columns[0]} .. {quantiles.columns[-1]}"
    )
    if not {"q100", "q500", "q900"} <= set(quantiles.columns):
        failures.append("quantile columns q100/q500/q900 are missing")
    else:
        ordered = (quantiles["q100"] <= quantiles["q500"]) & (quantiles["q500"] <= quantiles["q900"])
        if not ordered.all():
            failures.append("p10 <= p50 <= p90 does not hold for every row")
        report["median_abs_error_hrs"] = round(float((quantiles["q500"] - queries[target]).abs().median()), 2)

    report["peak_rss_gb"] = peak_rss_gb()
    print(json.dumps(report, indent=2))
    within_bar = report["peak_rss_gb"] <= MAX_RSS_GB and report["predict_65_rows_s"] <= MAX_PREDICT_S
    print(
        f"[{'PASS' if within_bar else 'MISS'}] bar: peak RSS <= {MAX_RSS_GB} GB and 65-row predict <= {MAX_PREDICT_S} s"
    )
    for failure in failures:
        print(f"[FAIL] {failure}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
