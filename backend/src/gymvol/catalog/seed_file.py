"""Parse and validate the catalog seed file (TOML), without touching the database."""

import tomllib
from dataclasses import dataclass
from decimal import Decimal
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from gymvol.catalog.rules import (
    CONTRIBUTIONS,
    NAME_MAX_LENGTH,
    SLUG_MAX_LENGTH,
    SLUG_PATTERN,
    LoadType,
)

Slug = Annotated[str, StringConstraints(pattern=SLUG_PATTERN, max_length=SLUG_MAX_LENGTH)]
ExerciseName = Annotated[
    str,
    StringConstraints(pattern=r"^\S(.*\S)?$", min_length=1, max_length=NAME_MAX_LENGTH),
]


class CatalogError(Exception):
    """The catalog cannot be applied; `problems` has one line per problem found."""

    def __init__(self, problems: list[str]) -> None:
        super().__init__("\n".join(problems))
        self.problems = problems


class CatalogFileError(CatalogError):
    pass


@dataclass(frozen=True)
class CatalogMuscle:
    slug: str
    role: str
    contribution: Decimal


@dataclass(frozen=True)
class CatalogEntry:
    slug: str
    name: str
    load_type: str
    is_active: bool
    # Primary first, then the secondaries in file order.
    muscles: tuple[CatalogMuscle, ...]


class _RawExercise(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    slug: Slug
    name: ExerciseName
    load_type: LoadType
    # A list is accepted only so that "more than one primary" can be reported clearly.
    primary: str | list[str] | None = None
    secondary: list[str] = Field(default_factory=list)
    active: bool = True


def _label(position: int, raw: Any) -> str:
    slug = raw.get("slug") if isinstance(raw, dict) else None
    return f"exercise #{position} '{slug}'" if isinstance(slug, str) else f"exercise #{position}"


def _describe(exc: ValidationError) -> list[str]:
    problems = []
    for err in exc.errors():
        field = ".".join(str(part) for part in err["loc"]) or "value"
        problems.append(f"{field}: {err['msg']}")
    return problems


def _check_muscles(raw: _RawExercise, known_muscles: set[str]) -> list[str]:
    primaries = raw.primary if isinstance(raw.primary, list) else [raw.primary]
    primaries = [slug for slug in primaries if slug]
    problems = []
    if not primaries:
        problems.append("no primary muscle (exactly one is required, ADR-0001)")
    elif len(primaries) > 1:
        problems.append(
            f"more than one primary muscle ({', '.join(primaries)}); exactly one is required"
        )
    seen: set[str] = set()
    for slug in [*primaries, *raw.secondary]:
        if slug not in known_muscles:
            problems.append(f"unknown muscle group '{slug}'")
        if slug in seen:
            problems.append(f"muscle group '{slug}' is listed more than once")
        seen.add(slug)
    return problems


def load_catalog(text: str, known_muscles: set[str]) -> list[CatalogEntry]:
    """Validate the whole file and return its entries, or raise with every problem found."""
    try:
        document = tomllib.loads(text)
    except tomllib.TOMLDecodeError as exc:
        raise CatalogFileError([f"invalid TOML: {exc}"]) from exc

    problems: list[str] = []
    unknown_keys = sorted(set(document) - {"exercise"})
    if unknown_keys:
        problems.append(f"unknown top-level keys: {', '.join(unknown_keys)}")
    items = document.get("exercise", [])
    if not isinstance(items, list):
        raise CatalogFileError([*problems, "'exercise' must be an array of tables ([[exercise]])"])

    entries: list[CatalogEntry] = []
    slugs: dict[str, int] = {}
    names: dict[str, int] = {}
    for position, item in enumerate(items, start=1):
        label = _label(position, item)
        try:
            raw = _RawExercise.model_validate(item)
        except ValidationError as exc:
            problems.extend(f"{label}: {problem}" for problem in _describe(exc))
            continue

        item_problems = _check_muscles(raw, known_muscles)
        if raw.slug in slugs:
            item_problems.append(f"duplicate slug (also exercise #{slugs[raw.slug]})")
        name_key = raw.name.lower()
        if name_key in names:
            item_problems.append(
                f"duplicate name '{raw.name}' (also exercise #{names[name_key]}; case is ignored)"
            )
        slugs.setdefault(raw.slug, position)
        names.setdefault(name_key, position)
        if item_problems:
            problems.extend(f"{label}: {problem}" for problem in item_problems)
            continue

        primary = raw.primary[0] if isinstance(raw.primary, list) else raw.primary
        assert primary is not None
        muscles = (
            CatalogMuscle(primary, "primary", CONTRIBUTIONS["primary"]),
            *(
                CatalogMuscle(slug, "secondary", CONTRIBUTIONS["secondary"])
                for slug in raw.secondary
            ),
        )
        entries.append(CatalogEntry(raw.slug, raw.name, raw.load_type, raw.active, muscles))

    if problems:
        raise CatalogFileError(problems)
    return entries
