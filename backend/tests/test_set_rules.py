from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from pydantic import AwareDatetime, BaseModel, ValidationError

from gymvol.sets.rules import (
    ASSISTANCE_EXCEEDS_BODY_WEIGHT,
    MIN_SET_DATETIME,
    NEGATIVE_EXTERNAL_LOAD,
    Notes,
    Reps,
    SetWeightKg,
    datetime_error,
    effective_load_kg,
    load_error,
)


class _Model(BaseModel):
    weight_kg: SetWeightKg = Decimal(0)
    reps: Reps = 1
    notes: Notes | None = None
    performed_at: AwareDatetime | None = None


@pytest.mark.parametrize(
    ("weight", "body", "expected"),
    [
        ("10", "80", "90"),
        ("0", "80", "80"),
        ("-20", "80", "60"),
        ("10", "75", "85"),
        ("0", "75", "75"),
        ("-20", "75", "55"),
        # Possible only after the profile weight drops below an assistance logged earlier.
        ("-79", "70", "0"),
    ],
)
def test_effective_load_of_bodyweight_exercises(weight: str, body: str, expected: str) -> None:
    assert effective_load_kg("bodyweight", Decimal(weight), Decimal(body)) == Decimal(expected)


def test_effective_load_of_external_exercises_ignores_the_body_weight() -> None:
    assert effective_load_kg("external", Decimal("10"), Decimal("80")) == Decimal("10")


@pytest.mark.parametrize(
    ("load_type", "weight", "expected"),
    [
        ("external", "-0.01", NEGATIVE_EXTERNAL_LOAD),
        ("external", "0", None),
        ("external", "1000", None),
        ("bodyweight", "-79.99", None),
        ("bodyweight", "-80", ASSISTANCE_EXCEEDS_BODY_WEIGHT),
        ("bodyweight", "-85", ASSISTANCE_EXCEEDS_BODY_WEIGHT),
        ("bodyweight", "10", None),
    ],
)
def test_load_error(load_type: str, weight: str, expected: str | None) -> None:
    assert load_error(load_type, Decimal(weight), Decimal("80")) == expected  # type: ignore[arg-type]


@pytest.mark.parametrize("value", [22.5, -400, 1000, "0.01"])
def test_set_weight_accepts(value: object) -> None:
    _Model(weight_kg=value)  # type: ignore[arg-type]


@pytest.mark.parametrize("value", ["60.125", -400.01, 1000.01])
def test_set_weight_refuses(value: object) -> None:
    with pytest.raises(ValidationError):
        _Model(weight_kg=value)  # type: ignore[arg-type]


@pytest.mark.parametrize("value", [0, 10.5, "10", 10.0, 1001, -1])
def test_reps_refuses(value: object) -> None:
    with pytest.raises(ValidationError):
        _Model(reps=value)  # type: ignore[arg-type]


def test_reps_accepts_the_bounds() -> None:
    assert _Model(reps=1).reps == 1
    assert _Model(reps=1000).reps == 1000


def test_notes_are_trimmed_and_blank_becomes_none() -> None:
    assert _Model(notes="  pegada aberta  ").notes == "pegada aberta"
    assert _Model(notes="   ").notes is None
    assert _Model(notes="").notes is None
    assert _Model(notes="x" * 300).notes == "x" * 300
    with pytest.raises(ValidationError):
        _Model(notes="x" * 301)


def test_datetime_without_time_zone_is_refused() -> None:
    with pytest.raises(ValidationError):
        _Model(performed_at=datetime(2026, 12, 20, 10, 0))
    assert _Model(performed_at="2026-12-20T10:00:00-03:00").performed_at is not None  # type: ignore[arg-type]


_NOW = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (MIN_SET_DATETIME, None),
        (MIN_SET_DATETIME - timedelta(microseconds=1), "updated_at_out_of_range"),
        (datetime(1, 1, 1, tzinfo=UTC), "updated_at_out_of_range"),
        (_NOW, None),
        (_NOW + timedelta(hours=1), None),
        (_NOW + timedelta(hours=1, seconds=1), "updated_at_in_future"),
        (datetime(9999, 12, 31, tzinfo=UTC), "updated_at_in_future"),
    ],
)
def test_datetime_error_bounds(value: datetime, expected: str | None) -> None:
    assert datetime_error("updated_at", value, _NOW) == expected
