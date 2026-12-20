from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, update
from sqlalchemy.orm import Session

from gymvol.catalog.seed import SeedResult
from gymvol.models import Exercise, User, WorkoutSet
from tests.sets_support import exercise_id, owner_headers, set_item, sync

SUNDAY = "2025-12-21"
MONDAY = "2025-12-22"


@pytest.fixture
def headers(db_client: TestClient, user_factory: Callable[..., User]) -> dict[str, str]:
    return owner_headers(db_client, user_factory)


@pytest.fixture
def ids(seeded_catalog: SeedResult, db_engine: Engine) -> dict[str, int]:
    slugs = ("barbell_bench_press", "pull_up", "alternating_dumbbell_curl")
    return {slug: exercise_id(db_engine, slug) for slug in slugs}


def _day(client: TestClient, headers: dict[str, str], date: str | None = None):
    params = {"date": date} if date else {}
    return client.get("/sets/day", params=params, headers=headers)


def _at(local: str) -> str:
    """A local time in America/Sao_Paulo (-03:00, no DST since 2019)."""
    return f"{local}-03:00"


def _log(client: TestClient, headers: dict[str, str], exercise: int, at: str, **fields) -> None:
    response = sync(client, headers, set_item(exercise, performed_at=at, updated_at=at, **fields))
    assert response.status_code == 200, response.text


