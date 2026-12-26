"""Deload weeks (slice 007): US-4.2, RF-D6."""

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from gymvol.models import User
from gymvol.sets.service import today
from tests.conftest import login

WEEK = timedelta(days=7)


def _monday(timezone: str = "America/Sao_Paulo") -> date:
    day = today(timezone)
    return day - timedelta(days=day.weekday())


def _list(client: TestClient, headers: dict[str, str]) -> dict:
    response = client.get("/deload-weeks", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _marked(client: TestClient, headers: dict[str, str]) -> list[str]:
    return [week["start"] for week in _list(client, headers)["weeks"] if week["is_deload"]]


def _stored(engine: Engine) -> list[date]:
    with engine.connect() as conn:
        return list(conn.execute(text("SELECT week_start FROM deload_weeks")).scalars())


def test_lists_the_current_week_and_the_12_before_it(
    db_client: TestClient, auth_headers: dict[str, str]
) -> None:
    body = _list(db_client, auth_headers)

    current = _monday()
    assert body == {
        "timezone": "America/Sao_Paulo",
        "weeks": [
            {
                "start": (current - WEEK * n).isoformat(),
                "end": (current - WEEK * n + timedelta(days=6)).isoformat(),
                "is_deload": False,
            }
            for n in range(13)
        ],
    }


def test_the_current_week_follows_the_profile_time_zone(
    db_client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    # Monday 02h30 UTC: still Sunday in São Paulo, already Monday in Tokyo.
    now = datetime(2026, 12, 21, 2, 30, tzinfo=UTC)
    monkeypatch.setattr("gymvol.api.deloads.today", lambda timezone: today(timezone, now))
    assert _list(db_client, auth_headers)["weeks"][0]["start"] == "2026-12-14"
    refused = db_client.put("/deload-weeks/2026-12-21", headers=auth_headers)
    assert refused.status_code == 422

    db_client.patch("/profile", json={"timezone": "Asia/Tokyo"}, headers=auth_headers)

    assert _list(db_client, auth_headers)["weeks"][0]["start"] == "2026-12-21"
    accepted = db_client.put("/deload-weeks/2026-12-21", headers=auth_headers)
    assert accepted.status_code == 204


def test_marking_and_unmarking_are_idempotent(
    db_client: TestClient, auth_headers: dict[str, str]
) -> None:
    # The current week may be marked too.
    weeks = [_monday().isoformat(), (_monday() - WEEK * 3).isoformat()]
    for week in weeks:
        for _ in range(2):
            response = db_client.put(f"/deload-weeks/{week}", headers=auth_headers)
            assert (response.status_code, response.content) == (204, b"")
    assert _marked(db_client, auth_headers) == weeks

    for _ in range(2):
        response = db_client.delete(f"/deload-weeks/{weeks[0]}", headers=auth_headers)
        assert (response.status_code, response.content) == (204, b"")
    assert _marked(db_client, auth_headers) == weeks[1:]


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_invalid_weeks_are_refused_and_nothing_is_written(
    db_client: TestClient, auth_headers: dict[str, str], db_engine: Engine, method: str
) -> None:
    kept = _monday() - WEEK
    db_client.put(f"/deload-weeks/{kept}", headers=auth_headers)
    invalid = [
        (_monday() + WEEK).isoformat(),
        (kept + timedelta(days=1)).isoformat(),
        "9999-12-31",
        "2026-02-30",
        "x",
    ]

    for value in invalid:
        response = db_client.request(method, f"/deload-weeks/{value}", headers=auth_headers)
        assert response.status_code == 422, value
        assert [e["loc"] for e in response.json()["detail"]] == [["path", "week_start"]]

    assert _stored(db_engine) == [kept]


def test_users_are_isolated(db_client: TestClient, user_factory: Callable[..., User]) -> None:
    headers = []
    for email in ("a@example.com", "b@example.com"):
        user_factory(email=email)
        token = login(db_client, email=email).json()["access_token"]
        headers.append({"Authorization": f"Bearer {token}"})
    week = (_monday() - WEEK).isoformat()

    db_client.put(f"/deload-weeks/{week}", headers=headers[0])
    assert _marked(db_client, headers[1]) == []
    db_client.delete(f"/deload-weeks/{week}", headers=headers[1])
    assert _marked(db_client, headers[0]) == [week]
