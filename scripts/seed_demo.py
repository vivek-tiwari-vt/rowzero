"""Fills a demo profile by driving a running RowZero API: settings, scored rows, a person's answers, stored Arena runs and two model improvement runs. Safe to run again: it tops up and never duplicates. Standard library only.

uv run --python 3.12 scripts/seed_demo.py [--api URL] [--rows N] [--budgets 4,8,16,32]
"""

import argparse
import json
import random
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

TEMPLATES = Path(__file__).resolve().parents[1] / "datasets" / "templates" / "generated"
OPEN_RUN = ("running", "needs_you")
STALL_S = 120
ARENA_TIMEOUT_S = 900


class ApiError(Exception):
    def __init__(self, status: int, detail: str, retry_after: int = 0) -> None:
        super().__init__(f"HTTP {status}: {detail}")
        self.status, self.retry_after = status, retry_after


def parse_sse(lines):
    """(event, data) pairs from the text lines of a server-sent event stream."""
    event, data = None, []
    for line in lines:
        line = line.rstrip("\r\n")
        if not line:
            if event is not None:
                yield event, json.loads("\n".join(data))
            event, data = None, []
        elif line.startswith("event:"):
            event = line[6:].strip()
        elif line.startswith("data:"):
            data.append(line[5:].removeprefix(" "))


def budgets_to_run(budgets: list[int], runs: list[dict]) -> list[int]:
    stored = {run["anchor_count"] for run in runs}
    return [budget for budget in budgets if budget not in stored]


def rule(outcome: str, field: str, op: str, value, column: str | None = None) -> dict:
    return {"outcome": outcome, "conditions": [{"field": field, "column": column, "op": op, "value": value}]}


# Per business: how much it may do alone, and what a person there would add to that (docs/08 section 3).
SETTINGS = {
    "fintech_checkout": (
        "autonomous",
        25,
        [
            rule("ask_person", "at_stake_usd", "over", 250),
            rule("ask_person", "column", "is", "enterprise", "account_tier"),
        ],
    ),
    "nebius_gpu_finops": (
        "autonomous",
        25,
        [
            rule("ask_person", "problem", "is", "preemption_sla_violation_risk"),
            rule("ask_person", "column", "is", "prod_realtime_inference", "workload_kind"),
        ],
    ),
    "saas_churn_guard": ("autonomous", 250, [rule("ask_person", "certainty", "under", 0.6)]),
    "supply_chain_tariff": (
        "autonomous",
        200,
        [rule("ask_person", "column", "is", "HS-3002-BIO", "hs_tariff_code")],
    ),
    "cnc_yield_guard": ("autonomous", 200, [rule("ask_person", "unusual_score", "over", 0.5)]),
    "clinical_readmission": ("copilot", 25, [rule("ask_person", "at_stake_usd", "over", 12000)]),
}
WORKSHOP = ("fintech_checkout", "supply_chain_tariff")
SEED = "rowzero-week"
# A person leaves this many waiting; the model's own workflow starts by itself at 10 corrections.
LEFT_WAITING, CORRECTED = (5, 12), (3, 5)


def answers_for(
    waiting: list[dict], endings: dict[str, str], safe: list[str], seed: str, answered_before: bool = False
) -> list[tuple]:
    """What a person answers: (decision id, approve or decline, the right problem when they correct it).

    The seed picks which orders, never their results; the answer follows how the order truly ended.
    The number left waiting is drawn from 5 to 12, and is 5 when no more than 12 wait. A business a person
    has been to is left alone once no more than 12 wait, so that a second run answers nothing.
    """
    chance = random.Random(seed)
    fewest, most = LEFT_WAITING
    if len(waiting) <= (most if answered_before else fewest):
        return []
    in_order = sorted(waiting, key=lambda d: (d["created_at"], d["id"]))
    left = chance.randint(fewest, most) if len(in_order) > most else fewest
    answered = chance.sample(in_order, len(in_order) - left)
    wrong = [
        d for d in answered if endings.get(d["external_row_id"], d["predicted_class"]) != d["predicted_class"]
    ]
    corrected = {d["id"] for d in chance.sample(wrong, min(len(wrong), chance.randint(*CORRECTED)))}
    return [
        (
            d["id"],
            "decline" if endings.get(d["external_row_id"]) in safe else "approve",
            endings[d["external_row_id"]] if d["id"] in corrected else None,
        )
        for d in answered
    ]


def every_decision(api: str, slug: str) -> list[dict]:
    found, after = [], ""
    while True:
        query = "?limit=100" + (f"&after={after}" if after else "")
        page = call(api, "GET", f"/workspaces/{slug}/decisions{query}")
        found += page["decisions"]
        after = page["next"]
        if not after:
            return found


