from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import Engine, insert, select
from sqlalchemy.orm import Session

from gymvol.db import build_engine, get_engine
from gymvol.main import app
from gymvol.models import RefreshToken, User
from gymvol.security import hash_refresh_token
from tests.conftest import DEFAULT_PASSWORD, FakeClock, login

UserFactory = Callable[..., User]


def _refresh(client: TestClient, refresh_token: str):
    return client.post("/auth/refresh", json={"refresh_token": refresh_token})


def _logout(client: TestClient, tokens: dict[str, str]):
    return client.post(
        "/auth/logout",
        json={"refresh_token": tokens["refresh_token"]},
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )


def _rows(engine: Engine) -> list[RefreshToken]:
    with Session(engine) as session:
        return list(session.scalars(select(RefreshToken).order_by(RefreshToken.id)))


def test_login_returns_token_pair(
    db_client: TestClient, db_engine: Engine, user_factory: UserFactory
) -> None:
    user_factory()

    response = login(db_client, email="  DONO@Example.com ")

    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 15 * 60
    assert body["refresh_expires_in"] == 60 * 24 * 3600
    claims = jwt.decode(body["access_token"], options={"verify_signature": False})
    assert claims["exp"] - claims["iat"] == 15 * 60

    [row] = _rows(db_engine)
    assert row.token_hash == hash_refresh_token(body["refresh_token"])
    assert row.token_hash != body["refresh_token"]
    lifetime = row.expires_at - datetime.now(UTC)
    assert timedelta(days=59, hours=23) < lifetime <= timedelta(days=60)


def test_wrong_password_and_unknown_email_look_the_same(
    db_client: TestClient, user_factory: UserFactory
) -> None:
    user_factory()

    wrong_password = login(db_client, password="wrong password!!")
    unknown_email = login(db_client, email="nobody@example.com")

    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json() == {"detail": "invalid_credentials"}


def test_five_failures_block_even_the_right_password(
    db_client: TestClient, user_factory: UserFactory, clock: FakeClock
) -> None:
    user_factory()
    for _ in range(5):
        assert login(db_client, password="wrong password!!").status_code == 401
    clock.advance(60)

    blocked = login(db_client)

    assert blocked.status_code == 429
    assert blocked.json() == {"detail": "too_many_attempts"}
    assert blocked.headers["Retry-After"] == str(15 * 60 - 60)

    clock.advance(15 * 60 - 60)
    assert login(db_client).status_code == 200


def test_unknown_emails_are_throttled_too(db_client: TestClient, db_engine: Engine) -> None:
    for _ in range(5):
        assert login(db_client, email="nobody@example.com").status_code == 401

    assert login(db_client, email="NOBODY@example.com").status_code == 429


def test_success_resets_the_failure_count(db_client: TestClient, user_factory: UserFactory) -> None:
    user_factory()
    for _ in range(4):
        login(db_client, password="wrong password!!")
    assert login(db_client).status_code == 200

    for _ in range(4):
        assert login(db_client, password="wrong password!!").status_code == 401
    assert login(db_client).status_code == 200


def test_refresh_rotates_the_pair(db_client: TestClient, tokens: dict[str, str]) -> None:
    response = _refresh(db_client, tokens["refresh_token"])

    assert response.status_code == 200
    new = response.json()
    assert new["refresh_token"] != tokens["refresh_token"]
    assert _refresh(db_client, tokens["refresh_token"]).status_code == 401
    assert _refresh(db_client, new["refresh_token"]).status_code == 200


def test_refresh_rejects_expired_and_unknown_tokens(
    db_client: TestClient, db_engine: Engine, user_factory: UserFactory
) -> None:
    user = user_factory()
    with Session(db_engine) as session:
        session.execute(
            insert(RefreshToken).values(
                user_id=user.id,
                token_hash=hash_refresh_token("expired-token"),
                expires_at=datetime.now(UTC) - timedelta(seconds=1),
            )
        )
        session.commit()

    for token in ["expired-token", "never-issued"]:
        response = _refresh(db_client, token)
        assert response.status_code == 401
        assert response.json() == {"detail": "invalid_token"}


def test_logout_revokes_only_that_session(
    db_client: TestClient, db_engine: Engine, user_factory: UserFactory
) -> None:
    user_factory()
    first = login(db_client).json()
    second = login(db_client).json()

    assert _logout(db_client, first).status_code == 204

    assert _refresh(db_client, first["refresh_token"]).status_code == 401
    assert _refresh(db_client, second["refresh_token"]).status_code == 200
    revoked = {row.token_hash: row.revoked_at for row in _rows(db_engine)}
    assert revoked[hash_refresh_token(first["refresh_token"])] is not None


def test_logout_is_idempotent(db_client: TestClient, tokens: dict[str, str]) -> None:
    assert _logout(db_client, tokens).status_code == 204
    assert _logout(db_client, tokens).status_code == 204


def test_logout_cannot_revoke_another_users_token(
    db_client: TestClient, user_factory: UserFactory
) -> None:
    user_factory(email="a@example.com")
    user_factory(email="b@example.com")
    a = login(db_client, email="a@example.com").json()
    b = login(db_client, email="b@example.com").json()

    response = _logout(db_client, {**a, "refresh_token": b["refresh_token"]})

    assert response.status_code == 204
    assert _refresh(db_client, b["refresh_token"]).status_code == 200


def test_logout_requires_an_access_token(db_client: TestClient, tokens: dict[str, str]) -> None:
    response = db_client.post("/auth/logout", json={"refresh_token": tokens["refresh_token"]})

    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_login_removes_expired_refresh_rows(
    db_client: TestClient, db_engine: Engine, user_factory: UserFactory
) -> None:
    user = user_factory()
    with Session(db_engine) as session:
        session.execute(
            insert(RefreshToken).values(
                user_id=user.id,
                token_hash=hash_refresh_token("old"),
                expires_at=datetime.now(UTC) - timedelta(days=1),
            )
        )
        session.commit()

    login(db_client, password=DEFAULT_PASSWORD)

    assert hash_refresh_token("old") not in {row.token_hash for row in _rows(db_engine)}


def test_concurrent_wrong_passwords_are_limited(
    db_client: TestClient, user_factory: UserFactory
) -> None:
    # QA round 1, finding 1: the limit must hold for simultaneous requests, not only sequential.
    user_factory()

    with ThreadPoolExecutor(max_workers=20) as pool:
        statuses = list(
            pool.map(lambda _: login(db_client, password="wrong password!!").status_code, range(20))
        )

    assert statuses.count(401) == 5
    assert statuses.count(429) == 15


def test_server_errors_do_not_count_towards_the_block(
    client: TestClient, db_engine: Engine, user_factory: UserFactory
) -> None:
    # Slice 001 QA round 2, finding 3: a login that fails with a server error (database down)
    # says nothing about the password, so it must not lead to a 429 later.
    user_factory()
    unreachable = build_engine("postgresql+psycopg://x:x@127.0.0.1:1/x", connect_timeout_s=1)
    app.dependency_overrides[get_engine] = lambda: unreachable
    try:
        with TestClient(app, raise_server_exceptions=False) as failing:
            for _ in range(6):
                assert login(failing).status_code == 500
    finally:
        unreachable.dispose()

    app.dependency_overrides[get_engine] = lambda: db_engine
    assert login(client).status_code == 200
