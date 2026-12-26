"""GET /metrics/week (slice 006): US-4.1, RF-D1 to RF-D4 and RF-D7."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, update
from sqlalchemy.orm import Session

from gymvol.catalog.seed import SeedResult
from gymvol.main import app
from gymvol.models import Exercise, User, WorkoutSet
from tests.sets_support import BODY_WEIGHT, exercise_id, owner_headers, set_item, sync

# A past week (Monday 15/12 to Sunday 21/12/2025) and the one before it.
WEEK = "2025-12-18"
BENCH, PULL_UP, CURL = "barbell_bench_press", "pull_up", "alternating_dumbbell_curl"
# ADR-0001 order.
MUSCLES = [
    "chest",
    "back",
    "front_side_delts",
    "rear_delts",
    "biceps",
    "triceps",
    "forearms",
    "quads",
    "hamstrings",
    "glutes",
    "adductors",
    "calves",
    "abs",
]


@pytest.fixture
def headers(db_client: TestClient, user_factory: Callable[..., User]) -> dict[str, str]:
    return owner_headers(db_client, user_factory)


@pytest.fixture
def ids(seeded_catalog: SeedResult, db_engine: Engine) -> dict[str, int]:
    return {slug: exercise_id(db_engine, slug) for slug in (BENCH, PULL_UP, CURL)}


def _at(local: str) -> str:
    """A local time in America/Sao_Paulo (-03:00, no DST since 2019)."""
    return f"{local}-03:00"


def _log(client: TestClient, headers: dict[str, str], exercise: int, at: str, **fields) -> dict:
    item = set_item(exercise, performed_at=at, updated_at=at, **fields)
    response = sync(client, headers, item)
    assert response.status_code == 200, response.text
    return item


def _change(client: TestClient, headers: dict[str, str], item: dict, **fields) -> dict:
    """A newer version of a pushed set."""
    newer = datetime.fromisoformat(item["updated_at"]) + timedelta(minutes=1)
    changed = {**item, "updated_at": newer.isoformat(), **fields}
    response = sync(client, headers, changed)
    assert response.status_code == 200, response.text
    assert response.json()["results"][0]["status"] == "applied"
    return changed


def _insert(engine: Engine, exercise: int, at: datetime) -> None:
    """A 60 x 10 set straight in the database: the push refuses dates in the future."""
    with Session(engine) as session:
        user_id = session.scalars(select(User.id)).one()
        session.add(
            WorkoutSet(
                client_id=uuid4(),
                user_id=user_id,
                exercise_id=exercise,
                weight_kg=Decimal(60),
                reps=10,
                performed_at=at,
                updated_at=at,
            )
        )
        session.commit()


def _week(client: TestClient, headers: dict[str, str], date: str | None = WEEK) -> dict:
    response = client.get("/metrics/week", params={"date": date} if date else {}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _rows(rows: list[dict], week: str = "current") -> dict[str, tuple[float, float]]:
    """{name: (sets, tonnage)} of the rows with a set in the week."""
    return {
        row["name"]: (row[week]["sets"], row[week]["tonnage_kg"])
        for row in rows
        if row[week]["sets"]
    }


def _bench_sets(body: dict) -> tuple[int, int]:
    """Bench press sets in (previous, current) week."""
    return tuple(
        _rows(body["exercises"], week).get("Supino reto com barra", (0, 0))[0]
        for week in ("previous", "current")
    )


def test_base_example_of_the_spec(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    _log(db_client, headers, ids[BENCH], _at("2025-12-16T18:00:00"), weight_kg=40, is_warmup=True)
    for minute in (5, 10, 15):
        _log(db_client, headers, ids[BENCH], _at(f"2025-12-16T18:{minute:02}:00"))
    _log(db_client, headers, ids[PULL_UP], _at("2025-12-18T18:00:00"), weight_kg=10, reps=8)

    body = _week(db_client, headers)

    assert body["timezone"] == "America/Sao_Paulo"
    assert body["current_week"] == {"start": "2025-12-15", "end": "2025-12-21", "is_deload": False}
    assert body["previous_week"] == {"start": "2025-12-08", "end": "2025-12-14", "is_deload": False}
    muscles = _rows(body["muscles"])
    assert {
        name: muscles[name]
        for name in (
            "Peito",
            "Tríceps",
            "Deltoide anterior + lateral",
            "Costas / dorsais",
            "Bíceps",
        )
    } == {
        "Peito": (3, 1800),
        "Tríceps": (1.5, 900),
        "Deltoide anterior + lateral": (1.5, 900),
        "Costas / dorsais": (1, 720),
        "Bíceps": (0.5, 360),
    }
    assert _rows(body["exercises"]) == {
        "Supino reto com barra": (3, 1800),
        "Barra fixa pronada": (1, 720),
    }
    # The same sets are the "previous" week of the week after.
    later = _week(db_client, headers, "2025-12-22")
    assert _rows(later["muscles"], "previous") == muscles
    assert _rows(later["muscles"]) == {}
    assert _rows(later["exercises"], "previous") == _rows(body["exercises"])


def test_week_boundary_follows_the_profile_time_zone(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    sao_paulo = ZoneInfo("America/Sao_Paulo")
    _insert(db_engine, ids[BENCH], datetime(2026, 12, 20, 23, 30, tzinfo=sao_paulo))
    _insert(db_engine, ids[BENCH], datetime(2026, 12, 21, 0, 0, tzinfo=sao_paulo))

    body = _week(db_client, headers, "2026-12-27")
    assert body["current_week"] == {"start": "2026-12-21", "end": "2026-12-27", "is_deload": False}
    assert _bench_sets(body) == (1, 1)
    # Any day of the week gives the same weeks.
    assert _week(db_client, headers, "2026-12-21") == body

    db_client.patch("/profile", json={"timezone": "UTC"}, headers=headers)
    assert _bench_sets(_week(db_client, headers, "2026-12-27")) == (0, 2)


def test_week_across_the_new_year(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    sao_paulo = ZoneInfo("America/Sao_Paulo")
    _insert(db_engine, ids[BENCH], datetime(2026, 12, 28, 0, 0, tzinfo=sao_paulo))
    _insert(db_engine, ids[BENCH], datetime(2027, 1, 3, 23, 59, tzinfo=sao_paulo))

    for day in ("2026-12-31", "2027-01-01"):
        body = _week(db_client, headers, day)
        assert body["current_week"] == {
            "start": "2026-12-28",
            "end": "2027-01-03",
            "is_deload": False,
        }
        assert _bench_sets(body) == (0, 2)


@pytest.mark.parametrize(
    ("performed_at", "week"),
    [
        # 25-hour Sunday: the week lasts 169 hours, and its last one still counts.
        (datetime(2026, 11, 1, 23, 30), "2026-10-26"),
        # 23-hour Sunday: the week lasts 167 hours, and Monday midnight is already the next one.
        (datetime(2026, 3, 9, 0, 0), "2026-03-09"),
    ],
    ids=["dst-ends", "dst-starts"],
)
def test_weeks_with_a_dst_change(
    db_client: TestClient,
    headers: dict[str, str],
    ids: dict[str, int],
    db_engine: Engine,
    performed_at: datetime,
    week: str,
) -> None:
    db_client.patch("/profile", json={"timezone": "America/New_York"}, headers=headers)
    _insert(db_engine, ids[BENCH], performed_at.replace(tzinfo=ZoneInfo("America/New_York")))

    assert _bench_sets(_week(db_client, headers, week)) == (0, 1)
    next_week = (datetime.fromisoformat(week) + timedelta(days=7)).date().isoformat()
    assert _bench_sets(_week(db_client, headers, next_week)) == (1, 0)


def test_legacy_time_zone_name(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    # Accepted by the profile, but not known by every PostgreSQL build (plan P2).
    response = db_client.patch(
        "/profile", json={"timezone": "America/Buenos_Aires"}, headers=headers
    )
    assert response.status_code == 200
    _log(db_client, headers, ids[BENCH], _at("2025-12-21T23:30:00"))

    assert _bench_sets(_week(db_client, headers)) == (0, 1)


def test_warmups_and_deleted_sets_do_not_count(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    _log(db_client, headers, ids[CURL], _at("2025-12-16T18:00:00"), is_warmup=True)
    deleted = _log(db_client, headers, ids[BENCH], _at("2025-12-16T18:05:00"))
    _change(db_client, headers, deleted, deleted_at=deleted["updated_at"])
    # A tombstone may hold a load that is invalid for the profile (slice 005, D5).
    invalid = _log(db_client, headers, ids[PULL_UP], _at("2025-12-16T18:10:00"), weight_kg=-20)
    _change(db_client, headers, invalid, weight_kg=-85, deleted_at=invalid["updated_at"])

    body = _week(db_client, headers)

    assert _rows(body["muscles"]) == {}
    assert body["exercises"] == []


def test_assisted_sets_never_have_negative_tonnage(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    _log(db_client, headers, ids[PULL_UP], _at("2025-12-16T18:00:00"), weight_kg=-20, reps=10)
    assert _rows(_week(db_client, headers)["exercises"]) == {"Barra fixa pronada": (1, 600)}

    db_client.patch("/profile", json={"weight_kg": 20}, headers=headers)

    body = _week(db_client, headers)
    assert _rows(body["exercises"]) == {"Barra fixa pronada": (1, 0)}
    assert _rows(body["muscles"])["Costas / dorsais"] == (1, 0)


def test_effective_load_is_the_same_in_sql_and_in_python(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    # One set of one repetition per exercise: its tonnage is its effective load.
    with Session(db_engine) as session:
        bodyweight = list(
            session.scalars(select(Exercise.id).where(Exercise.load_type == "bodyweight").limit(4))
        )
    assert len(bodyweight) == 4
    loads = [(ids[BENCH], 62.5), (ids[CURL], 0)]
    loads += list(zip(bodyweight, (12.25, 0, -30.5, -79.99), strict=True))
    for minute, (exercise, weight) in enumerate(loads):
        at = _at(f"2025-12-18T18:{minute:02}:00")
        _log(db_client, headers, exercise, at, weight_kg=weight, reps=1)

    seen = []
    for profile_weight in (float(BODY_WEIGHT), 45.75, 20):
        db_client.patch("/profile", json={"weight_kg": profile_weight}, headers=headers)
        day = db_client.get("/sets/day", params={"date": WEEK}, headers=headers).json()
        in_python = {s["exercise"]["id"]: s["effective_load_kg"] for s in day["sets"]}
        in_sql = {
            e["id"]: e["current"]["tonnage_kg"] for e in _week(db_client, headers)["exercises"]
        }
        assert len(in_sql) == len(loads)
        assert in_sql == in_python
        seen.append(in_sql)
    assert seen[0] != seen[1] != seen[2]


def test_every_kind_of_edit_is_in_the_next_read(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    def exercises(week: str = "current") -> dict[str, tuple[float, float]]:
        return _rows(_week(db_client, headers)["exercises"], week)

    item = _log(db_client, headers, ids[BENCH], _at("2025-12-16T18:00:00"))
    assert exercises() == {"Supino reto com barra": (1, 600)}

    item = _change(db_client, headers, item, weight_kg=70, reps=5)
    assert exercises() == {"Supino reto com barra": (1, 350)}

    item = _change(db_client, headers, item, is_warmup=True)
    assert exercises() == {}
    item = _change(db_client, headers, item, is_warmup=False)

    item = _change(db_client, headers, item, exercise_id=ids[PULL_UP], weight_kg=10)
    assert exercises() == {"Barra fixa pronada": (1, 450)}

    # Sunday 23:30 of the week before: out of one week, into the other.
    item = _change(db_client, headers, item, performed_at=_at("2025-12-14T23:30:00"))
    assert exercises() == {}
    assert exercises("previous") == {"Barra fixa pronada": (1, 450)}

    item = _change(db_client, headers, item, deleted_at=item["updated_at"])
    assert exercises("previous") == {}
    _change(db_client, headers, item, deleted_at=None)
    assert exercises("previous") == {"Barra fixa pronada": (1, 450)}


def test_profile_weight_changes_only_the_body_weight_tonnage(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    for day in ("2025-12-10", "2025-12-17"):
        _log(db_client, headers, ids[BENCH], _at(f"{day}T18:00:00"))
        _log(db_client, headers, ids[PULL_UP], _at(f"{day}T18:05:00"), weight_kg=0)

    db_client.patch("/profile", json={"weight_kg": 85}, headers=headers)

    body = _week(db_client, headers)
    for week in ("previous", "current"):
        assert _rows(body["exercises"], week) == {
            "Supino reto com barra": (1, 600),
            "Barra fixa pronada": (1, 850),
        }


def test_inactive_exercises_count_and_names_sort_without_accents(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    names = {ids[BENCH]: "Zulu", ids[PULL_UP]: "Ágil", ids[CURL]: "alfa"}
    with Session(db_engine) as session:
        for exercise, name in names.items():
            session.execute(
                update(Exercise).where(Exercise.id == exercise).values(name=name, is_active=False)
            )
        session.commit()
    # Only in the previous week: still listed.
    _log(db_client, headers, ids[BENCH], _at("2025-12-10T18:00:00"))
    _log(db_client, headers, ids[CURL], _at("2025-12-17T18:00:00"))
    _log(db_client, headers, ids[PULL_UP], _at("2025-12-17T18:05:00"))

    names_in_order = [e["name"] for e in _week(db_client, headers)["exercises"]]

    assert names_in_order == ["Ágil", "alfa", "Zulu"]


def test_without_sets_the_13_muscles_come_with_zero(
    db_client: TestClient, headers: dict[str, str]
) -> None:
    body = _week(db_client, headers)

    assert [m["slug"] for m in body["muscles"]] == MUSCLES
    zero = {"sets": 0, "tonnage_kg": 0}
    assert all(m["current"] == zero and m["previous"] == zero for m in body["muscles"])
    assert body["exercises"] == []


def test_sets_of_another_user_do_not_count(
    db_client: TestClient,
    user_factory: Callable[..., User],
    headers: dict[str, str],
    ids: dict[str, int],
) -> None:
    other = owner_headers(db_client, user_factory, email="outra@example.com")
    _log(db_client, other, ids[BENCH], _at("2025-12-17T18:00:00"))

    assert _bench_sets(_week(db_client, headers)) == (0, 0)
    assert _bench_sets(_week(db_client, other)) == (0, 1)


def test_sums_are_exact(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    for minute in range(3):
        at = _at(f"2025-12-17T18:{minute:02}:00")
        _log(db_client, headers, ids[BENCH], at, weight_kg=0.1, reps=1)

    # 0.1 + 0.1 + 0.1 is 0.30000000000000004 in floating point.
    assert _rows(_week(db_client, headers)["exercises"]) == {"Supino reto com barra": (3, 0.3)}


def test_contract_uses_plain_numbers() -> None:
    schemas = app.openapi()["components"]["schemas"]

    muscle, exercise = (
        schemas["MuscleTotals"]["properties"],
        schemas["ExerciseTotals"]["properties"],
    )
    assert muscle["sets"]["type"] == "number"
    assert muscle["tonnage_kg"]["type"] == exercise["tonnage_kg"]["type"] == "number"
    assert exercise["sets"]["type"] == "integer"


def test_default_week_is_the_current_one_in_the_profile_time_zone(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    # UTC+14: the day, and once a week the week, is ahead of UTC.
    zone = "Pacific/Kiritimati"
    db_client.patch("/profile", json={"timezone": zone}, headers=headers)
    now = datetime.now(UTC).isoformat()
    _log(db_client, headers, ids[BENCH], now)

    before = datetime.now(ZoneInfo(zone)).date()
    body = _week(db_client, headers, None)
    after = datetime.now(ZoneInfo(zone)).date()

    mondays = {(d - timedelta(days=d.weekday())).isoformat() for d in (before, after)}
    assert body["current_week"]["start"] in mondays
    assert sum(_bench_sets(body)) == 1


@pytest.mark.parametrize("date", ["2026-13-01", "ontem", "0001-01-01", "9999-12-31"])
def test_invalid_dates_are_refused(
    db_client: TestClient, headers: dict[str, str], date: str
) -> None:
    response = db_client.get("/metrics/week", params={"date": date}, headers=headers)

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["query", "date"]
