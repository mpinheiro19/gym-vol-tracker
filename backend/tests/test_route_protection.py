"""Every route outside PUBLIC_PATHS (and the docs, while enabled) must refuse requests without
a valid access token (ADR-0014). New routes are covered automatically.

API routes are enumerated from the OpenAPI document: FastAPI 0.168 keeps included routers
lazily, so `app.routes` does not list them. A route hidden with `include_in_schema=False`
would escape this check, so the project does not use that option (see ADR-0014)."""

import re
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from starlette.routing import Route

from gymvol.api.routing import DOCS_PATHS, PUBLIC_PATHS
from gymvol.config import get_settings
from gymvol.main import app
from gymvol.security import create_access_token


def _all_requests() -> list[tuple[str, str]]:
    requests = {
        (method.upper(), path)
        for path, operations in app.openapi()["paths"].items()
        for method in operations
    }
    # Routes FastAPI registers directly (docs) and any other plain Starlette route.
    for route in app.routes:
        if isinstance(route, Route):
            requests |= {(method, route.path) for method in route.methods or () if method != "HEAD"}
    return sorted(requests)


def _protected_requests() -> list[tuple[str, str]]:
    return [
        (method, re.sub(r"\{[^}]+\}", "1", path))
        for method, path in _all_requests()
        if path not in PUBLIC_PATHS | DOCS_PATHS
    ]


def test_public_paths_are_exactly_the_expected_ones() -> None:
    # Changing this list needs a new ADR, not just a code change.
    assert {"/health", "/auth/login", "/auth/refresh"} == PUBLIC_PATHS


def test_route_enumeration_sees_public_and_protected_routes() -> None:
    paths = {path for _, path in _all_requests()}
    assert paths >= PUBLIC_PATHS
    assert ("POST", "/auth/logout") in _protected_requests()
    assert ("GET", "/exercises") in _protected_requests()
    assert ("POST", "/sets/sync") in _protected_requests()
    assert ("GET", "/sets/day") in _protected_requests()
    assert ("GET", "/sets/changes") in _protected_requests()
    assert ("GET", "/metrics/week") in _protected_requests()
    assert ("GET", "/deload-weeks") in _protected_requests()
    assert ("PUT", "/deload-weeks/1") in _protected_requests()
    assert ("DELETE", "/deload-weeks/1") in _protected_requests()


@pytest.mark.parametrize(("method", "path"), _protected_requests())
def test_protected_route_requires_a_token(db_client: TestClient, method: str, path: str) -> None:
    response = db_client.request(method, path, json={})

    assert response.status_code == 401, f"{method} {path} answered without a token"
    assert response.json() == {"detail": "invalid_token"}


def _expired_token(user_id: int) -> str:
    secret = get_settings().jwt_secret.get_secret_value()
    past = datetime.now(UTC) - timedelta(hours=1)
    return create_access_token(user_id, secret=secret, now=past, ttl=timedelta(minutes=15))


def _foreign_token(user_id: int) -> str:
    now = datetime.now(UTC)
    return create_access_token(user_id, secret="x" * 32, now=now, ttl=timedelta(minutes=15))


@pytest.mark.parametrize(
    "make_header",
    [
        lambda _: "Bearer not-a-jwt",
        lambda _: "Bearer ",
        lambda _: "Basic dXNlcjpwYXNz",
        lambda user_id: f"Bearer {_foreign_token(user_id)}",
        lambda user_id: f"Bearer {_expired_token(user_id)}",
    ],
    ids=["malformed", "empty", "basic", "bad-signature", "expired"],
)
def test_invalid_tokens_are_rejected(db_client: TestClient, tokens, make_header) -> None:
    for method, path in _protected_requests():
        user_id = 1
        response = db_client.request(
            method, path, json={}, headers={"Authorization": make_header(user_id)}
        )
        assert response.status_code == 401, f"{method} {path}"


def test_token_of_a_deleted_user_is_rejected(db_client: TestClient, db_engine) -> None:
    secret = get_settings().jwt_secret.get_secret_value()
    token = create_access_token(
        999_999, secret=secret, now=datetime.now(UTC), ttl=timedelta(minutes=15)
    )

    for method, path in _protected_requests():
        response = db_client.request(
            method, path, json={}, headers={"Authorization": f"Bearer {token}"}
        )
        assert response.status_code == 401, f"{method} {path}"
