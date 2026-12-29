import uuid
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Header, Request
from sqlalchemy.orm import Session

from app.core.auth.provider import AuthProvider
from app.core.container import AppContainer
from app.core.context import RequestContext
from app.core.db import apply_tenant_guc
from app.core.errors import Forbidden, Unauthorized
from app.core.storage import ObjectStorage

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
CSRF_HEADER = "x-requested-with"
CSRF_VALUE = "landcrm"


def _require_container(request: Request) -> AppContainer:
    container = getattr(request.app.state, "container", None)
    if container is None:
        raise RuntimeError("app.state.container is not initialized")
    return container


def get_db(request: Request) -> Iterator[Session]:
    container = _require_container(request)
    session = container.session_factory()
    session.info["job_dispatcher"] = container.job_dispatcher
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


DB = Annotated[Session, Depends(get_db)]


def get_storage_dep(request: Request) -> ObjectStorage:
    return _require_container(request).storage


StorageDep = Annotated[ObjectStorage, Depends(get_storage_dep)]


def get_auth_dep(request: Request) -> AuthProvider:
    return _require_container(request).auth_provider


AuthDep = Annotated[AuthProvider, Depends(get_auth_dep)]


def get_ctx(
    request: Request,
    db: DB,
    x_tenant_id: Annotated[str | None, Header()] = None,
    x_branch_id: Annotated[str | None, Header()] = None,
) -> RequestContext:
    from app.modules.identity.service import build_context, upsert_user_from_claims
    from app.modules.identity.sessions import load_web_session

    container = _require_container(request)
    settings = container.settings
    auth_header = request.headers.get("authorization", "")
    token: str | None = None
    via_cookie = False

    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
    else:
        raw = request.cookies.get(settings.session_cookie_name)
        if raw:
            _, token = load_web_session(db, raw, auth_provider=container.auth_provider)
            via_cookie = True

    if not token:
        raise Unauthorized("Authentication required")

    if via_cookie and request.method not in SAFE_METHODS:
        if request.headers.get(CSRF_HEADER) != CSRF_VALUE:
            raise Forbidden("Missing CSRF header")

    claims = container.auth_provider.validate_access_token(token)
    user = upsert_user_from_claims(db, claims)

    # Plain links (downloads opened in a new tab) cannot send headers, so safe requests may pass ?_tenant=.
    requested_tenant = x_tenant_id or (request.query_params.get("_tenant") if request.method in SAFE_METHODS else None)
    tenant_id: uuid.UUID | None = None
    if requested_tenant:
        try:
            tenant_id = uuid.UUID(requested_tenant)
        except ValueError as exc:
            raise Forbidden("Invalid tenant id") from exc

    requested_branch = None
    if x_branch_id:
        try:
            requested_branch = uuid.UUID(x_branch_id)
        except ValueError as exc:
            raise Forbidden("Invalid branch id") from exc

    ctx = build_context(
        db,
        user,
        tenant_id,
        request_id=getattr(request.state, "request_id", None),
        ip_address=request.client.host if request.client else None,
        auth_time=claims.auth_time,
        requested_branch_id=requested_branch,
    )
    apply_tenant_guc(db, ctx.tenant_id)
    request.state.ctx = ctx
    return ctx


Ctx = Annotated[RequestContext, Depends(get_ctx)]


def get_tenant_ctx(ctx: Ctx) -> RequestContext:
    ctx.require_tenant()
    return ctx


TenantCtx = Annotated[RequestContext, Depends(get_tenant_ctx)]


def requires(*permissions: str):
    def _dep(ctx: TenantCtx) -> RequestContext:
        ctx.require(*permissions)
        return ctx

    return Depends(_dep)
