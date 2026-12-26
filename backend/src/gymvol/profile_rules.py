"""Validation rules for the user profile, shared by the API and the CLI."""

from datetime import UTC, date, datetime, timedelta, timezone
from decimal import Decimal
from functools import lru_cache
from typing import Annotated
from zoneinfo import available_timezones

from pydantic import AfterValidator, EmailStr, Field, PlainSerializer, StringConstraints
from pydantic.json_schema import WithJsonSchema

MIN_BIRTH_DATE = date(1900, 1, 1)
# Easternmost UTC offset: "today" there is never before "today" anywhere else.
_LATEST_TIMEZONE = timezone(timedelta(hours=14))

PASSWORD_MIN_LENGTH = 12
# Upper bound keeps the cost of hashing a request body predictable.
PASSWORD_MAX_LENGTH = 1024


def latest_today(now: datetime | None = None) -> date:
    return (now or datetime.now(UTC)).astimezone(_LATEST_TIMEZONE).date()


def decimal_number(minimum: int, maximum: int, places: int, max_digits: int):
    # Decimal in Python and in the database; a plain JSON number in the contract (ADR-0016).
    return (
        Field(ge=minimum, le=maximum, decimal_places=places, max_digits=max_digits),
        PlainSerializer(float, return_type=float, when_used="json"),
        WithJsonSchema({"type": "number", "minimum": minimum, "maximum": maximum}),
    )


# Output only: a computed decimal, a plain JSON number in the contract (ADR-0016).
JsonDecimal = Annotated[
    Decimal,
    PlainSerializer(float, return_type=float, when_used="json"),
    WithJsonSchema({"type": "number"}),
]

WeightKg = Annotated[Decimal, *decimal_number(20, 400, places=2, max_digits=5)]
HeightCm = Annotated[Decimal, *decimal_number(50, 272, places=1, max_digits=4)]

# Whole numbers only: 7.5 and "7" are refused (ADR-0019).
TrendThresholdPercent = Annotated[int, Field(ge=5, le=20, strict=True)]

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


def _check_birth_date(value: date) -> date:
    if value < MIN_BIRTH_DATE:
        raise ValueError(f"birth date must be on or after {MIN_BIRTH_DATE.isoformat()}")
    if value > latest_today():
        raise ValueError("birth date cannot be in the future")
    return value


BirthDate = Annotated[date, AfterValidator(_check_birth_date)]


@lru_cache
def _iana_timezones() -> frozenset[str]:
    return frozenset(available_timezones() - {"localtime", "Factory"})


def _check_timezone(value: str) -> str:
    if value not in _iana_timezones():
        raise ValueError("timezone must be an IANA time zone name (e.g. America/Sao_Paulo)")
    return value


TimezoneName = Annotated[str, AfterValidator(_check_timezone)]


def _normalize_email(value: str) -> str:
    return value.strip().lower()


Email = Annotated[EmailStr, AfterValidator(_normalize_email)]

Password = Annotated[
    str, StringConstraints(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
]
