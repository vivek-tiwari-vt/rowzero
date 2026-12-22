"""How the servers are started, in every file that starts one."""

import re
from pathlib import Path

ROOT = Path(__file__).parents[3]
FILES = [
    "Makefile",
    "apps/api/Dockerfile",
    "services/gpu_worker/Dockerfile.cpu",
    "services/gpu_worker/Dockerfile.cuda",
    "apps/web/playwright.config.ts",
    "scripts/run_reproducible_benchmarks.py",
]


def test_no_server_hangs_up_on_a_connection_its_caller_still_uses() -> None:
    """uvicorn closes an idle connection after 5 s. The web server keeps its own for longer, so a busy
    server hung up on a question that had just arrived, and the visitor got a 500."""
    for name in FILES:
        starts = [
            line
            for line in (ROOT / name).read_text().splitlines()
            if re.search(r"uvicorn\W+\w[\w.]*:app", line)
        ]
        assert starts, f"{name} no longer starts a server: take it out of FILES"
        for line in starts:
            assert re.search(r"--timeout-keep-alive\W+3600\b", line), (
                f"{name}: add --timeout-keep-alive 3600 to {line.strip()}"
            )
