from typing import Any

import pandas as pd
from fastapi import Request
from starlette.datastructures import UploadFile

from app.services.access import GUEST, Viewer
from app.services.profiler import read_table
from app.services.rate_limiter import SlidingWindowLimiter
from app.services.workspaces import Rejected

MAX_UPLOAD_BYTES = 25 * 1024 * 1024


class RateLimited(Exception):
    def __init__(self, limit: int, wait_s: float) -> None:
        self.limit = limit
        self.wait_s = wait_s


def viewer(request: Request) -> Viewer:
    return GUEST


def client_ip(request: Request) -> str:
    """The caller's address. Behind N trusted proxies it is the Nth entry from the right of X-Forwarded-For."""
    hops = request.app.state.settings.trusted_proxy_hops
    forwarded = [
        part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()
    ]
    if hops and len(forwarded) >= hops:
        return forwarded[-hops]
    return request.client.host if request.client else "unknown"


def take(request: Request, limiter: SlidingWindowLimiter, units: int = 1) -> None:
    wait_s = limiter.take(client_ip(request), units)
    if wait_s:
        raise RateLimited(limiter.limit, wait_s)


def limit_scores(request: Request, units: int = 1) -> None:
    take(request, request.app.state.score_limiter, units)


def limit_forensics(request: Request) -> None:
    take(request, request.app.state.forensics_limiter)


async def uploaded(form: Any) -> tuple[bytes, str]:
    file = form.get("file")
    if not isinstance(file, UploadFile):
        raise Rejected("Send the file in a multipart form field named 'file'.")
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise Rejected(f"The file is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
    return data, file.filename or ""


def table(data: bytes, filename: str) -> pd.DataFrame:
    try:
        return read_table(data, filename)
    except ValueError as error:
        raise Rejected(str(error)) from error
