"""Route registration: every route is protected unless it is listed in PUBLIC_PATHS (ADR-0014)."""

from fastapi import APIRouter, Depends

from gymvol.api import auth, catalog, deloads, health, metrics, profile, sets
from gymvol.api.deps import get_current_user

# The only API routes that answer without an access token.
PUBLIC_PATHS = frozenset({"/health", "/auth/login", "/auth/refresh"})
# Served by FastAPI itself, and only while API_DOCS_ENABLED=true.
DOCS_PATHS = frozenset({"/docs", "/docs/oauth2-redirect", "/redoc", "/openapi.json"})


def build_api_router() -> APIRouter:
    public = APIRouter()
    public.include_router(health.router)
    public.include_router(auth.public_router)

    protected = APIRouter(dependencies=[Depends(get_current_user)])
    protected.include_router(auth.protected_router)
    protected.include_router(profile.router)
    protected.include_router(catalog.router)
    protected.include_router(sets.router)
    protected.include_router(metrics.router)
    protected.include_router(deloads.router)

    api = APIRouter()
    api.include_router(public)
    api.include_router(protected)
    return api
