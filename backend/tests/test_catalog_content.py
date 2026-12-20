"""Checks on the repository's seed file itself (no database)."""

from decimal import Decimal

import pytest

from gymvol.catalog.cli import DEFAULT_FILE
from gymvol.catalog.seed_file import CatalogEntry, CatalogMuscle, load_catalog
from tests.test_migrations import ADR_0001_MUSCLE_GROUPS


@pytest.fixture(scope="module")
def catalog() -> list[CatalogEntry]:
    return load_catalog(DEFAULT_FILE.read_text(encoding="utf-8"), set(ADR_0001_MUSCLE_GROUPS))


def test_file_is_valid_and_has_61_exercises(catalog: list[CatalogEntry]) -> None:
    assert len(catalog) == 61


def test_bench_press_matches_adr_0001_and_us_1_2(catalog: list[CatalogEntry]) -> None:
    (bench,) = [entry for entry in catalog if entry.slug == "barbell_bench_press"]

    assert bench.name == "Supino reto com barra"
    assert bench.load_type == "external"
    assert set(bench.muscles) == {
        CatalogMuscle("chest", "primary", Decimal("1.0")),
        CatalogMuscle("triceps", "secondary", Decimal("0.5")),
        CatalogMuscle("front_side_delts", "secondary", Decimal("0.5")),
    }


def test_every_muscle_group_is_primary_of_an_active_exercise(catalog: list[CatalogEntry]) -> None:
    primaries = {entry.muscles[0].slug for entry in catalog if entry.is_active}

    assert primaries == set(ADR_0001_MUSCLE_GROUPS)
