import os
from collections.abc import Iterator
from pathlib import Path

import pytest

# Tests never depend on the developer's .env for the signing secret.
os.environ["JWT_SECRET"] = "test-secret-not-for-production-0123456789abcdef"

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, make_url, text
from sqlalchemy.exc import OperationalError

from gymvol.config import get_settings
from gymvol.db import build_engine, get_engine
from gymvol.main import app

get_settings.cache_clear()

ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"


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


def alembic_config(database_url: str) -> Config:
    config = Config(str(ALEMBIC_INI))
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    return config


@pytest.fixture(scope="session")
def alembic_cfg(test_database_url: str) -> Config:
    return alembic_config(test_database_url)


@pytest.fixture(scope="session")
def migrated_engine(test_database_url: str, test_engine: Engine) -> Engine:
    command.upgrade(alembic_config(test_database_url), "head")
    return test_engine


@pytest.fixture
def db_engine(migrated_engine: Engine) -> Engine:
    """Migrated test database, emptied before each test."""
    with migrated_engine.begin() as conn:
        conn.execute(text("TRUNCATE users, refresh_tokens RESTART IDENTITY CASCADE"))
    return migrated_engine


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def db_client(client: TestClient, db_engine: Engine) -> TestClient:
    app.dependency_overrides[get_engine] = lambda: db_engine
    return client
