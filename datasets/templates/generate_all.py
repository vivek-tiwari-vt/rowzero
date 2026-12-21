#!/usr/bin/env python3
"""Deterministic seed-data generator for the six RowZero workspaces.

The output contract is in docs/02-TECHNICAL-SPEC.md. Run with --check to verify that the
files on disk are exactly what this script produces and that the data keeps its properties.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import random
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from template_specs import TEMPLATES

SEED = 20270311
OUT_DIR = Path(__file__).resolve().parent / "generated"
TARGET = "ground_truth_label"
SPLITS = ("anchors", "validation", "stream", "holdout")
N_ANCHORS, N_VALIDATION, N_STREAM, N_HOLDOUT = 32, 40, 200, 150
STREAM_ZERO_DAY_START = 120
HOLDOUT_ZERO_DAY_START = 97
LABEL_NOISE = 0.03
INFORMATIVE_NOTE_RATE = 0.5
CHANGE_IF_RISKY, CHANGE_IF_SAFE = 0.3, 0.12
ANCHOR_CHANGE_IF_RISKY = 0.5
EVIDENCE_PER_TEMPLATE = 3

Row = dict[str, Any]


def draw(rng: random.Random, spec: Any, vals: Row) -> Any:
    if callable(spec):
        return spec(rng, vals)
    if not isinstance(spec, tuple):
        return spec
    kind = spec[0]
    if kind == "u":
        return round(rng.uniform(spec[1], spec[2]), spec[3] if len(spec) > 3 else 1)
    if kind == "i":
        return rng.randint(spec[1], spec[2])
    if kind == "c":
        return rng.choices(spec[1], weights=spec[2] if len(spec) > 2 else None)[0]
    raise ValueError(f"unknown sampler {spec!r}")


def allowed(option: dict[str, Any], vals: Row) -> bool:
    return bool(eval(option["constraint_expr"], {"__builtins__": {}}, vals))


def make_row(
    t: dict[str, Any],
    rng: random.Random,
    regime: str,
    row_id: str,
    latent: str | None = None,
    force: tuple[str, Any] | None = None,
    risky_change: float = CHANGE_IF_RISKY,
) -> Row | None:
    """Draw one row. Returns None when a forced lever option is not allowed for the drawn row."""
    safe = t["safe_classes"]
    if latent is None:
        mix = t["mix"][regime]
        latent = rng.choices(list(mix), weights=list(mix.values()))[0]
    spec = {**t["base"], **t["by_class"].get(latent, {})}
    notes = t["notes"][latent]
    if regime == "zero_day":
        spec.update(t["zero_day"]["by_class"].get(latent, {}))
        notes = t["zero_day"]["notes"].get(latent, notes)

    vals: Row = {t["id_column"]: row_id}
    for col, sampler in spec.items():
        vals[col] = draw(rng, sampler, vals)
    levers = {lever["column"]: lever["options"] for lever in t["levers"]}
    for col, options in levers.items():
        vals.setdefault(col, options[0]["value"])

    risky = latent not in safe
    applied = force
    if applied is None and rng.random() < (risky_change if risky else CHANGE_IF_SAFE):
        pool = [
            (col, o["value"])
            for col, options in levers.items()
            for o in options
            if o["value"] != vals[col] and (risky or col not in spec) and allowed(o, vals)
        ]
        applied = rng.choice(pool) if pool else None

    outcome = latent
    changed = False
    if applied is not None:
        col, value = applied
        option = next(o for o in levers[col] if o["value"] == value)
        if not allowed(option, vals):
            return None
        changed = vals[col] != value
        vals[col] = value
        defuse = t["defuse"].get(col, {}).get(value, {}).get(latent, 0.0)
        if risky and changed and rng.random() < defuse:
            outcome = safe[0]

    note = rng.choice(notes if rng.random() < INFORMATIVE_NOTE_RATE else t["generic_notes"])
    if changed and rng.random() < 0.5:
        note += f"; operator set {applied[0]} to {applied[1]}"
    vals[t["free_text_column"]] = note
    for col, fn in t["pii"].items():
        vals[col] = fn(rng)
    if rng.random() < LABEL_NOISE:
        outcome = rng.choice([c for c in t["classes"] if c != outcome])
    if t["regression_column"]:
        vals[t["regression_column"]] = t["regression"](rng, vals, outcome)
    return {col: vals[col] for col in t["columns"]} | {TARGET: outcome}


def build_template(t: dict[str, Any]) -> dict[str, Any]:
    rngs = {split: random.Random(f"{SEED}:{t['slug']}:{split}") for split in SPLITS}
    classes = list(t["classes"])
    shifted = set(t["zero_day"]["by_class"])

    def one(split: str, row_id: str, regime: str, want: str | None = None, **kw: Any) -> Row:
        for _ in range(5000):
            row = make_row(t, rngs[split], regime, row_id, **kw)
            if row is not None and (want is None or row[TARGET] == want):
                return row
        raise RuntimeError(f"{t['slug']}: could not draw {want or kw} in regime {regime}")

    def regime_for(cls: str, i: int) -> str:
        return "zero_day" if cls in shifted and i % 2 == 0 else "baseline"

    prefix = t["id_prefix"]
    anchors: list[Row] = []

    def anchor_id() -> str:
        return f"{prefix}-A{len(anchors) + 1:03d}"

    for cls in classes:
        anchors.append(one("anchors", anchor_id(), regime_for(cls, 0), want=cls, latent=cls))
    for lever in t["levers"]:
        for option in lever["options"]:
            effect = t["defuse"].get(lever["column"], {}).get(option["value"], {})
            latent = max(effect, key=effect.get) if effect else None
            regime = regime_for(latent, 0) if latent else "baseline"
            force = (lever["column"], option["value"])
            anchors.append(one("anchors", anchor_id(), regime, latent=latent, force=force))
    i = 0
    while len(anchors) < N_ANCHORS:
        cls = classes[i % len(classes)]
        regime = regime_for(cls, i // len(classes))
        anchors.append(one("anchors", anchor_id(), regime, latent=cls, risky_change=ANCHOR_CHANGE_IF_RISKY))
        i += 1

    validation = [
        one("validation", f"{prefix}-V{i + 1:03d}", "zero_day" if i % 2 else "baseline")
        for i in range(N_VALIDATION)
    ]
    stream = [
        one("stream", f"{prefix}-S{i + 1:03d}", "zero_day" if i >= STREAM_ZERO_DAY_START else "baseline")
        for i in range(N_STREAM)
    ]
    holdout = [
        one("holdout", f"{prefix}-H{i + 1:03d}", "zero_day" if i >= HOLDOUT_ZERO_DAY_START else "baseline")
        for i in range(N_HOLDOUT)
    ]

    kind = t["evidence"][0]
    flagged = [r for r in stream[STREAM_ZERO_DAY_START:] if r[TARGET] not in t["safe_classes"]]
    evidence = [
        {
            "row_id": row[t["id_column"]],
            "split": "stream",
            "kind": kind,
            "image": f"evidence/{t['slug']}_{row[t['id_column']]}_{row_hash(row)}.png",
        }
        for row in flagged[:EVIDENCE_PER_TEMPLATE]
    ]
    return {
        "slug": t["slug"],
        "name": t["name"],
        "id_column": t["id_column"],
        "target_column": TARGET,
        "regression_column": t["regression_column"],
        "value_at_risk_column": t["value_at_risk_column"],
        "free_text_column": t["free_text_column"],
        "pii_columns": list(t["pii"]),
        "classes": classes,
        "safe_classes": t["safe_classes"],
        "class_descriptions": t["classes"],
        "column_descriptions": t["columns"],
        "natural_language_policy": t["policy"],
        "controllable_levers": t["levers"],
        "zero_day": {
            "description": t["zero_day"]["description"],
            "stream_start": STREAM_ZERO_DAY_START,
            "holdout_start": HOLDOUT_ZERO_DAY_START,
        },
        "evidence": evidence,
        "anchors": anchors,
        "validation": validation,
        "stream": stream,
        "holdout": holdout,
    }


def row_hash(row: Row) -> str:
    return hashlib.sha256(json.dumps(row, sort_keys=True).encode()).hexdigest()[:8]


def dump_template(tpl: dict[str, Any]) -> str:
    """JSON with one row per line, so diffs of tracked seed data stay readable."""
    head = json.dumps({k: v for k, v in tpl.items() if k not in SPLITS}, indent=1)
    parts = [head[: head.rstrip().rfind("}")].rstrip()]
    for split in SPLITS:
        rows = ",\n".join("  " + json.dumps(row) for row in tpl[split])
        parts.append(f',\n "{split}": [\n{rows}\n ]')
    return "".join(parts) + "\n}\n"


def dump_csv(rows: list[Row]) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue()


def note_only_accuracy(tpl: dict[str, Any]) -> float:
    """Holdout accuracy of a classifier that sees only the free-text note."""
    col = tpl["free_text_column"]
    seen: dict[str, Counter[str]] = defaultdict(Counter)
    overall: Counter[str] = Counter()
    for split in ("anchors", "validation", "stream"):
        for row in tpl[split]:
            seen[row[col]][row[TARGET]] += 1
            overall[row[TARGET]] += 1
    fallback = overall.most_common(1)[0][0]
    hits = sum(
        (seen[row[col]].most_common(1)[0][0] if row[col] in seen else fallback) == row[TARGET]
        for row in tpl["holdout"]
    )
    return hits / len(tpl["holdout"])


def check_properties(tpl: dict[str, Any]) -> list[str]:
    problems: list[str] = []

    def need(ok: bool, message: str) -> None:
        if not ok:
            problems.append(f"{tpl['slug']}: {message}")

    classes, columns = tpl["classes"], list(tpl["column_descriptions"])
    sizes = {s: len(tpl[s]) for s in SPLITS}
    need(
        sizes == dict(zip(SPLITS, (N_ANCHORS, N_VALIDATION, N_STREAM, N_HOLDOUT), strict=True)),
        f"split sizes are {sizes}",
    )
    ids = [row[tpl["id_column"]] for s in SPLITS for row in tpl[s]]
    need(len(ids) == len(set(ids)), "row ids repeat across splits")
    need(2 <= len(classes) <= 10, "class count is outside 2..10")
    need(set(tpl["safe_classes"]) < set(classes), "safe classes must be a strict subset of classes")
    for split in SPLITS:
        for row in tpl[split]:
            need(list(row) == columns + [TARGET], f"{split} row has columns {list(row)}")
            need(row[TARGET] in classes, f"unknown label {row[TARGET]!r}")
    need(
        {r[TARGET] for r in tpl["anchors"][: len(classes)]} == set(classes),
        "the first len(classes) anchors do not cover every class",
    )
    for split in ("validation", "stream", "holdout"):
        counts = Counter(r[TARGET] for r in tpl[split])
        need(set(counts) == set(classes), f"{split} is missing classes {set(classes) - set(counts)}")
        need(max(counts.values()) / len(tpl[split]) < 0.8, f"{split} is dominated by one class: {counts}")
    need(
        0.34 <= (N_HOLDOUT - tpl["zero_day"]["holdout_start"]) / N_HOLDOUT <= 0.36,
        "the zero-day share of holdout is not 35%",
    )
    for lever in tpl["controllable_levers"]:
        need(lever["column"] in columns, f"lever {lever['column']} is not a column")
        for option in lever["options"]:
            for split in ("anchors", "stream"):
                need(
                    any(r[lever["column"]] == option["value"] for r in tpl[split]),
                    f"lever option {lever['column']}={option['value']!r} never appears in {split}",
                )
    if tpl["regression_column"]:
        need(tpl["regression_column"] in columns, "regression column is not a column")
        values = [r[tpl["regression_column"]] for s in SPLITS for r in tpl[s]]
        need(all(isinstance(v, float) and v >= 0 for v in values), "regression values must be floats >= 0")
    labels_per_note: dict[str, set[str]] = defaultdict(set)
    for split in SPLITS:
        for row in tpl[split]:
            labels_per_note[row[tpl["free_text_column"]]].add(row[TARGET])
    shared = sum(len(v) > 1 for v in labels_per_note.values())
    need(shared >= 5, f"only {shared} note texts occur under more than one label")
    need(note_only_accuracy(tpl) < 0.85, "the free-text note alone predicts the label too well")
    need(len(tpl["evidence"]) == EVIDENCE_PER_TEMPLATE, f"{len(tpl['evidence'])} evidence rows")
    return problems


def generate() -> tuple[dict[str, str], list[dict[str, Any]]]:
    """Returns ({relative path: text}, [template dicts])."""
    templates = [build_template(t) for t in TEMPLATES]
    files: dict[str, str] = {}
    for tpl in templates:
        files[f"{tpl['slug']}.json"] = dump_template(tpl)
        files[f"{tpl['slug']}_stream.csv"] = dump_csv(tpl["stream"])
    manifest = {
        "seed": SEED,
        "templates": [
            {
                "slug": tpl["slug"],
                "name": tpl["name"],
                "classes": len(tpl["classes"]),
                **{s: len(tpl[s]) for s in SPLITS},
                "evidence": [e["image"] for e in tpl["evidence"]],
            }
            for tpl in templates
        ],
        "connect_samples": sorted(f"connect_samples/{name}.png" for name in connect_sample_jobs(templates)),
    }
    files["manifest.json"] = json.dumps(manifest, indent=1) + "\n"
    return files, templates


def connect_sample_jobs(templates: list[dict[str, Any]]) -> dict[str, tuple[str, Any]]:
    by_slug = {tpl["slug"]: tpl for tpl in templates}
    supply, saas, cnc = (
        by_slug["supply_chain_tariff"],
        by_slug["saas_churn_guard"],
        by_slug["cnc_yield_guard"],
    )
    table_cols = [
        "shipment_id",
        "hs_tariff_code",
        "cargo_value_usd",
        "entry_hub",
        "port_vessel_queue",
        TARGET,
    ]
    return {
        "table_shipments": (
            "table",
            (table_cols, [[r[c] for c in table_cols] for r in supply["stream"][:8]]),
        ),
        "memo_policy": ("card", ("#ops-floor  ·  shift lead", cnc["natural_language_policy"])),
        "dashboard_churn": (
            "bars",
            ("Accounts by status, last 200 events", Counter(r[TARGET] for r in saas["stream"])),
        ),
    }


def image_jobs(templates: list[dict[str, Any]]) -> dict[str, tuple[str, Any]]:
    """{relative png path: (kind, payload)}; payloads never include PII columns."""
    jobs: dict[str, tuple[str, Any]] = {}
    specs = {t["slug"]: t for t in TEMPLATES}
    for tpl in templates:
        kind, title, payload_fn = specs[tpl["slug"]]["evidence"]
        rows = {r[tpl["id_column"]]: r for r in tpl["stream"]}
        for item in tpl["evidence"]:
            row = {
                k: v for k, v in rows[item["row_id"]].items() if k not in tpl["pii_columns"] and k != TARGET
            }
            jobs[item["image"]] = (kind, (f"{title} · {item['row_id']}", payload_fn(row)))
    for name, job in connect_sample_jobs(templates).items():
        jobs[f"connect_samples/{name}.png"] = job
    return jobs


def render(path: Path, kind: str, payload: Any) -> None:
    import textwrap

    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    rng = random.Random(f"{SEED}:{path.name}")
    fig, ax = plt.subplots(figsize=(6.4, 3.6), dpi=100)
    if kind == "series":
        title, (ylabel, level, drift, threshold) = payload
        ys = [level + drift * (i / 47) ** 2 + rng.gauss(0, abs(drift) * 0.04 + 0.02) for i in range(48)]
        ax.plot(range(48), ys, color="#1f6feb")
        ax.axhline(threshold, color="#d1242f", linestyle="--", label=f"limit {threshold:g}")
        ax.set(title=title, xlabel="reading", ylabel=ylabel)
        ax.legend(loc="upper left")
    elif kind == "spectrogram":
        title, harmonic = payload
        grid = [[rng.random() * 0.35 for _ in range(96)] for _ in range(48)]
        for band in (30, 31, 15):
            for x in range(96):
                grid[band][x] += harmonic * (0.6 + 0.4 * rng.random())
        ax.imshow(grid, aspect="auto", origin="lower", cmap="magma", extent=(0, 96, 0, 12))
        ax.set(title=title, xlabel="time (s)", ylabel="frequency (kHz)")
    elif kind == "bars":
        title, counts = payload
        ax.barh(list(counts), list(counts.values()), color="#1f6feb")
        ax.set(title=title, xlabel="events")
    elif kind == "table":
        cols, cells = payload
        ax.axis("off")
        table = ax.table(cellText=cells, colLabels=cols, loc="center")
        table.auto_set_font_size(False)
        table.set_fontsize(7)
        table.auto_set_column_width(list(range(len(cols))))
    elif kind == "card":
        title, body = payload
        ax.axis("off")
        text = body if isinstance(body, str) else "\n".join(f"{k}: {v}" for k, v in body.items())
        ax.text(0.02, 0.95, title, fontsize=12, fontweight="bold", va="top")
        wrapped = "\n".join(textwrap.fill(line, 78) for line in text.split("\n"))
        ax.text(0.02, 0.8, wrapped, fontsize=9, va="top", family="monospace")
    else:
        raise ValueError(f"unknown evidence kind {kind!r}")
    fig.tight_layout()
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, metadata={"Software": None})
    plt.close(fig)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify files on disk; write nothing")
    args = parser.parse_args()

    files, templates = generate()
    images = image_jobs(templates)
    problems = [p for tpl in templates for p in check_properties(tpl)]

    if args.check:
        for rel, text in files.items():
            path = OUT_DIR / rel
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                problems.append(f"{rel} is missing or differs from the generator output; run `make seed`")
        on_disk = {p.relative_to(OUT_DIR).as_posix() for p in OUT_DIR.rglob("*.png")}
        problems += [f"{rel} is missing; run `make seed`" for rel in sorted(set(images) - on_disk)]
        problems += [
            f"{rel} is not referenced by any template; delete it" for rel in sorted(on_disk - set(images))
        ]
    else:
        if problems:
            print("\n".join(f"[FAIL] {p}" for p in problems))
            return 1
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        for rel, text in files.items():
            (OUT_DIR / rel).write_text(text, encoding="utf-8")
        for rel, (kind, payload) in images.items():
            if not (OUT_DIR / rel).exists():
                render(OUT_DIR / rel, kind, payload)
        for stale in OUT_DIR.rglob("*.png"):
            if stale.relative_to(OUT_DIR).as_posix() not in images:
                stale.unlink()

    for tpl in templates:
        counts = Counter(r[TARGET] for r in tpl["holdout"])
        print(
            f"[{'CHECK' if args.check else 'WROTE'}] {tpl['slug']}: {len(tpl['classes'])} classes, "
            f"{' / '.join(str(len(tpl[s])) for s in SPLITS)} rows, "
            f"holdout majority {max(counts.values()) / N_HOLDOUT:.2f}, note-only accuracy {note_only_accuracy(tpl):.2f}"
        )
    if problems:
        print("\n".join(f"[FAIL] {p}" for p in problems))
        return 1
    print(f"=== {len(templates)} templates, {len(images)} images: OK ===")
    return 0


if __name__ == "__main__":
    sys.exit(main())
