import os
from collections.abc import Iterator

import pytest

# Tests never depend on the developer's .env for the signing secret.
os.environ["JWT_SECRET"] = "test-secret-not-for-production-0123456789abcdef"

from fastapi.testclient import TestClient
from sqlalchemy import Engine, make_url, text
from sqlalchemy.exc import OperationalError

from gymvol.config import get_settings
from gymvol.db import build_engine, get_engine
from gymvol.main import app

get_settings.cache_clear()


def _test_database_url() -> str:
    # Tests never touch the dev database: they use "<db>_test" on the same server.
    url = make_url(get_settings().database_url)
    return url.set(database=f"{url.database}_test").render_as_string(hide_password=False)


def _ensure_test_database(test_url: str) -> None:
    url = make_url(test_url)
    admin = build_engine(get_settings().database_url, connect_timeout_s=2)
    try:
        with admin.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            exists = conn.execute(
                text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database}
            ).scalar()
            if not exists:
                conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    finally:
        admin.dispose()


@pytest.fixture(scope="session")
def test_database_url() -> str:
    url = _test_database_url()
    try:
        _ensure_test_database(url)
    except OperationalError as exc:
        message = f"Postgres unavailable ({get_settings().database_url}); run `make db-up`."
        if os.environ.get("CI") == "true":
            pytest.fail(message)
        pytest.skip(f"{message} {exc.orig}")
    return url


@pytest.fixture(scope="session")
def test_engine(test_database_url: str) -> Iterator[Engine]:
    engine = build_engine(test_database_url, connect_timeout_s=2)
    yield engine
    engine.dispose()


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def db_client(client: TestClient, test_engine: Engine) -> TestClient:
    app.dependency_overrides[get_engine] = lambda: test_engine
    return client
