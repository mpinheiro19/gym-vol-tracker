from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from pydantic import BaseModel, ValidationError

from gymvol.profile_rules import (
    BirthDate,
    Email,
    HeightCm,
    Name,
    Password,
    TimezoneName,
    WeightKg,
    latest_today,
)


class Sample(BaseModel):
    name: Name | None = None
    weight_kg: WeightKg | None = None
    height_cm: HeightCm | None = None
    birth_date: BirthDate | None = None
    timezone: TimezoneName | None = None
    email: Email | None = None
    password: Password | None = None


def _valid(**kwargs: object) -> Sample:
    return Sample.model_validate(kwargs)


def _invalid(**kwargs: object) -> None:
    with pytest.raises(ValidationError) as exc_info:
        Sample.model_validate(kwargs)
    assert [err["loc"] for err in exc_info.value.errors()] == [(next(iter(kwargs)),)]


@pytest.mark.parametrize("value", [20, "20.00", 400, 72.35, "72.5"])
def test_weight_accepts_range_inclusive(value: object) -> None:
    assert _valid(weight_kg=value).weight_kg == Decimal(str(value))


@pytest.mark.parametrize("value", [19.99, 400.01, "72.355", 0, -5])
def test_weight_rejects_out_of_range_or_too_precise(value: object) -> None:
    _invalid(weight_kg=value)


def test_weight_round_trips_exactly_as_a_json_number() -> None:
    sample = Sample.model_validate_json('{"weight_kg": 72.35}')

    assert sample.weight_kg == Decimal("72.35")
    assert sample.model_dump_json(include={"weight_kg"}) == '{"weight_kg":72.35}'


@pytest.mark.parametrize("value", [50, 272, 175.5])
def test_height_accepts_range_with_one_decimal(value: object) -> None:
    assert _valid(height_cm=value).height_cm == Decimal(str(value))


@pytest.mark.parametrize("value", [49.9, 272.1, 175.55])
def test_height_rejects_out_of_range_or_too_precise(value: object) -> None:
    _invalid(height_cm=value)


def test_name_is_stripped_and_bounded() -> None:
    assert _valid(name="  Ana  ").name == "Ana"
    assert _valid(name="x" * 100).name == "x" * 100
    _invalid(name="   ")
    _invalid(name="")
    _invalid(name="x" * 101)


def test_birth_date_bounds() -> None:
    assert _valid(birth_date="1900-01-01").birth_date == date(1900, 1, 1)
    assert _valid(birth_date=latest_today().isoformat()).birth_date == latest_today()
    _invalid(birth_date="1899-12-31")
    _invalid(birth_date=(latest_today() + timedelta(days=1)).isoformat())


def test_latest_today_never_lags_behind_any_timezone() -> None:
    # 10:30 UTC on Dec 20 is already Dec 21 in UTC+14.
    assert latest_today(datetime(2026, 12, 20, 10, 30, tzinfo=UTC)) == date(2026, 12, 21)


@pytest.mark.parametrize("value", ["America/Sao_Paulo", "UTC", "Europe/Lisbon"])
def test_timezone_accepts_iana_names(value: str) -> None:
    assert _valid(timezone=value).timezone == value


@pytest.mark.parametrize("value", ["Mars/Olympus", "localtime", "", "america/sao_paulo"])
def test_timezone_rejects_other_names(value: str) -> None:
    _invalid(timezone=value)


def test_email_is_normalized_and_validated() -> None:
    assert _valid(email="  Dono@Example.COM ").email == "dono@example.com"
    _invalid(email="not-an-email")


def test_password_length() -> None:
    assert _valid(password="x" * 12).password == "x" * 12
    _invalid(password="x" * 11)
    _invalid(password="x" * 1025)
