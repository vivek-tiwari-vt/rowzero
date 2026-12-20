import json
import os
from pathlib import Path
from typing import Any

import pytest

from adapters.tabular_foundation import select_engine
from checkpoint_store import CheckpointStore, MemoryObjects
from contracts import GPUContextBundle
from worker import Worker

GENERATED = Path(__file__).resolve().parents[3] / "datasets" / "templates" / "generated"
SLUGS = [
    "fintech_checkout",
    "supply_chain_tariff",
    "clinical_readmission",
    "saas_churn_guard",
    "nebius_gpu_finops",
    "cnc_yield_guard",
]
HYBRID_SLUGS = ["supply_chain_tariff", "nebius_gpu_finops"]


def load_template(slug: str) -> dict[str, Any]:
    return json.loads((GENERATED / f"{slug}.json").read_text())


def feature_kinds(template: dict[str, Any]) -> dict[str, str]:
    """What the API's profiler will send: no id, PII or outcome columns."""
    dropped = {
        template["id_column"],
        template["target_column"],
        template["regression_column"],
        *template["pii_columns"],
    }
    kinds = {}
    for column in template["anchors"][0]:
        if column in dropped:
            continue
        values = [row[column] for row in template["anchors"]]
        if column == template["free_text_column"]:
            kinds[column] = "free_text"
        elif all(isinstance(value, int | float) and not isinstance(value, bool) for value in values):
            kinds[column] = "numeric"
        else:
            kinds[column] = "categorical"
    return kinds


def bundle_payload(slug: str, **overrides: Any) -> dict[str, Any]:
    template = load_template(slug)
    target = template["target_column"]
    payload = {
        "workspace_id": slug,
        "policy_version": 1,
        "task_type": "hybrid" if template["regression_column"] else "classification",
        "target_column": target,
        "regression_column": template["regression_column"],
        "natural_language_policy": template["natural_language_policy"],
        "column_descriptions": template["column_descriptions"],
        "class_descriptions": template["class_descriptions"],
        "safe_classes": template["safe_classes"],
        "column_kinds": feature_kinds(template),
        "anchors": [
            {"row_data": {key: value for key, value in row.items() if key != target}, "label": row[target]}
            for row in template["anchors"]
        ],
    }
    return payload | overrides


def bundle_for(slug: str, **overrides: Any) -> GPUContextBundle:
    return GPUContextBundle.model_validate(bundle_payload(slug, **overrides))


def rows_of(slug: str, split: str) -> list[dict[str, Any]]:
    template = load_template(slug)
    return [
        {key: value for key, value in row.items() if key != template["target_column"]}
        for row in template[split]
    ]


def pytest_report_header() -> str:
    return f"engine under test: {select_engine(os.environ.get('GPU_EXECUTION_BACKEND', 'auto')).label}"


@pytest.fixture(scope="session")
def engine():
    return select_engine(os.environ.get("GPU_EXECUTION_BACKEND", "auto"))


@pytest.fixture
def worker(engine) -> Worker:
    return Worker(engine, CheckpointStore(MemoryObjects()))
