"""Helpers shared by the tests of logged sets."""

from collections.abc import Callable
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from gymvol.models import Exercise, User, WorkoutSet
from tests.conftest import login

# Profile weight of the examples of US-2.5.
BODY_WEIGHT = Decimal("80.00")


def owner_headers(
    client: TestClient, user_factory: Callable[..., User], email: str = "dono@example.com"
) -> dict[str, str]:
    user_factory(email=email, weight_kg=BODY_WEIGHT)
    response = login(client, email=email)
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def exercise_id(engine: Engine, slug: str) -> int:
    with Session(engine) as session:
        return session.scalars(select(Exercise.id).where(Exercise.slug == slug)).one()


def set_item(exercise: int, **fields: Any) -> dict[str, Any]:
    now = datetime.now(UTC).isoformat()
    return {
        "client_id": str(uuid4()),
        "exercise_id": exercise,
        "weight_kg": 60,
        "reps": 10,
        "performed_at": now,
        "updated_at": now,
        **fields,
    }


def sync(client: TestClient, headers: dict[str, str], *items: dict[str, Any]):
    return client.post("/sets/sync", json={"sets": list(items)}, headers=headers)


def stored_sets(engine: Engine) -> list[WorkoutSet]:
    with Session(engine) as session:
        return list(session.scalars(select(WorkoutSet).order_by(WorkoutSet.id)))
