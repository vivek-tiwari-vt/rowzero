from dataclasses import replace
from datetime import UTC, datetime
from typing import Annotated, Any
from urllib.parse import urlsplit

import pandas as pd
from fastapi import Depends, Request, Response
from starlette.datastructures import Headers, UploadFile
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.schemas.accounts import Permission
from app.services.access import Viewer, require
from app.services.accounts import GUEST_DAYS, digest, identify, new_token
from app.services.profiler import read_table
from app.services.rate_limiter import SlidingWindowLimiter
from app.services.workspaces import Rejected

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
SESSION_COOKIE = "rz_session"
GUEST_COOKIE = "rz_guest"


def is_https(request: Request) -> bool:
    forwarded = request.headers.get("x-forwarded-proto", "").split(",")[0].strip()
    return (forwarded or request.url.scheme) == "https"


def set_cookie(request: Request, response: Response, name: str, value: str, days: int) -> None:
    response.set_cookie(
        name,
        value,
        max_age=days * 24 * 3600,
        path="/",
        httponly=True,
        samesite="lax",
        secure=is_https(request),
    )


async def viewer(request: Request) -> Viewer:
    """Who is asking. Never refuses: without a live session the caller is a guest."""
    async with request.app.state.sessions() as session:
        found = await identify(
            session,
            request.cookies.get(SESSION_COOKIE),
            request.cookies.get(GUEST_COOKIE),
            datetime.now(UTC),
        )
        await session.commit()
    return found


Who = Annotated[Viewer, Depends(viewer)]


def needs(permission: Permission) -> Any:
    """For a route that changes something."""

    async def allowed(who: Who) -> Viewer:
        require(who, permission)
        return who

    return Depends(allowed)


Approver = Annotated[Viewer, needs("approve")]
RuleChanger = Annotated[Viewer, needs("change_rules")]
DataAdder = Annotated[Viewer, needs("add_data")]
Connector = Annotated[Viewer, needs("connect_apps")]


async def keeper(request: Request, response: Response, who: DataAdder) -> Viewer:
    """For a route that stores what a guest added: gives their browser a guest cookie if it has none.

    No other route may set it, or a reply to one request could replace the cookie that owns a business.
    """
    if who.kind == "guest" and who.guest_hash is None:
        token = new_token()
        set_cookie(request, response, GUEST_COOKIE, token, GUEST_DAYS)
        return replace(who, guest_hash=digest(token))
    return who


Keeper = Annotated[Viewer, Depends(keeper)]


class NoNul:
    """Postgres takes no NUL in text, so an address that holds one names nothing: 404 before any lookup."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and "\x00" in scope["path"]:
            await JSONResponse({"detail": "Not Found"}, status_code=404)(scope, receive, send)
            return
        await self.app(scope, receive, send)


class SameOrigin:
    """Refuses a state-changing request that a browser sends from another site.

    Lax cookies plus this check are the cross-site defence. A request with no Origin is not a browser's.
    """

    def __init__(self, app: ASGIApp, allowed: list[str]) -> None:
        self.app = app
        self.allowed = allowed

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] not in ("GET", "HEAD", "OPTIONS"):
            headers = Headers(scope=scope)
            origin = headers.get("origin")
            host = (headers.get("x-forwarded-host") or headers.get("host", "")).split(",")[0].strip()
            if (
                origin is not None
                and origin not in self.allowed
                and urlsplit(origin).netloc.lower() != host.lower()
            ):
                refusal = JSONResponse({"detail": "This request came from another site."}, status_code=403)
                await refusal(scope, receive, send)
                return
        await self.app(scope, receive, send)


class RateLimited(Exception):
    def __init__(self, limit: int, wait_s: float) -> None:
        self.limit = limit
        self.wait_s = wait_s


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


def limit_auth(request: Request) -> None:
    take(request, request.app.state.auth_limiter)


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
