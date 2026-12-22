from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime
from typing import Annotated, Any
from urllib.parse import urlsplit

import pandas as pd
from fastapi import Depends, Request, Response
from starlette.datastructures import Headers, UploadFile
from starlette.requests import ClientDisconnect
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.models.entities import Workspace
from app.schemas.accounts import Permission
from app.services.access import Viewer, require
from app.services.accounts import GUEST_DAYS, digest, identify, new_token
from app.services.idle_businesses import opened
from app.services.profiler import TableRefused, off_loop, read_table
from app.services.rate_limiter import SlidingWindowLimiter
from app.services.workspaces import Rejected

# Next.js passes on no more than this of a body.
MAX_BODY_BYTES = 10 * 1024 * 1024
MAX_JSON_BYTES = 1024 * 1024
# A file. The page names the same figure; it leaves room under the body limit for the form around it.
MAX_UPLOAD_BYTES = 9 * 1024 * 1024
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


async def note_visit(request: Request) -> None:
    """Any request a guest makes about a business of their own counts as opening it."""
    slug, token = request.path_params.get("slug"), request.cookies.get(GUEST_COOKIE)
    if slug and token:
        await opened(
            request.app.state.sessions,
            datetime.now(UTC),
            Workspace.slug == slug,
            Workspace.owner_guest_hash == digest(token),
        )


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


class BodyLimit:
    """Answers 413 to a request body over the limit, by its stated length and again while it is read."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        upload = headers.get("content-type", "").startswith("multipart/")
        limit = MAX_BODY_BYTES if upload else MAX_JSON_BYTES
        refusal = JSONResponse(
            {"detail": f"The request is larger than {limit // (1024 * 1024)} MB."}, status_code=413
        )
        stated = headers.get("content-length", "")
        if stated.isdigit() and int(stated) > limit:
            await refusal(scope, receive, send)
            return
        read, refused = 0, False

        async def counted():
            nonlocal read, refused
            if refused:
                return {"type": "http.disconnect"}
            message = await receive()
            read += len(message.get("body", b""))
            if read > limit:
                refused = True
                await refusal(scope, receive, send)
                return {"type": "http.disconnect"}
            return message

        async def unless_refused(message) -> None:
            if not refused:
                await send(message)

        try:
            await self.app(scope, counted, unless_refused)
        except ClientDisconnect:
            if not refused:
                raise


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


async def table_work[T](work: Callable[..., T], *args: Any) -> T:
    """Table work off the event loop, with a refused table answered as a rejected request."""
    try:
        return await off_loop(work, *args)
    except TableRefused as error:
        raise Rejected(str(error)) from error


async def table(data: bytes, filename: str) -> pd.DataFrame:
    return await table_work(read_table, data, filename)
