from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from gymvol.models import User
from gymvol.profile_rules import latest_today
from tests.conftest import login


def _get(client: TestClient, headers: dict[str, str]):
    return client.get("/profile", headers=headers)


def _patch(client: TestClient, headers: dict[str, str], body: dict):
    return client.patch("/profile", json=body, headers=headers)


def _stored(engine: Engine, email: str = "dono@example.com") -> User:
    with Session(engine) as session:
        return session.scalars(select(User).where(User.email == email)).one()


def test_get_profile(db_client: TestClient, auth_headers: dict[str, str], db_engine) -> None:
    response = _get(db_client, auth_headers)

    assert response.status_code == 200
    assert response.json() == {
        "id": _stored(db_engine).id,
        "email": "dono@example.com",
        "name": "Dono",
        "weight_kg": 72.5,
        "height_cm": None,
        "birth_date": None,
        "timezone": "America/Sao_Paulo",
        "trend_threshold_percent": 5,
    }


def test_full_update(db_client: TestClient, auth_headers: dict[str, str], db_engine) -> None:
    body = {
        "name": "  Novo Nome ",
        "weight_kg": 80.25,
        "height_cm": 181.5,
        "birth_date": "1990-05-01",
        "timezone": "Europe/Lisbon",
        "trend_threshold_percent": 20,
    }

    response = _patch(db_client, auth_headers, body)

    assert response.status_code == 200
    expected = {
        **body,
        "id": _stored(db_engine).id,
        "name": "Novo Nome",
        "email": "dono@example.com",
    }
    assert response.json() == expected
    assert _get(db_client, auth_headers).json() == expected
    assert str(_stored(db_engine).weight_kg) == "80.25"


def test_partial_update_keeps_other_fields(
    db_client: TestClient, auth_headers: dict[str, str]
) -> None:
    _patch(db_client, auth_headers, {"height_cm": 175, "birth_date": "1990-05-01"})

    response = _patch(db_client, auth_headers, {"weight_kg": 70})

    assert response.json()["weight_kg"] == 70
    assert response.json()["height_cm"] == 175
    assert response.json()["birth_date"] == "1990-05-01"


@pytest.mark.parametrize("percent", [5, 20])
def test_trend_threshold_limits_are_accepted(
    db_client: TestClient, auth_headers: dict[str, str], percent: int
) -> None:
    response = _patch(db_client, auth_headers, {"trend_threshold_percent": percent})

    assert response.status_code == 200
    assert _get(db_client, auth_headers).json()["trend_threshold_percent"] == percent


def test_null_clears_optional_fields(db_client: TestClient, auth_headers: dict[str, str]) -> None:
    _patch(db_client, auth_headers, {"height_cm": 175, "birth_date": "1990-05-01"})

    response = _patch(db_client, auth_headers, {"height_cm": None, "birth_date": None})

    assert response.status_code == 200
    assert response.json()["height_cm"] is None
    assert response.json()["birth_date"] is None


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"name": None}, "name"),
        ({"weight_kg": None}, "weight_kg"),
        ({"timezone": None}, "timezone"),
        ({"trend_threshold_percent": None}, "trend_threshold_percent"),
        ({"trend_threshold_percent": 4}, "trend_threshold_percent"),
        ({"trend_threshold_percent": 21}, "trend_threshold_percent"),
        ({"trend_threshold_percent": 7.5}, "trend_threshold_percent"),
        ({"trend_threshold_percent": "10"}, "trend_threshold_percent"),
        ({"weight_kg": 19.99}, "weight_kg"),
        ({"weight_kg": 400.01}, "weight_kg"),
        ({"weight_kg": 72.355}, "weight_kg"),
        ({"weight_kg": "abc"}, "weight_kg"),
        ({"height_cm": 49.9}, "height_cm"),
        ({"name": ""}, "name"),
        ({"name": "   "}, "name"),
        ({"birth_date": (latest_today() + timedelta(days=1)).isoformat()}, "birth_date"),
        ({"birth_date": "1899-12-31"}, "birth_date"),
        ({"timezone": "Mars/Olympus"}, "timezone"),
        ({"email": "other@example.com"}, "email"),
        ({"unknown": 1}, "unknown"),
    ],
)
def test_invalid_update_is_rejected_and_nothing_is_written(
    db_client: TestClient,
    auth_headers: dict[str, str],
    db_engine: Engine,
    body: dict,
    field: str,
) -> None:
    before = _get(db_client, auth_headers).json()

    # A valid field alongside the invalid one must not be written either.
    response = _patch(db_client, auth_headers, {"height_cm": 170, **body})

    assert response.status_code == 422
    assert [err["loc"] for err in response.json()["detail"]] == [["body", field]]
    assert _get(db_client, auth_headers).json() == before


def test_users_are_isolated(db_client: TestClient, user_factory) -> None:
    user_factory(email="a@example.com", name="A")
    user_factory(email="b@example.com", name="B")
    a = {
        "Authorization": f"Bearer {login(db_client, email='a@example.com').json()['access_token']}"
    }
    b = {
        "Authorization": f"Bearer {login(db_client, email='b@example.com').json()['access_token']}"
    }

    assert _get(db_client, a).json()["email"] == "a@example.com"
    assert _patch(db_client, a, {"name": "A2"}).json()["name"] == "A2"

    profile_b = _get(db_client, b).json()
    assert (profile_b["email"], profile_b["name"]) == ("b@example.com", "B")


def test_contract_exposes_decimals_as_numbers() -> None:
    from gymvol.main import app

    schemas = app.openapi()["components"]["schemas"]
    for schema_name in ["Profile", "ProfileUpdate"]:
        properties = schemas[schema_name]["properties"]
        weight = properties["weight_kg"]
        height = properties["height_cm"]
        assert {"type": "number"}.items() <= _non_null(weight).items(), schema_name
        assert {"type": "number"}.items() <= _non_null(height).items(), schema_name


def _non_null(schema: dict) -> dict:
    if "anyOf" in schema:
        [option] = [item for item in schema["anyOf"] if item.get("type") != "null"]
        return option
    return schema
