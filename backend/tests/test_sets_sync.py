from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, update
from sqlalchemy.orm import Session

from gymvol.catalog.seed import SeedResult
from gymvol.models import Exercise, User
from tests.sets_support import exercise_id, owner_headers, set_item, stored_sets, sync


@pytest.fixture
def headers(db_client: TestClient, user_factory: Callable[..., User]) -> dict[str, str]:
    return owner_headers(db_client, user_factory)


@pytest.fixture
def bench(seeded_catalog: SeedResult, db_engine: Engine) -> int:
    return exercise_id(db_engine, "barbell_bench_press")


@pytest.fixture
def pull_up(seeded_catalog: SeedResult, db_engine: Engine) -> int:
    return exercise_id(db_engine, "pull_up")


def test_creates_a_set(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    item = set_item(bench, weight_kg=60, reps=10, notes="")
    before = datetime.now(UTC)

    response = sync(db_client, headers, item)

    assert response.status_code == 200
    assert response.json() == {"results": [{"client_id": item["client_id"], "status": "applied"}]}
    [stored] = stored_sets(db_engine)
    with Session(db_engine) as session:
        owner = session.get(User, stored.user_id)
    assert owner is not None and owner.email == "dono@example.com"
    assert str(stored.client_id) == item["client_id"]
    assert (stored.exercise_id, stored.weight_kg, stored.reps) == (bench, Decimal("60.00"), 10)
    assert stored.is_warmup is False
    assert stored.notes is None
    assert stored.deleted_at is None
    # Assigned by the server, not sent by the device.
    assert stored.server_updated_at >= before - timedelta(seconds=5)


def test_same_client_id_three_times_stores_one_set(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    item = set_item(bench)

    statuses = [sync(db_client, headers, item) for _ in range(2)]
    # The third retry carries other values with the same updated_at: last-write-wins ignores it.
    statuses.append(sync(db_client, headers, {**item, "weight_kg": 70}))

    assert [r.status_code for r in statuses] == [200, 200, 200]
    assert [r.json()["results"][0]["status"] for r in statuses] == ["applied", "ignored", "ignored"]
    [stored] = stored_sets(db_engine)
    assert stored.weight_kg == Decimal("60.00")


def test_batch_reports_each_item_in_order(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    existing = set_item(bench)
    assert sync(db_client, headers, existing).status_code == 200
    first, second = set_item(bench, reps=8), set_item(bench, reps=6)

    response = sync(db_client, headers, first, second, existing)

    assert response.status_code == 200
    assert response.json()["results"] == [
        {"client_id": first["client_id"], "status": "applied"},
        {"client_id": second["client_id"], "status": "applied"},
        {"client_id": existing["client_id"], "status": "ignored"},
    ]
    assert len(stored_sets(db_engine)) == 3


def test_warmup_flag_and_notes_are_stored(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    response = sync(db_client, headers, set_item(bench, is_warmup=True, notes="  pegada fechada "))

    assert response.status_code == 200
    [stored] = stored_sets(db_engine)
    assert stored.is_warmup is True
    assert stored.notes == "pegada fechada"


def _future() -> str:
    return (datetime.now(UTC) + timedelta(hours=2)).isoformat()


@pytest.mark.parametrize(
    ("fields", "field"),
    [
        pytest.param({"reps": 0}, "reps", id="reps-zero"),
        pytest.param({"reps": 10.5}, "reps", id="reps-fraction"),
        pytest.param({"weight_kg": -1}, "weight_kg", id="negative-external"),
        pytest.param({"weight_kg": 60.125}, "weight_kg", id="three-decimals"),
        pytest.param({"notes": "x" * 301}, "notes", id="long-notes"),
        pytest.param({"exercise_id": 999_999}, "exercise_id", id="unknown-exercise"),
        pytest.param({"performed_at": "2026-12-20T10:00:00"}, "performed_at", id="naive"),
        pytest.param({"performed_at": None}, "performed_at", id="future"),
        pytest.param({"color": "blue"}, "color", id="unknown-field"),
    ],
)
def test_invalid_item_is_refused_and_nothing_is_written(
    db_client: TestClient,
    headers: dict[str, str],
    bench: int,
    db_engine: Engine,
    fields: dict[str, Any],
    field: str,
) -> None:
    if fields.get("performed_at", "") is None:
        fields = {"performed_at": _future()}

    response = sync(db_client, headers, set_item(bench, **fields))

    assert response.status_code == 422
    locs = [error["loc"] for error in response.json()["detail"]]
    assert ["body", "sets", 0, field] in locs
    assert stored_sets(db_engine) == []


def test_one_invalid_item_refuses_the_whole_batch(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    response = sync(db_client, headers, set_item(bench), set_item(bench, reps=0))

    assert response.status_code == 422
    assert [e["loc"] for e in response.json()["detail"]] == [["body", "sets", 1, "reps"]]
    assert stored_sets(db_engine) == []


def test_client_id_repeated_in_the_batch_is_refused(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    item = set_item(bench)

    response = sync(db_client, headers, item, {**item, "reps": 8})

    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert error["loc"] == ["body", "sets", 1, "client_id"]
    assert error["type"] == "duplicate_client_id"
    assert stored_sets(db_engine) == []


@pytest.mark.parametrize("count", [0, 101])
def test_batch_size_limits(
    db_client: TestClient, headers: dict[str, str], bench: int, count: int
) -> None:
    response = sync(db_client, headers, *[set_item(bench) for _ in range(count)])

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "sets"]


def test_batch_of_100_is_accepted(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    response = sync(db_client, headers, *[set_item(bench) for _ in range(100)])

    assert response.status_code == 200
    assert len(stored_sets(db_engine)) == 100


@pytest.mark.parametrize("weight", [10, 0, -20, -79.99])
def test_bodyweight_overload_and_assistance_are_accepted(
    db_client: TestClient, headers: dict[str, str], pull_up: int, weight: float
) -> None:
    response = sync(db_client, headers, set_item(pull_up, weight_kg=weight, reps=8))

    assert response.status_code == 200


@pytest.mark.parametrize("weight", [-80, -85])
def test_assistance_at_or_above_the_body_weight_is_refused(
    db_client: TestClient, headers: dict[str, str], pull_up: int, db_engine: Engine, weight: int
) -> None:
    response = sync(db_client, headers, set_item(pull_up, weight_kg=weight, reps=8))

    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert error["loc"] == ["body", "sets", 0, "weight_kg"]
    assert error["type"] == "assistance_exceeds_body_weight"
    assert stored_sets(db_engine) == []


def test_negative_external_load_has_its_own_code(
    db_client: TestClient, headers: dict[str, str], bench: int
) -> None:
    response = sync(db_client, headers, set_item(bench, weight_kg=-1))

    assert response.json()["detail"][0]["type"] == "negative_external_load"


def test_external_dumbbell_load_is_accepted(
    db_client: TestClient, headers: dict[str, str], seeded_catalog: SeedResult, db_engine: Engine
) -> None:
    curl = exercise_id(db_engine, "alternating_dumbbell_curl")

    response = sync(db_client, headers, set_item(curl, weight_kg=10, reps=12))

    assert response.status_code == 200


def test_inactive_exercise_is_accepted(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    with Session(db_engine) as session, session.begin():
        session.execute(update(Exercise).where(Exercise.id == bench).values(is_active=False))

    response = sync(db_client, headers, set_item(bench))

    assert response.status_code == 200


def test_performed_at_slightly_ahead_is_accepted(
    db_client: TestClient, headers: dict[str, str], bench: int
) -> None:
    ahead = (datetime.now(UTC) + timedelta(minutes=50)).isoformat()

    response = sync(db_client, headers, set_item(bench, performed_at=ahead))

    assert response.status_code == 200


def test_performed_at_in_the_future_has_its_own_code(
    db_client: TestClient, headers: dict[str, str], bench: int
) -> None:
    response = sync(db_client, headers, set_item(bench, performed_at=_future()))

    assert response.json()["detail"][0]["type"] == "performed_at_in_future"


@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("performed_at", "1999-12-31T23:59:00+00:00", "performed_at_out_of_range"),
        ("performed_at", "0001-01-01T00:00:00+00:00", "performed_at_out_of_range"),
        ("updated_at", "1999-12-31T23:59:00+00:00", "updated_at_out_of_range"),
        ("updated_at", "future", "updated_at_in_future"),
        ("updated_at", "9999-12-31T00:00:00+00:00", "updated_at_in_future"),
    ],
)
def test_dates_out_of_range_are_refused_and_nothing_is_written(
    db_client: TestClient,
    headers: dict[str, str],
    bench: int,
    db_engine: Engine,
    field: str,
    value: str,
    code: str,
) -> None:
    value = _future() if value == "future" else value
    bad = set_item(bench, **{field: value})

    response = sync(db_client, headers, set_item(bench), bad)

    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert (error["type"], error["loc"]) == (code, ["body", "sets", 1, field])
    assert stored_sets(db_engine) == []
    # Nothing out of range reached the database, so the day view still reads (slice 003 debt).
    assert db_client.get("/sets/day", headers=headers).status_code == 200


def test_first_accepted_instant_is_2000(
    db_client: TestClient, headers: dict[str, str], bench: int
) -> None:
    at = "2000-01-01T00:00:00+00:00"

    response = sync(db_client, headers, set_item(bench, performed_at=at, updated_at=at))

    assert response.status_code == 200


def test_client_id_of_another_user_is_a_conflict(
    db_client: TestClient,
    user_factory: Callable[..., User],
    headers: dict[str, str],
    bench: int,
    db_engine: Engine,
) -> None:
    other = owner_headers(db_client, user_factory, email="outro@example.com")
    item = set_item(bench, weight_kg=40)
    assert sync(db_client, other, item).status_code == 200

    response = sync(db_client, headers, set_item(bench), {**item, "weight_kg": 90})

    assert response.status_code == 409
    assert response.json() == {"detail": "client_id_conflict"}
    [stored] = stored_sets(db_engine)
    assert stored.weight_kg == Decimal("40.00")


def test_client_id_is_a_uuid(db_client: TestClient, headers: dict[str, str], bench: int) -> None:
    response = sync(db_client, headers, set_item(bench, client_id="not-a-uuid"))

    assert response.status_code == 422


def test_contract_types() -> None:
    from gymvol.main import app

    spec = app.openapi()
    schemas = spec["components"]["schemas"]

    assert spec["paths"]["/sets/sync"]["post"]["operationId"] == "syncSets"
    assert {"200", "401", "409", "422"} <= spec["paths"]["/sets/sync"]["post"]["responses"].keys()
    assert spec["paths"]["/sets/day"]["get"]["operationId"] == "listDaySets"
    # ADR-0016: decimals are plain JSON numbers in the contract.
    assert schemas["SetIn"]["properties"]["weight_kg"]["type"] == "number"
    assert schemas["WorkoutSet"]["properties"]["weight_kg"]["type"] == "number"
    assert schemas["WorkoutSet"]["properties"]["effective_load_kg"]["type"] == "number"
    assert schemas["SyncItemResult"]["properties"]["status"]["enum"] == ["applied", "ignored"]
