"""Fills a demo profile by driving a running RowZero API: scored rows, approved actions and stored Arena runs. Safe to run again: it tops up and never duplicates. Standard library only.

uv run --python 3.12 scripts/seed_demo.py [--api URL] [--rows N] [--budgets 4,8,16,32]
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.request

APPROVABLE = ("awaiting_approval", "shadow_logged")
MAX_APPROVALS = 6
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


def decisions_to_approve(decisions: list[dict], executed: int, limit: int = MAX_APPROVALS) -> list[dict]:
    """The newest decisions still waiting for approval, unless the workspace already has `limit` executed."""
    if executed >= limit:
        return []
    waiting = [d for d in decisions if d["execution_status"] in APPROVABLE and d["recommended_action"]]
    return sorted(waiting, key=lambda d: d["created_at"], reverse=True)[:limit]


def budgets_to_run(budgets: list[int], runs: list[dict]) -> list[int]:
    stored = {run["anchor_count"] for run in runs}
    return [budget for budget in budgets if budget not in stored]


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


def approve(api: str, slug: str, detail: dict) -> None:
    chosen = decisions_to_approve(detail["recent_decisions"], detail["kpis"]["actions_executed"])
    for decision in chosen:
        call(api, "POST", f"/decisions/{decision['id']}/approve", {"action_index": 0})
    print(f"  approve: {len(chosen)} approved" if chosen else "  approve: nothing to do")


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
    parser.add_argument("--rows", type=int, default=100)
    parser.add_argument("--budgets", default="4,8,16,32")
    parser.add_argument("--workspaces", default="", help="comma-separated slugs, default all")
    parser.add_argument("--skip-arena", action="store_true")
    args = parser.parse_args()
    api, budgets = args.api.rstrip("/"), [int(part) for part in args.budgets.split(",")]

    check_health(api)
    wanted = [slug.strip() for slug in args.workspaces.split(",") if slug.strip()]
    slugs = [workspace["slug"] for workspace in call(api, "GET", "/workspaces")]
    unknown = set(wanted) - set(slugs)
    if unknown:
        raise SystemExit(f"No such workspace: {', '.join(sorted(unknown))}. Available: {', '.join(slugs)}.")
    table = []
    for slug in wanted or slugs:
        print(slug)
        detail = fill_rows(api, slug, args.rows)
        approve(api, slug, detail)
        if not args.skip_arena:
            arena(api, slug, budgets)
        detail = call(api, "GET", f"/workspaces/{slug}")
        runs = call(api, "GET", f"/workspaces/{slug}/arena/runs")
        enabled = sum(anchor["is_enabled"] for anchor in detail["anchors"])
        table.append(
            (slug, detail["kpis"]["rows_scored"], detail["kpis"]["actions_executed"], enabled, len(runs))
        )

    header = ("workspace", "rows scored", "executed", "anchors", "stored runs")
    widths = [max(len(str(row[i])) for row in [header, *table]) for i in range(5)]
    for row in [header, *table]:
        print("  ".join(str(cell).ljust(width) for cell, width in zip(row, widths, strict=True)))


if __name__ == "__main__":
    try:
        main()
    except ApiError as error:
        sys.exit(f"The API refused a request: {error}")