def apply_settings(api: str, slug: str) -> None:
    mode, limit, rules = SETTINGS[slug]
    policy = call(api, "GET", f"/workspaces/{slug}")["policy"]
    if (policy["execution_mode"], policy["auto_approve_max_cost_usd"]) != (mode, limit):
        body = {"execution_mode": mode, "auto_approve_max_cost_usd": limit}
        call(api, "PUT", f"/workspaces/{slug}/policy", body)
    have = [
        (r["outcome"], [(c["field"], c["column"], c["op"], c["value"]) for c in r["conditions"]])
        for r in call(api, "GET", f"/workspaces/{slug}/automations")
    ]
    for wanted in rules:
        key = (
            wanted["outcome"],
            [(c["field"], c["column"], c["op"], c["value"]) for c in wanted["conditions"]],
        )
        if key not in have:
            call(api, "POST", f"/workspaces/{slug}/automations", wanted)
    print(f"  settings: {mode}, limit ${limit}, {len(rules)} rule(s)")


def answer_waiting(api: str, slug: str) -> None:
    template = json.loads((TEMPLATES / f"{slug}.json").read_text(encoding="utf-8"))
    endings = {str(row[template["id_column"]]): row[template["target_column"]] for row in template["stream"]}
    decisions = every_decision(api, slug)
    waiting = [d for d in decisions if d["execution_status"] == "awaiting_approval"]
    before = any(d["execution_status"] in ("approved", "declined") for d in decisions)
    answers = answers_for(waiting, endings, template["safe_classes"], f"{SEED}:{slug}", before)
    worse = 0
    for decision_id, verb, label in answers:
        body = {"action_index": 0} if verb == "approve" else None
        call(api, "POST", f"/decisions/{decision_id}/{verb}", body)
        if label:
            lift = call(api, "POST", f"/decisions/{decision_id}/feedback", {"corrected_label": label})
            worse += (
                None not in (lift["f1_before"], lift["f1_after"]) and lift["f1_after"] < lift["f1_before"]
            )
    verbs = [verb for _, verb, _ in answers]
    print(
        f"  answers: {verbs.count('approve')} approved, {verbs.count('decline')} declined, "
        f"{sum(label is not None for *_, label in answers)} corrected ({worse} made the model worse)"
    )


def workflow_runs(api: str, slug: str) -> list[dict]:
    return call(api, "GET", f"/workspaces/{slug}/workflow-runs")


def finish(api: str, slug: str, run: dict, go: bool) -> dict:
    """Waits for a run to end, answering `go` wherever it asks."""
    deadline = time.monotonic() + ARENA_TIMEOUT_S
    while run["status"] in OPEN_RUN:
        if run["status"] == "needs_you":
            run = call(api, "POST", f"/workflow-runs/{run['id']}/answer", {"go": go})
        if time.monotonic() > deadline:
            raise SystemExit(f"{slug}: the run {run['kind']} did not finish in {ARENA_TIMEOUT_S} s.")
        time.sleep(1)
        run = call(api, "GET", f"/workflow-runs/{run['id']}")
    return run


def clear_the_way(api: str, slug: str) -> None:
    """A visitor may have pressed Stop or left a run open; neither may end the seed."""
    if any(w["is_stopped"] for w in call(api, "GET", "/workspaces") if w["slug"] == slug):
        call(api, "PUT", f"/workspaces/{slug}/stop", {"is_stopped": False})
    for run in workflow_runs(api, slug):
        # An open improvement run is the seed's own to finish, in `improve`.
        if run["kind"] != "improve_models" and run["status"] in OPEN_RUN:
            finish(api, slug, run, go=False)


def improve(api: str, slug: str) -> None:
    """One finished run of "keep my models fresh"; a run that asks is told yes."""
    runs = [r for r in workflow_runs(api, slug) if r["kind"] == "improve_models"]
    if any(run["status"] == "done" for run in runs):
        return
    open_runs = [r for r in runs if r["status"] in OPEN_RUN]
    run = (
        open_runs[0]
        if open_runs
        else call(api, "POST", f"/workspaces/{slug}/workflows/improve_models/run", {})
    )
    run = finish(api, slug, run, go=True)
    exam = next((s["facts"].get("results", []) for s in run["steps"] if s["name"] == "final_exam"), [])
    scores = ", ".join(
        f"{r['job']}: new model {r['new']:.1f}, live {r['live']:.1f} ({r['outcome']})"
        for r in exam
        if None not in (r["new"], r["live"])
    )
    print(f"  improvement run: {run['status']}. {scores}")


def holdings(api: str, slug: str) -> tuple:
    decisions = every_decision(api, slug)
    status = [d["execution_status"] for d in decisions]
    runs = call(api, "GET", f"/workspaces/{slug}/workflow-runs")
    return (
        slug,
        len(decisions),
        status.count("auto_executed"),
        status.count("approved"),
        status.count("declined"),
        sum(d["ground_truth_label"] is not None for d in decisions),
        status.count("awaiting_approval"),
        len(call(api, "GET", f"/workspaces/{slug}/arena/runs")),
        sum(run["status"] == "done" for run in runs),
    )


