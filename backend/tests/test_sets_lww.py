"""Last-write-wins and tombstones in the push (ADR-0006, slice 004)."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from gymvol.catalog.seed import SeedResult
from gymvol.models import DEFAULT_TIMEZONE, User
from gymvol.sets.service import today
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


@pytest.fixture
def pull_up(seeded_catalog: SeedResult, db_engine: Engine) -> int:
    return exercise_id(db_engine, "pull_up")


def _status(response: Any) -> str:
    assert response.status_code == 200, response.json()
    [result] = response.json()["results"]
    return result["status"]


def _day(client: TestClient, headers: dict[str, str]) -> list[str]:
    # The day of T in the profile time zone, not in UTC: they differ from 00:00 to 03:00 UTC.
    day = today(DEFAULT_TIMEZONE, T).isoformat()
    response = client.get("/sets/day", params={"date": day}, headers=headers)
    assert response.status_code == 200
    return [s["client_id"] for s in response.json()["sets"]]


@pytest.fixture
def first(db_client: TestClient, headers: dict[str, str], bench: int) -> dict[str, Any]:
    item = set_item(bench, weight_kg=60, performed_at=_at(0), updated_at=_at(0))
    assert _status(sync(db_client, headers, item)) == "applied"
    return item


def test_newer_version_is_applied(
    db_client: TestClient, headers: dict[str, str], first: dict[str, Any], db_engine: Engine
) -> None:
    [before] = stored_sets(db_engine)

    newer = {**first, "weight_kg": 65, "reps": 8, "notes": "boa", "updated_at": _at(1)}

    assert _status(sync(db_client, headers, newer)) == "applied"
    [after] = stored_sets(db_engine)
    assert (after.weight_kg, after.reps, after.notes) == (Decimal("65.00"), 8, "boa")
    assert after.updated_at == T + timedelta(minutes=1)
    assert after.server_updated_at > before.server_updated_at
    assert after.id == before.id


@pytest.mark.parametrize("minutes", [0, -1])
def test_same_or_older_version_is_ignored(
    db_client: TestClient,
    headers: dict[str, str],
    first: dict[str, Any],
    db_engine: Engine,
    minutes: int,
) -> None:
    [before] = stored_sets(db_engine)

    older = {**first, "weight_kg": 90, "updated_at": _at(minutes)}

    assert _status(sync(db_client, headers, older)) == "ignored"
    [after] = stored_sets(db_engine)
    assert after.weight_kg == Decimal("60.00")
    assert after.server_updated_at == before.server_updated_at


def test_update_is_validated_like_a_creation(
    db_client: TestClient, headers: dict[str, str], first: dict[str, Any], db_engine: Engine
) -> None:
    negative = {**first, "weight_kg": -10, "updated_at": _at(1)}
    unknown = {**first, "exercise_id": 999_999, "updated_at": _at(1)}

    for item, code in ((negative, "negative_external_load"), (unknown, "unknown_exercise")):
        response = sync(db_client, headers, item)
        assert response.status_code == 422
        assert response.json()["detail"][0]["type"] == code
    [stored] = stored_sets(db_engine)
    assert stored.weight_kg == Decimal("60.00")


def test_update_checks_the_load_against_the_new_exercise(
    db_client: TestClient, headers: dict[str, str], first: dict[str, Any], pull_up: int
) -> None:
    # -80 is a valid weight for nothing: assistance equal to the 80 kg profile weight.
    response = sync(
        db_client,
        headers,
        {**first, "exercise_id": pull_up, "weight_kg": -80, "updated_at": _at(1)},
    )

    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == "assistance_exceeds_body_weight"


def test_edit_after_delete(
    db_client: TestClient, headers: dict[str, str], first: dict[str, Any], db_engine: Engine
) -> None:
    deleted = {**first, "updated_at": _at(1), "deleted_at": _at(1)}
    assert _status(sync(db_client, headers, deleted)) == "applied"
    assert _day(db_client, headers) == []

    # An old edit made on another device before the delete loses (ADR-0006).
    stale_edit = {**first, "weight_kg": 70}
    assert _status(sync(db_client, headers, stale_edit)) == "ignored"
    assert _day(db_client, headers) == []
    [stored] = stored_sets(db_engine)
    assert stored.deleted_at == T + timedelta(minutes=1)

    # A newer version without deleted_at restores the set.
    restored = {**first, "weight_kg": 70, "updated_at": _at(2)}
    assert _status(sync(db_client, headers, restored)) == "applied"
    assert _day(db_client, headers) == [first["client_id"]]
    [stored] = stored_sets(db_engine)
    assert (stored.deleted_at, stored.weight_kg) == (None, Decimal("70.00"))


def test_deleted_set_can_be_created_as_a_tombstone(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    # Logged and deleted on the device before it was ever sent.
    item = set_item(bench, performed_at=_at(0), updated_at=_at(1), deleted_at=_at(1))

    assert _status(sync(db_client, headers, item)) == "applied"
    [stored] = stored_sets(db_engine)
    assert stored.deleted_at is not None
    assert _day(db_client, headers) == []


@pytest.mark.parametrize(
    ("value", "code"),
    [("1999-12-31T23:59:00+00:00", "deleted_at_out_of_range"), ("future", "deleted_at_in_future")],
)
def test_deleted_at_range(
    db_client: TestClient, headers: dict[str, str], first: dict[str, Any], value: str, code: str
) -> None:
    value = (datetime.now(UTC) + timedelta(hours=2)).isoformat() if value == "future" else value

    response = sync(db_client, headers, {**first, "updated_at": _at(1), "deleted_at": value})

    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert (error["type"], error["loc"]) == (code, ["body", "sets", 0, "deleted_at"])


def test_retry_after_lost_response_does_not_duplicate(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    # The server applied the batch but the device never saw the answer: it sends it again.
    batch = [set_item(bench, performed_at=_at(i), updated_at=_at(i)) for i in range(3)]

    first_try = sync(db_client, headers, *batch)
    retries = [sync(db_client, headers, *batch) for _ in range(2)]

    assert {r["status"] for r in first_try.json()["results"]} == {"applied"}
    for retry in retries:
        assert {r["status"] for r in retry.json()["results"]} == {"ignored"}
    assert len(stored_sets(db_engine)) == 3


def test_batch_without_the_refused_item_is_applied(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    good = [set_item(bench, performed_at=_at(i), updated_at=_at(i)) for i in range(2)]
    bad = set_item(bench, weight_kg=-5)

    refused = sync(db_client, headers, good[0], bad, good[1])
    accepted = sync(db_client, headers, *good)

    assert refused.status_code == 422
    assert {tuple(e["loc"][:3]) for e in refused.json()["detail"]} == {("body", "sets", 1)}
    assert [r["status"] for r in accepted.json()["results"]] == ["applied", "applied"]
    assert len(stored_sets(db_engine)) == 2


def test_update_with_another_users_client_id_is_a_conflict(
    db_client: TestClient,
    user_factory: Callable[..., User],
    headers: dict[str, str],
    bench: int,
    db_engine: Engine,
) -> None:
    other = owner_headers(db_client, user_factory, email="outro@example.com")
    theirs = set_item(bench, weight_kg=40, updated_at=_at(0))
    assert _status(sync(db_client, other, theirs)) == "applied"
    mine = set_item(bench, updated_at=_at(0))

    response = sync(db_client, headers, mine, {**theirs, "weight_kg": 90, "updated_at": _at(5)})

    assert response.status_code == 409
    [stored] = stored_sets(db_engine)
    assert (stored.weight_kg, stored.updated_at) == (Decimal("40.00"), T)


def test_server_updated_at_grows_across_pushes(
    db_client: TestClient, headers: dict[str, str], bench: int, db_engine: Engine
) -> None:
    for i in range(3):
        sync(db_client, headers, set_item(bench, performed_at=_at(i), updated_at=_at(i)))

    stamps = [s.server_updated_at for s in stored_sets(db_engine)]
    assert stamps == sorted(stamps)
    assert len(set(stamps)) == 3


# Slice 005, D5: a tombstone skips the load rule, nothing else.


@pytest.fixture
def assisted(db_client: TestClient, headers: dict[str, str], pull_up: int) -> dict[str, Any]:
    item = set_item(pull_up, weight_kg=-20, performed_at=_at(0), updated_at=_at(0))
    assert _status(sync(db_client, headers, item)) == "applied"
    return item


def _changes(client: TestClient, headers: dict[str, str]) -> list[dict[str, Any]]:
    response = client.get("/sets/changes", headers=headers)
    assert response.status_code == 200
    return response.json()["sets"]


def test_tombstone_with_an_invalid_load_is_applied(
    db_client: TestClient, headers: dict[str, str], assisted: dict[str, Any]
) -> None:
    # Assistance above the 80 kg profile weight: refused for a live set, fine for a deleted one.
    tombstone = {**assisted, "weight_kg": -85, "updated_at": _at(1), "deleted_at": _at(1)}

    assert _status(sync(db_client, headers, tombstone)) == "applied"

    assert _day(db_client, headers) == []
    [changed] = _changes(db_client, headers)
    assert changed["client_id"] == assisted["client_id"]
    assert changed["deleted_at"] is not None
    assert changed["effective_load_kg"] == 0


def test_the_same_version_without_deleted_at_is_refused(
    db_client: TestClient, headers: dict[str, str], assisted: dict[str, Any], db_engine: Engine
) -> None:
    response = sync(db_client, headers, {**assisted, "weight_kg": -85, "updated_at": _at(1)})

    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert (error["type"], error["loc"]) == (
        "assistance_exceeds_body_weight",
        ["body", "sets", 0, "weight_kg"],
    )
    [stored] = stored_sets(db_engine)
    assert stored.weight_kg == Decimal("-20.00")


def test_tombstone_with_a_negative_external_load_is_applied(
    db_client: TestClient, headers: dict[str, str], first: dict[str, Any]
) -> None:
    tombstone = {**first, "weight_kg": -5, "updated_at": _at(1), "deleted_at": _at(1)}

    assert _status(sync(db_client, headers, tombstone)) == "applied"
    assert _day(db_client, headers) == []


@pytest.mark.parametrize(
    ("fields", "code", "field"),
    [
        ({"exercise_id": 999_999}, "unknown_exercise", "exercise_id"),
        ({"deleted_at": "1999-12-31T23:59:00+00:00"}, "deleted_at_out_of_range", "deleted_at"),
        ({"updated_at": "future"}, "updated_at_in_future", "updated_at"),
    ],
)
def test_tombstone_keeps_the_other_rules(
    db_client: TestClient,
    headers: dict[str, str],
    assisted: dict[str, Any],
    db_engine: Engine,
    fields: dict[str, Any],
    code: str,
    field: str,
) -> None:
    if fields.get("updated_at") == "future":
        fields = {"updated_at": (datetime.now(UTC) + timedelta(hours=2)).isoformat()}
    tombstone = {
        **assisted,
        "weight_kg": -85,
        "updated_at": _at(1),
        "deleted_at": _at(1),
        **fields,
    }

    response = sync(db_client, headers, tombstone)

    assert response.status_code == 422
    errors = {(e["type"], e["loc"][-1]) for e in response.json()["detail"]}
    assert (code, field) in errors
    [stored] = stored_sets(db_engine)
    assert (stored.weight_kg, stored.deleted_at) == (Decimal("-20.00"), None)


def test_restore_after_an_invalid_tombstone_checks_the_load(
    db_client: TestClient, headers: dict[str, str], assisted: dict[str, Any]
) -> None:
    tombstone = {**assisted, "weight_kg": -85, "updated_at": _at(1), "deleted_at": _at(1)}
    assert _status(sync(db_client, headers, tombstone)) == "applied"

    invalid = {**assisted, "weight_kg": -85, "updated_at": _at(2)}
    response = sync(db_client, headers, invalid)
    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == "assistance_exceeds_body_weight"

    valid = {**assisted, "weight_kg": -20, "updated_at": _at(2)}
    assert _status(sync(db_client, headers, valid)) == "applied"
    assert _day(db_client, headers) == [assisted["client_id"]]


def test_mixed_batch_with_an_invalid_tombstone(
    db_client: TestClient,
    headers: dict[str, str],
    assisted: dict[str, Any],
    bench: int,
    db_engine: Engine,
) -> None:
    tombstone = {**assisted, "weight_kg": -85, "updated_at": _at(1), "deleted_at": _at(1)}
    new = set_item(bench, performed_at=_at(2), updated_at=_at(2))

    response = sync(db_client, headers, tombstone, new)

    assert response.status_code == 200
    assert [r["status"] for r in response.json()["results"]] == ["applied", "applied"]
    assert len(stored_sets(db_engine)) == 2