def test_us_2_5_examples_with_effective_load(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    pull_up, curl = ids["pull_up"], ids["alternating_dumbbell_curl"]
    _log(db_client, headers, pull_up, _at(f"{SUNDAY}T10:00:00"), weight_kg=10, reps=8)
    _log(db_client, headers, pull_up, _at(f"{SUNDAY}T10:05:00"), weight_kg=0, reps=12)
    _log(db_client, headers, pull_up, _at(f"{SUNDAY}T10:10:00"), weight_kg=-20, reps=6)
    _log(db_client, headers, curl, _at(f"{SUNDAY}T10:15:00"), weight_kg=10, reps=12)

    def loads() -> list[tuple[float, float]]:
        body = _day(db_client, headers, SUNDAY).json()
        return [(s["weight_kg"], s["effective_load_kg"]) for s in body["sets"]]

    assert loads() == [(10, 90), (0, 80), (-20, 60), (10, 10)]

    # ADR-0003: the current profile weight is read every time.
    assert db_client.patch("/profile", json={"weight_kg": 75}, headers=headers).status_code == 200
    assert loads() == [(10, 85), (0, 75), (-20, 55), (10, 10)]


def test_set_fields(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    item = set_item(
        ids["barbell_bench_press"],
        weight_kg=22.5,
        is_warmup=True,
        notes="pegada aberta",
        performed_at=_at(f"{SUNDAY}T09:30:00"),
    )
    assert sync(db_client, headers, item).status_code == 200

    response = _day(db_client, headers, SUNDAY)

    assert response.status_code == 200
    body = response.json()
    assert (body["date"], body["timezone"]) == (SUNDAY, "America/Sao_Paulo")
    [logged] = body["sets"]
    assert logged["client_id"] == item["client_id"]
    assert logged["exercise"] == {
        "id": ids["barbell_bench_press"],
        "name": "Supino reto com barra",
        "load_type": "external",
        "is_active": True,
    }
    assert (logged["weight_kg"], logged["effective_load_kg"], logged["reps"]) == (22.5, 22.5, 10)
    assert logged["is_warmup"] is True
    assert logged["notes"] == "pegada aberta"
    # Always UTC in the response; the app converts to the device clock.
    assert logged["performed_at"] == "2025-12-21T12:30:00Z"
    assert logged["server_updated_at"].endswith("Z")


def test_day_follows_the_profile_time_zone(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    bench = ids["barbell_bench_press"]
    # Sunday 23:30 local is Monday 02:30 UTC.
    _log(db_client, headers, bench, _at(f"{SUNDAY}T23:30:00"), reps=5)
    _log(db_client, headers, bench, _at(f"{MONDAY}T00:10:00"), reps=6)

    sunday = [s["reps"] for s in _day(db_client, headers, SUNDAY).json()["sets"]]
    monday = [s["reps"] for s in _day(db_client, headers, MONDAY).json()["sets"]]

    assert sunday == [5]
    assert monday == [6]


def test_day_uses_another_time_zone_when_the_profile_changes(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    _log(db_client, headers, ids["barbell_bench_press"], _at(f"{SUNDAY}T23:30:00"))
    db_client.patch("/profile", json={"timezone": "UTC"}, headers=headers)

    assert _day(db_client, headers, SUNDAY).json()["sets"] == []
    assert len(_day(db_client, headers, MONDAY).json()["sets"]) == 1


def test_default_day_is_today_in_the_profile_time_zone(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    item = set_item(ids["barbell_bench_press"])
    assert sync(db_client, headers, item).status_code == 200

    body = _day(db_client, headers).json()

    today = datetime.now(ZoneInfo("America/Sao_Paulo")).date().isoformat()
    if body["date"] != today:  # the day changed between the two lines
        today = datetime.now(ZoneInfo("America/Sao_Paulo")).date().isoformat()
    assert body["date"] == today
    assert [s["client_id"] for s in body["sets"]] == [item["client_id"]]


def test_only_the_users_own_sets_in_chronological_order(
    db_client: TestClient,
    user_factory: Callable[..., User],
    headers: dict[str, str],
    ids: dict[str, int],
) -> None:
    bench = ids["barbell_bench_press"]
    other = owner_headers(db_client, user_factory, email="outro@example.com")
    _log(db_client, other, bench, _at(f"{SUNDAY}T10:00:00"), reps=1)
    # Logged out of order on purpose.
    _log(db_client, headers, bench, _at(f"{SUNDAY}T11:00:00"), reps=3)
    _log(db_client, headers, bench, _at(f"{SUNDAY}T09:00:00"), reps=2)

    sets = _day(db_client, headers, SUNDAY).json()["sets"]

    assert [s["reps"] for s in sets] == [2, 3]


def test_deleted_sets_are_hidden(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    _log(db_client, headers, ids["barbell_bench_press"], _at(f"{SUNDAY}T10:00:00"))
    with Session(db_engine) as session, session.begin():
        session.execute(update(WorkoutSet).values(deleted_at=datetime.now(UTC)))

    assert _day(db_client, headers, SUNDAY).json()["sets"] == []


def test_inactive_exercise_is_still_shown(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    bench = ids["barbell_bench_press"]
    _log(db_client, headers, bench, _at(f"{SUNDAY}T10:00:00"))
    with Session(db_engine) as session, session.begin():
        session.execute(update(Exercise).where(Exercise.id == bench).values(is_active=False))

    [logged] = _day(db_client, headers, SUNDAY).json()["sets"]

    assert logged["exercise"]["is_active"] is False
    assert logged["exercise"]["name"] == "Supino reto com barra"
    assert logged["exercise"]["load_type"] == "external"


@pytest.mark.parametrize("date", ["2026-13-01", "ontem", "9999-12-31"])
def test_invalid_date_is_refused(db_client: TestClient, headers: dict[str, str], date: str) -> None:
    response = _day(db_client, headers, date)

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["query", "date"]


def test_empty_day(db_client: TestClient, headers: dict[str, str]) -> None:
    body = _day(db_client, headers, SUNDAY).json()

    assert body == {"date": SUNDAY, "timezone": "America/Sao_Paulo", "sets": []}


def test_day_bounds_handle_dst_days() -> None:
    from gymvol.sets.service import day_bounds

    # Sao Paulo had DST until 2019: 2018-11-04 started at 01:00 (23-hour day).
    start, end = day_bounds(datetime(2018, 11, 4).date(), "America/Sao_Paulo")
    assert end - start == timedelta(hours=23)


def test_first_day_of_the_calendar_east_of_utc_is_refused(
    db_client: TestClient, headers: dict[str, str]
) -> None:
    db_client.patch("/profile", json={"timezone": "Asia/Tokyo"}, headers=headers)

    response = _day(db_client, headers, "0001-01-01")

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["query", "date"]
