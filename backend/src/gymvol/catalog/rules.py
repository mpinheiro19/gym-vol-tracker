"""Catalog rules shared by the models, the seed and the API (ADR-0001, ADR-0002)."""

from decimal import Decimal
from typing import Annotated, Literal, get_args

from pydantic import PlainSerializer
from pydantic.json_schema import WithJsonSchema

LoadType = Literal["external", "bodyweight"]
MuscleRole = Literal["primary", "secondary"]

LOAD_TYPES: tuple[str, ...] = get_args(LoadType)
ROLES: tuple[str, ...] = get_args(MuscleRole)

# ADR-0001: the primary gets the whole set, each secondary half of it. Stored per row, so the
# weights can be tuned later without a schema migration; only the primary is fixed by a CHECK.
PRIMARY_CONTRIBUTION = Decimal("1.0")
SECONDARY_CONTRIBUTION = Decimal("0.5")

CONTRIBUTIONS: dict[str, Decimal] = {
    "primary": PRIMARY_CONTRIBUTION,
    "secondary": SECONDARY_CONTRIBUTION,
}

SLUG_PATTERN = r"^[a-z][a-z0-9_]*$"
SLUG_MAX_LENGTH = 64
NAME_MAX_LENGTH = 100

# Decimal in Python and in the database; a plain JSON number in the contract (ADR-0016).
Contribution = Annotated[
    Decimal,
    PlainSerializer(float, return_type=float, when_used="json"),
    WithJsonSchema({"type": "number", "exclusiveMinimum": 0, "maximum": 1}),
]
