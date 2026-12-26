"""Trend, attention list and deload in GET /metrics/week (slice 007): US-4.2, US-4.3, US-5.3."""

from collections.abc import Callable, Sequence
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from gymvol.catalog.seed import SeedResult
from gymvol.models import User, WorkoutSet
from tests.conftest import login
from tests.sets_support import exercise_id, owner_headers, set_item, sync

SAO_PAULO = ZoneInfo("America/Sao_Paulo")
WEEK = timedelta(days=7)
# "Current" week of the tests, already over: Monday 15/12/2025.
CURRENT = date(2025, 12, 15)
BENCH, PULL_UP, CURL = "barbell_bench_press", "pull_up", "alternating_dumbbell_curl"
BENCH_NAME, PULL_UP_NAME = "Supino reto com barra", "Barra fixa pronada"

# The table of the spec: value per complete week, oldest first; "d" marks a deload.
SPEC_TABLE = [
    ([10], "insufficient_data", None),
    ([10, 9], "regressing", -10),
    ([10, 12, 10], "progressing", 10),
    ([10, 10, 11, 10.5], "progressing", 7.5),
    ([10, 10, 10, 11], "progressing", 5),
    ([10, 10, 10, 10.5], "stable", 2.5),
    ([10, 10, 10, 9], "regressing", -5),
    ([10, 10, "5d", 10, 10], "stable", 0),
    ([10, 10, 0, 0], "regressing", -100),
    ([10, 0, 0, 0], "insufficient_data", None),
    ([10, 0, 0, 10, 10], "progressing", None),
]


@pytest.fixture
def headers(db_client: TestClient, user_factory: Callable[..., User]) -> dict[str, str]:
    return owner_headers(db_client, user_factory)


@pytest.fixture
def ids(seeded_catalog: SeedResult, db_engine: Engine) -> dict[str, int]:
    return {slug: exercise_id(db_engine, slug) for slug in (BENCH, PULL_UP, CURL)}


def _weeks_ago(n: int, clock: time = time(18), weekday: int = 1) -> datetime:
    """`n` weeks before the current week (0 is the current one), in São Paulo."""
    return datetime.combine(CURRENT - WEEK * n + timedelta(days=weekday), clock, SAO_PAULO)


def _insert(engine: Engine, exercise: int, at: datetime, count: int = 1, **fields) -> None:
    values = {"weight_kg": Decimal(60), "reps": 10, **fields}
    with Session(engine) as session:
        user_id = session.scalars(select(User.id).order_by(User.id)).first()
        session.add_all(
            WorkoutSet(
                client_id=uuid4(),
                user_id=user_id,
                exercise_id=exercise,
                performed_at=at,
                updated_at=at,
                **values,
            )
            for _ in range(count)
        )
        session.commit()


def _bench_history(engine: Engine, ids: dict[str, int], sets: Sequence[int]) -> None:
    """Bench press sets per complete week, oldest first."""
    for index, count in enumerate(sets):
        if count:
            _insert(engine, ids[BENCH], _weeks_ago(len(sets) - index), count)


