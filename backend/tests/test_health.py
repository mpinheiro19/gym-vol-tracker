import time

from fastapi.testclient import TestClient

from gymvol.db import build_engine, get_engine
from gymvol.main import app


def test_health_ok_with_database(db_client: TestClient) -> None:
    response = db_client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}


def test_health_degraded_when_database_unreachable(client: TestClient) -> None:
    # Port 1 refuses connections immediately: a real failure, no mocks.
    unreachable = build_engine("postgresql+psycopg://x:x@127.0.0.1:1/x", connect_timeout_s=1)
    app.dependency_overrides[get_engine] = lambda: unreachable

    try:
        started = time.monotonic()
        response = client.get("/health")
        elapsed = time.monotonic() - started
    finally:
        unreachable.dispose()

    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "database": "unavailable"}
    assert elapsed < 3
