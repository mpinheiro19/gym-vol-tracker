"""Pull of ADR-0006: GET /sets/changes (slice 004)."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, update
from sqlalchemy.orm import Session

from gymvol.catalog.seed import SeedResult
from gymvol.models import Exercise, User, WorkoutSet
from tests.sets_support import exercise_id, owner_headers, set_item, stored_sets, sync

T = datetime.now(UTC).replace(microsecond=0) - timedelta(hours=1)


def _at(minutes: int) -> str:
    return (T + timedelta(minutes=minutes)).isoformat()


@pytest.fixture
def headers(db_client: TestClient, user_factory: Callable[..., User]) -> dict[str, str]:
    return owner_headers(db_client, user_factory)


@pytest.fixture
def bench(seeded_catalog: SeedResult, db_engine: Engine) -> int:
    return exercise_id(db_engine, "barbell_bench_press")


def _changes(client: TestClient, headers: dict[str, str], **params: Any):
    return client.get("/sets/changes", params=params, headers=headers)


def _log(client: TestClient, headers: dict[str, str], exercise: int, n: int) -> list[str]:
    items = [set_item(exercise, performed_at=_at(i), updated_at=_at(i)) for i in range(n)]
    assert sync(client, headers, *items).status_code == 200
    return [item["client_id"] for item in items]


def _all_pages(client: TestClient, headers: dict[str, str], limit: int) -> list[str]:
    seen: list[str] = []
    params: dict[str, Any] = {"limit": limit}
    while True:
        body = _changes(client, headers, **params).json()
        seen += [s["client_id"] for s in body["sets"]]
        if not body["has_more"]:
            return seen
        params["since"] = body["next_cursor"]


def test_without_since_returns_every_set_of_the_user(
    db_client: TestClient,
    user_factory: Callable[..., User],
    headers: dict[str, str],
    bench: int,
    db_engine: Engine,
) -> None:
    other = owner_headers(db_client, user_factory, email="outro@example.com")
    _log(db_client, other, bench, 2)
    mine = _log(db_client, headers, bench, 3)
    deleted = set_item(bench, updated_at=_at(10), deleted_at=_at(10))
    sync(db_client, headers, deleted)
    with Session(db_engine) as session:
        session.execute(update(Exercise).where(Exercise.id == bench).values(is_active=False))
        session.commit()

    response = _changes(db_client, headers)

    assert response.status_code == 200
    body = response.json()
    assert [s["client_id"] for s in body["sets"]] == [*mine, deleted["client_id"]]
    assert body["has_more"] is False
    assert body["next_cursor"]
    assert body["sets"][-1]["deleted_at"] is not None
    assert body["sets"][0]["deleted_at"] is None
    assert body["sets"][0]["exercise"]["is_active"] is False
    # Read format, with the effective load computed by the server (ADR-0004).
    assert body["sets"][0]["effective_load_kg"] == 60


def test_pages_lose_or_repeat_nothing_with_equal_timestamps(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    ids = _log(db_client, headers, bench, 5)
    # Force a tie of server_updated_at across the page boundary.
    tie = datetime(2026, 1, 1, tzinfo=UTC)
    with Session(db_engine) as session:
        session.execute(update(WorkoutSet).values(server_updated_at=tie))
        session.commit()

    assert sorted(_all_pages(db_client, headers, limit=2)) == sorted(ids)
    assert len(_all_pages(db_client, headers, limit=2)) == 5


def test_next_cursor_brings_only_later_changes(
    db_client: TestClient, headers: dict[str, str], bench: int
) -> None:
    old = _log(db_client, headers, bench, 2)
    cursor = _changes(db_client, headers).json()["next_cursor"]
    new = _log(db_client, headers, bench, 1)
    edited = set_item(bench, client_id=old[0], weight_kg=70, updated_at=_at(30))
    sync(db_client, headers, edited)

    body = _changes(db_client, headers, since=cursor).json()

    assert [s["client_id"] for s in body["sets"]] == [*new, old[0]]
    assert body["sets"][-1]["weight_kg"] == 70


def test_no_changes_keeps_the_cursor(
    db_client: TestClient, headers: dict[str, str], bench: int
) -> None:
    _log(db_client, headers, bench, 1)
    cursor = _changes(db_client, headers).json()["next_cursor"]

    body = _changes(db_client, headers, since=cursor).json()

    assert body == {"sets": [], "next_cursor": cursor, "has_more": False}


def test_no_sets_at_all(db_client: TestClient, headers: dict[str, str]) -> None:
    body = _changes(db_client, headers).json()

    assert body == {"sets": [], "next_cursor": None, "has_more": False}


# xyz; a v2 cursor; an id beyond bigint (QA round 1, finding 2: it answered 500).
@pytest.mark.parametrize(
    "since",
    [
        "xyz",
        "djJ8MjAyNi0wMS0wMVQwMDowMDowMCswMDowMHwx",
        "djF8MjAyNi0wMS0wMVQwMDowMDowMCswMDowMHw5OTk5OTk5OTk5OTk5OTk5OTk5OQ",
    ],
)
def test_invalid_since(db_client: TestClient, headers: dict[str, str], since: str) -> None:
    response = _changes(db_client, headers, since=since)

    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert (error["type"], error["loc"]) == ("invalid_cursor", ["query", "since"])


@pytest.mark.parametrize("limit", [0, 501])
def test_limit_bounds(db_client: TestClient, headers: dict[str, str], limit: int) -> None:
    assert _changes(db_client, headers, limit=limit).status_code == 422


def test_requires_a_token(db_client: TestClient) -> None:
    assert db_client.get("/sets/changes").status_code == 401


def test_pull_from_scratch_rebuilds_the_database_state(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    # Reinstall (ADR-0006): log, edit and delete, then rebuild from an empty device.
    ids = _log(db_client, headers, bench, 4)
    sync(db_client, headers, set_item(bench, client_id=ids[1], weight_kg=80, updated_at=_at(20)))
    sync(
        db_client,
        headers,
        set_item(bench, client_id=ids[2], updated_at=_at(21), deleted_at=_at(21)),
    )

    pulled: dict[str, dict[str, Any]] = {}
    params: dict[str, Any] = {"limit": 3}
    while True:
        body = _changes(db_client, headers, **params).json()
        pulled.update({s["client_id"]: s for s in body["sets"]})
        if not body["has_more"]:
            break
        params["since"] = body["next_cursor"]

    stored = {str(s.client_id): s for s in stored_sets(db_engine)}
    assert pulled.keys() == stored.keys()
    for client_id, row in stored.items():
        got = pulled[client_id]
        assert got["weight_kg"] == float(row.weight_kg)
        assert (got["deleted_at"] is None) == (row.deleted_at is None)
        assert datetime.fromisoformat(got["updated_at"]) == row.updated_at


def test_contract_types() -> None:
    from gymvol.main import app

    spec = app.openapi()
    schemas = spec["components"]["schemas"]
    operation = spec["paths"]["/sets/changes"]["get"]

    assert operation["operationId"] == "listSetChanges"
    assert {"200", "401", "422"} <= operation["responses"].keys()
    assert {p["name"] for p in operation["parameters"]} == {"since", "limit"}
    assert set(schemas["SetChanges"]["required"]) == {"sets", "next_cursor", "has_more"}
    assert "deleted_at" in schemas["WorkoutSet"]["required"]
    assert "deleted_at" in schemas["SetIn"]["properties"]
    assert "id" in schemas["Profile"]["required"]