def call(api: str, method: str, path: str, body: dict | None = None, timeout: float = 60):
    request = urllib.request.Request(
        api + path,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise ApiError(error.code, error.read().decode(errors="replace")) from error
    except urllib.error.URLError as error:
        raise SystemExit(f"The API at {api} is not reachable ({error.reason}).") from error


def check_health(api: str) -> None:
    health = call(api, "GET", "/health")
    if not health["gpu_worker"]["connected"]:
        raise SystemExit("The API is up but the GPU worker is not connected: start it with make worker-kumo.")


def fill_rows(api: str, slug: str, target: int) -> dict:
    detail = call(api, "GET", f"/workspaces/{slug}")
    if detail["kpis"]["rows_scored"] >= target:
        return detail
    print(f"  rows: {detail['kpis']['rows_scored']} scored, streaming up to {target}")
    call(api, "POST", f"/workspaces/{slug}/stream/control", {"action": "start", "speed_ms": 50})
    last, moved_at = -1, time.monotonic()
    while True:
        time.sleep(1)
        detail = call(api, "GET", f"/workspaces/{slug}")
        scored, stream = detail["kpis"]["rows_scored"], detail["stream"]
        if scored >= target:
            break
        if stream["position"] >= stream["total"] and not stream["running"]:
            print(f"  rows: the stream is used up at {scored} rows")
            break
        if not stream["running"]:
            raise SystemExit(
                f"{slug}: the stream stopped at {scored} rows (see the API log for stream_error)."
            )
        if scored != last:
            last, moved_at = scored, time.monotonic()
        elif time.monotonic() - moved_at > STALL_S:
            raise SystemExit(f"{slug}: no row was scored for {STALL_S} s, stopping at {scored}.")
    call(api, "POST", f"/workspaces/{slug}/stream/control", {"action": "pause"})
    return call(api, "GET", f"/workspaces/{slug}")


def run_arena(api: str, slug: str, budget: int) -> bool:
    body = {"anchor_count": budget, "test_rows": 100, "include_zero_day": True}
    while True:
        try:
            request = urllib.request.Request(
                f"{api}/workspaces/{slug}/arena/run",
                data=json.dumps(body).encode(),
                headers={"Content-Type": "application/json", "Accept": "text/event-stream"},
                method="POST",
            )
            with urllib.request.urlopen(request, timeout=ARENA_TIMEOUT_S) as response:
                for event, data in parse_sse(line.decode() for line in response):
                    if event == "arena_summary":
                        return True
                    if event == "arena_error":
                        print(f"  arena {budget}: {data['message']}")
                        return False
                print(f"  arena {budget}: the stream ended with no summary")
                return False
        except urllib.error.HTTPError as error:
            if error.code != 429:
                raise SystemExit(
                    f"{slug}: arena run failed with HTTP {error.code}: {error.read().decode()}"
                ) from error
            wait = int(error.headers.get("Retry-After", "60"))
            print(f"  arena {budget}: rate limited, waiting {wait} s")
            time.sleep(wait)
        except urllib.error.URLError as error:
            raise SystemExit(f"The API is not reachable ({error.reason}).") from error


def arena(api: str, slug: str, budgets: list[int]) -> None:
    for budget in budgets_to_run(budgets, call(api, "GET", f"/workspaces/{slug}/arena/runs")):
        started = time.monotonic()
        if run_arena(api, slug, budget):
            print(f"  arena {budget}: stored in {time.monotonic() - started:.0f} s")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--api", default="http://localhost:8000/api/v1")
    parser.add_argument("--rows", type=int, default=160)
    parser.add_argument("--budgets", default="4,8,16,32")
    parser.add_argument("--workspaces", default="", help="comma-separated slugs, default all")
    parser.add_argument("--skip-arena", action="store_true")
    parser.add_argument(
        "--skip-workshop", action="store_true", help="keep the current scoring engine for verification"
    )
    args = parser.parse_args()
    api, budgets = args.api.rstrip("/"), [int(part) for part in args.budgets.split(",")]

    check_health(api)
    wanted = [slug.strip() for slug in args.workspaces.split(",") if slug.strip()]
    slugs = [workspace["slug"] for workspace in call(api, "GET", "/workspaces")]
    unknown = set(wanted) - set(slugs)
    if unknown:
        raise SystemExit(f"No such workspace: {', '.join(sorted(unknown))}. Available: {', '.join(slugs)}.")
    started = time.monotonic()
    for slug in wanted or slugs:
        print(slug)
        if slug in SETTINGS:
            clear_the_way(api, slug)
            apply_settings(api, slug)
        fill_rows(api, slug, args.rows)
        if slug in SETTINGS:
            answer_waiting(api, slug)
        if not args.skip_arena:
            arena(api, slug, budgets)
        if slug in WORKSHOP and not args.skip_workshop:
            improve(api, slug)
    table = [holdings(api, slug) for slug in wanted or slugs]
    print(f"Done in {time.monotonic() - started:.0f} s.")

    header = (
        "workspace",
        "orders",
        "alone",
        "approved",
        "declined",
        "corrected",
        "waiting",
        "comparisons",
        "runs",
    )
    widths = [max(len(str(row[i])) for row in [header, *table]) for i in range(len(header))]
    for row in [header, *table]:
        print("  ".join(str(cell).ljust(width) for cell, width in zip(row, widths, strict=True)))


if __name__ == "__main__":
    try:
        main()
    except ApiError as error:
        sys.exit(f"The API refused a request: {error}")