def _week(client: TestClient, headers: dict[str, str], day: date = CURRENT) -> dict:
    response = client.get("/metrics/week", params={"date": day.isoformat()}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _trend(body: dict, name: str, kind: str = "muscles") -> dict:
    return next(row["trend"] for row in body[kind] if row["name"] == name)


def _status(client: TestClient, headers: dict[str, str], name: str = "Peito") -> tuple:
    trend = _trend(_week(client, headers), name)
    return trend["status"], trend["change_percent"]


def _mark(client: TestClient, headers: dict[str, str], week: date, method: str = "PUT") -> None:
    response = client.request(method, f"/deload-weeks/{week}", headers=headers)
    assert response.status_code == 204, response.text


@pytest.mark.parametrize(("values", "status", "percent"), SPEC_TABLE)
def test_table_of_the_spec(
    db_client: TestClient,
    headers: dict[str, str],
    ids: dict[str, int],
    db_engine: Engine,
    values: list[float | str],
    status: str,
    percent: float | None,
) -> None:
    for index, value in enumerate(values):
        ago = len(values) - index
        if isinstance(value, str):
            _mark(db_client, headers, CURRENT - WEEK * ago)
            value = float(value.removesuffix("d"))
        # Exercise: tonnage of 10 x the value. Muscle: biceps is worth 0.5 per pull-up set, and
        # 1 per curl, so half values are possible.
        if value:
            _insert(db_engine, ids[BENCH], _weeks_ago(ago), weight_kg=Decimal(str(value)))
            _insert(db_engine, ids[CURL], _weeks_ago(ago), int(value))
            _insert(db_engine, ids[PULL_UP], _weeks_ago(ago), int(value % 1 * 2))
    # Keeps the exercise among the rows, whatever its last complete week.
    _insert(db_engine, ids[BENCH], _weeks_ago(0), weight_kg=Decimal(99))

    body = _week(db_client, headers)

    for trend in (_trend(body, "Bíceps"), _trend(body, BENCH_NAME, "exercises")):
        assert (trend["status"], trend["change_percent"]) == (status, percent)
        assert (trend["recent_average"] is None) == (status == "insufficient_data")


def test_the_current_week_counts_only_after_it_ends(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    _bench_history(db_engine, ids, [2, 2])
    # The last minute of the current week in the profile time zone (already Monday in UTC).
    _insert(db_engine, ids[BENCH], _weeks_ago(0, time(23, 59), weekday=6), 5)
    assert _status(db_client, headers) == ("stable", 0)

    after = _week(db_client, headers, CURRENT + WEEK)
    trend = _trend(after, "Peito")
    assert (trend["status"], trend["previous_average"], trend["recent_average"]) == (
        "progressing",
        2,
        3.5,
    )


def test_each_item_uses_its_own_lens(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    for ago, load in ((4, 60), (3, 60), (2, 66), (1, 66)):
        _insert(db_engine, ids[BENCH], _weeks_ago(ago), 3, weight_kg=Decimal(load))

    body = _week(db_client, headers)

    assert _trend(body, "Peito") == {
        "status": "stable",
        "change_percent": 0,
        "previous_average": 3,
        "recent_average": 3,
        "no_recent_sets": False,
    }
    assert _trend(body, BENCH_NAME, "exercises") == {
        "status": "progressing",
        "change_percent": 10,
        "previous_average": 1800,
        "recent_average": 1980,
        "no_recent_sets": False,
    }


def test_warmups_and_deleted_sets_do_not_count(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    # If they started the history, 4 weeks ago would be zero and the trend "progressing".
    _insert(db_engine, ids[BENCH], _weeks_ago(4), is_warmup=True)
    _insert(db_engine, ids[BENCH], _weeks_ago(4), deleted_at=_weeks_ago(4))
    _insert(db_engine, ids[BENCH], _weeks_ago(2), 2)
    # If they counted as data, there would be 2 weeks.
    _insert(db_engine, ids[BENCH], _weeks_ago(1), is_warmup=True)
    assert _status(db_client, headers) == ("insufficient_data", None)

    _insert(db_engine, ids[BENCH], _weeks_ago(1), 2)
    assert _status(db_client, headers) == ("stable", 0)


def test_changing_past_sets_changes_the_next_read(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int]
) -> None:
    def push(item: dict) -> None:
        assert sync(db_client, headers, item).json()["results"][0]["status"] == "applied"

    def log(ago: int, minute: int = 0) -> dict:
        at = _weeks_ago(ago, time(18, minute)).isoformat()
        item = set_item(ids[BENCH], performed_at=at, updated_at=at)
        push(item)
        return item

    first = log(3)
    log(2)
    log(1)
    extra = log(1, 5)
    assert _status(db_client, headers) == ("progressing", 50)

    stamp = _weeks_ago(0)
    deleted = {**extra, "updated_at": stamp.isoformat(), "deleted_at": stamp.isoformat()}
    push(deleted)
    assert _status(db_client, headers) == ("stable", 0)

    restored = {**extra, "updated_at": (stamp + timedelta(minutes=1)).isoformat()}
    push(restored)
    assert _status(db_client, headers) == ("progressing", 50)

    moved = {
        **restored,
        "updated_at": (stamp + timedelta(minutes=2)).isoformat(),
        "performed_at": _weeks_ago(3, time(19)).isoformat(),
    }
    push(moved)
    assert _status(db_client, headers) == ("regressing", -50)

    # Without its first week the history starts later: 1 against 1.
    for item, minutes in ((first, 3), (moved, 4)):
        at = (stamp + timedelta(minutes=minutes)).isoformat()
        push({**item, "updated_at": at, "deleted_at": at})
    assert _status(db_client, headers) == ("stable", 0)


@pytest.mark.parametrize(
    ("timezone", "sunday", "current"),
    [
        ("America/Sao_Paulo", datetime(2025, 12, 14, 23, 30), date(2025, 12, 15)),
        # The week from 29/12/2025 to 04/01/2026.
        ("America/Sao_Paulo", datetime(2026, 1, 4, 23, 30), date(2026, 1, 5)),
        # The 25-hour Sunday of the end of the daylight saving time.
        ("America/New_York", datetime(2025, 11, 2, 23, 30), date(2025, 11, 3)),
    ],
    ids=["sunday", "new-year", "dst"],
)
def test_sunday_night_belongs_to_the_week_that_ends(
    db_client: TestClient,
    headers: dict[str, str],
    ids: dict[str, int],
    db_engine: Engine,
    timezone: str,
    sunday: datetime,
    current: date,
) -> None:
    db_client.patch("/profile", json={"timezone": timezone}, headers=headers)
    at = sunday.replace(tzinfo=ZoneInfo(timezone))
    _insert(db_engine, ids[BENCH], at - timedelta(days=7), 2)
    _insert(db_engine, ids[BENCH], at, 3)

    trend = _trend(_week(db_client, headers, current), "Peito")
    assert (trend["previous_average"], trend["recent_average"]) == (2, 3)


def test_a_new_exercise_starts_its_own_history(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    for ago in (6, 5, 4, 3, 2, 1):
        _insert(db_engine, ids[BENCH], _weeks_ago(ago), 2)
    _insert(db_engine, ids[CURL], _weeks_ago(1))
    body = _week(db_client, headers)
    assert _trend(body, "Peito")["status"] == "stable"
    assert _trend(body, "Bíceps")["status"] == "insufficient_data"

    # A muscle starts with the first exercise that trains it.
    _insert(db_engine, ids[PULL_UP], _weeks_ago(2), 2)
    trend = _trend(_week(db_client, headers), "Bíceps")
    assert (trend["status"], trend["previous_average"], trend["recent_average"]) == ("stable", 1, 1)


def test_attention_lists_what_regresses_by_decrease(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    # Pull-ups stopped 2 weeks ago; bench from 4 to 3 sets; curls grew.
    for ago in (4, 3):
        _insert(db_engine, ids[PULL_UP], _weeks_ago(ago), 2, weight_kg=Decimal(0))
        _insert(db_engine, ids[BENCH], _weeks_ago(ago), 4)
        _insert(db_engine, ids[CURL], _weeks_ago(ago), 1)
    for ago in (2, 1):
        _insert(db_engine, ids[BENCH], _weeks_ago(ago), 3)
        _insert(db_engine, ids[CURL], _weeks_ago(ago), 5)

    body = _week(db_client, headers)

    attention = body["attention"]
    exercises = [(row["name"], row["trend"]) for row in attention["exercises"]]
    assert exercises == [
        (
            PULL_UP_NAME,
            {
                "status": "regressing",
                "change_percent": -100,
                "previous_average": 1600,
                "recent_average": 0,
                "no_recent_sets": True,
            },
        ),
        (
            BENCH_NAME,
            {
                "status": "regressing",
                "change_percent": -25,
                "previous_average": 2400,
                "recent_average": 1800,
                "no_recent_sets": False,
            },
        ),
    ]
    assert [row["id"] for row in attention["exercises"]] == [ids[PULL_UP], ids[BENCH]]
    names = [row["name"] for row in attention["muscles"]]
    changes = [row["trend"]["change_percent"] for row in attention["muscles"]]
    assert names[0] == "Costas / dorsais"
    assert changes == sorted(changes)
    # Same decrease: by name. Biceps grew.
    assert names[-3:] == ["Deltoide anterior + lateral", "Peito", "Tríceps"]
    assert "Bíceps" not in names
    regressing = {row["name"] for row in body["muscles"] if row["trend"]["status"] == "regressing"}
    assert set(names) == regressing
    # The pull-up is not in the two weeks of the screen, so only the attention list has it.
    assert PULL_UP_NAME not in [row["name"] for row in body["exercises"]]


def test_nothing_to_list_without_sets(db_client: TestClient, headers: dict[str, str]) -> None:
    body = _week(db_client, headers)

    assert body["attention"] == {"muscles": [], "exercises": []}
    assert {row["trend"]["status"] for row in body["muscles"]} == {"insufficient_data"}


def test_deload_leaves_the_window_and_changes_no_total(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    # 5 weeks: the oldest enters the window when another one leaves.
    _bench_history(db_engine, ids, [8, 4, 4, 4, 2])
    before = _week(db_client, headers)
    assert _status(db_client, headers) == ("regressing", -25)

    last = CURRENT - WEEK
    _mark(db_client, headers, last)

    marked = _week(db_client, headers)
    trend = _trend(marked, "Peito")
    assert (trend["previous_average"], trend["recent_average"]) == (6, 4)
    assert (marked["current_week"]["is_deload"], marked["previous_week"]["is_deload"]) == (
        False,
        True,
    )
    for kind in ("muscles", "exercises"):
        assert [(r["current"], r["previous"]) for r in marked[kind]] == [
            (r["current"], r["previous"]) for r in before[kind]
        ]

    _mark(db_client, headers, last, "DELETE")
    assert _week(db_client, headers) == before


def test_a_new_threshold_is_used_in_the_next_read(
    db_client: TestClient, headers: dict[str, str], ids: dict[str, int], db_engine: Engine
) -> None:
    _bench_history(db_engine, ids, [20, 20, 22, 21])
    assert _status(db_client, headers) == ("progressing", 7.5)

    db_client.patch("/profile", json={"trend_threshold_percent": 10}, headers=headers)

    assert _status(db_client, headers) == ("stable", 7.5)


def test_another_user_changes_nothing(
    db_client: TestClient,
    headers: dict[str, str],
    ids: dict[str, int],
    db_engine: Engine,
    user_factory: Callable[..., User],
) -> None:
    _bench_history(db_engine, ids, [2, 2])
    before = _week(db_client, headers)
    user_factory(email="other@example.com")
    token = login(db_client, email="other@example.com").json()["access_token"]
    other = {"Authorization": f"Bearer {token}"}
    for ago in (3, 1):
        at = _weeks_ago(ago).isoformat()
        sync(db_client, other, set_item(ids[BENCH], performed_at=at, updated_at=at))
    _mark(db_client, other, CURRENT - WEEK)
    db_client.patch("/profile", json={"trend_threshold_percent": 20}, headers=other)

    assert _week(db_client, headers) == before
    assert _week(db_client, other)["previous_week"]["is_deload"] is True


@pytest.mark.parametrize("day", ["0001-01-15", "0001-02-20", "9999-12-20"])
def test_edges_of_the_calendar(
    db_client: TestClient,
    headers: dict[str, str],
    ids: dict[str, int],
    db_engine: Engine,
    day: str,
) -> None:
    _bench_history(db_engine, ids, [2, 2])

    assert _trend(_week(db_client, headers, date.fromisoformat(day)), "Peito")["status"] == (
        "insufficient_data"
    )
