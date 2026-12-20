import os
from collections.abc import Callable, Iterator
from decimal import Decimal
from pathlib import Path

import pytest

# Tests never depend on the developer's .env for the signing secret.
os.environ["JWT_SECRET"] = "test-secret-not-for-production-0123456789abcdef"

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, make_url, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from gymvol.catalog.cli import DEFAULT_FILE
from gymvol.catalog.seed import SeedResult, seed_catalog
from gymvol.config import get_settings
from gymvol.db import build_engine, get_engine
from gymvol.main import app
from gymvol.models import User
from gymvol.rate_limit import LoginRateLimiter
from gymvol.security import hash_password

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
        # muscle_groups is not truncated: its 13 rows come from the migration (ADR-0001), and no
        # test recreates them. CASCADE only reaches tables that reference the truncated ones.
        conn.execute(
            text(
                "TRUNCATE users, refresh_tokens, workout_sets, exercise_muscles, exercises"
                " RESTART IDENTITY CASCADE"
            )
        )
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


class FakeClock:
    def __init__(self) -> None:
        self.now = 1_000.0

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture(autouse=True)
def login_limiter(clock: FakeClock) -> LoginRateLimiter:
    # A fresh limiter per test, on a fake clock: no state leaks between tests.
    settings = get_settings()
    limiter = LoginRateLimiter(
        max_failures=settings.login_max_failures,
        window_seconds=settings.login_failure_window_minutes * 60,
        clock=clock,
    )
    app.state.login_limiter = limiter
    return limiter


DEFAULT_PASSWORD = "correct horse battery"


@pytest.fixture
def user_factory(db_engine: Engine) -> Callable[..., User]:
    def create(
        email: str = "dono@example.com", password: str = DEFAULT_PASSWORD, **fields: object
    ) -> User:
        values: dict[str, object] = {"name": "Dono", "weight_kg": Decimal("72.50"), **fields}
        with Session(db_engine, expire_on_commit=False) as session:
            user = User(email=email, password_hash=hash_password(password), **values)
            session.add(user)
            session.commit()
            return user

    return create


def login(client: TestClient, email: str = "dono@example.com", password: str = DEFAULT_PASSWORD):
    return client.post("/auth/login", json={"email": email, "password": password})


@pytest.fixture
def tokens(db_client: TestClient, user_factory: Callable[..., User]) -> dict[str, str]:
    user_factory()
    response = login(db_client)
    assert response.status_code == 200
    return response.json()


@pytest.fixture
def auth_headers(tokens: dict[str, str]) -> dict[str, str]:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


@pytest.fixture
def seeded_catalog(db_engine: Engine) -> SeedResult:
    """The catalog of the repository's seed file, applied to the test database."""
    return seed_catalog(db_engine, DEFAULT_FILE.read_text(encoding="utf-8"))
