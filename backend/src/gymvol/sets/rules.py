"""Rules for a logged set, shared by the API and, later, the metrics (ADR-0002, ADR-0003).

Pure functions and Pydantic types only: no database access here.
"""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Annotated

from pydantic import AfterValidator, Field, PlainSerializer, StringConstraints
from pydantic.json_schema import WithJsonSchema

from gymvol.catalog.rules import LoadType
from gymvol.profile_rules import decimal_number

# -400 is the heaviest profile weight accepted (WeightKg): the finer rule, "assistance below
# the body weight", depends on the profile and is checked by load_error. 1000 covers leg press.
SET_WEIGHT_MIN = -400
SET_WEIGHT_MAX = 1000
REPS_MAX = 1000
NOTES_MAX_LENGTH = 300

# A set logged more than this ahead of the server clock is refused (device clock too far ahead).
MAX_FUTURE_SKEW = timedelta(hours=1)
# Oldest date accepted in a push. Far from any real set, and it keeps every stored date inside
# the range that the database driver reads back (a year 1 date came back as a 500 in slice 003).
MIN_SET_DATETIME = datetime(2000, 1, 1, tzinfo=UTC)

NEGATIVE_EXTERNAL_LOAD = "negative_external_load"
ASSISTANCE_EXCEEDS_BODY_WEIGHT = "assistance_exceeds_body_weight"

SetWeightKg = Annotated[
    Decimal, *decimal_number(SET_WEIGHT_MIN, SET_WEIGHT_MAX, places=2, max_digits=6)
]
# Strict: "10" or 10.0 are refused instead of being coerced.
Reps = Annotated[int, Field(ge=1, le=REPS_MAX, strict=True)]


def _blank_to_none(value: str) -> str | None:
    return value or None


Notes = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=NOTES_MAX_LENGTH),
    AfterValidator(_blank_to_none),
]

# Output only: a computed decimal, a plain JSON number in the contract (ADR-0016).
LoadKg = Annotated[
    Decimal,
    PlainSerializer(float, return_type=float, when_used="json"),
    WithJsonSchema({"type": "number"}),
]


def effective_load_kg(load_type: LoadType, weight_kg: Decimal, body_weight_kg: Decimal) -> Decimal:
    """Load actually moved in a set.

    external: weight_kg as logged (one side for dumbbells and unilateral work, ADR-0002).
    bodyweight: current profile weight plus the overload, never below zero (ADR-0002, ADR-0003).
    """
    if load_type == "external":
        return weight_kg
    return max(body_weight_kg + weight_kg, Decimal(0))


def load_error(load_type: LoadType, weight_kg: Decimal, body_weight_kg: Decimal) -> str | None:
    """Error code for a weight that is invalid for this exercise, or None (ADR-0002)."""
    if load_type == "external" and weight_kg < 0:
        return NEGATIVE_EXTERNAL_LOAD
    if load_type == "bodyweight" and weight_kg <= -body_weight_kg:
        return ASSISTANCE_EXCEEDS_BODY_WEIGHT
    return None


def datetime_error(field: str, value: datetime, now: datetime) -> str | None:
    """Error code for a pushed date outside [MIN_SET_DATETIME, now + MAX_FUTURE_SKEW], or None.

    Codes: "<field>_out_of_range" below the minimum, "<field>_in_future" above the maximum. A
    future updated_at would win every later edit under last-write-wins (ADR-0006).
    """
    if value < MIN_SET_DATETIME:
        return f"{field}_out_of_range"
    if value > now + MAX_FUTURE_SKEW:
        return f"{field}_in_future"
    return None
