from decimal import Decimal

import pytest

from gymvol.catalog.seed_file import CatalogFileError, CatalogMuscle, load_catalog

MUSCLES = {"chest", "triceps", "front_side_delts", "back", "biceps"}

VALID = """
[[exercise]]
slug = "barbell_bench_press"
name = "Supino reto com barra"
load_type = "external"
primary = "chest"
secondary = ["triceps", "front_side_delts"]

[[exercise]]
slug = "pull_up"
name = "Barra fixa pronada"
load_type = "bodyweight"
primary = "back"
active = false
"""


def _exercise(**fields: object) -> str:
    values: dict[str, object] = {
        "slug": "x",
        "name": "X",
        "load_type": "external",
        "primary": "chest",
        **fields,
    }
    lines = ["[[exercise]]"]
    for key, value in values.items():
        if isinstance(value, str):
            lines.append(f'{key} = "{value}"')
        elif isinstance(value, bool):
            lines.append(f"{key} = {str(value).lower()}")
        else:
            items = ", ".join(f'"{item}"' for item in value)  # type: ignore[union-attr]
            lines.append(f"{key} = [{items}]")
    return "\n".join(lines) + "\n\n"


def _problems(text: str) -> list[str]:
    with pytest.raises(CatalogFileError) as info:
        load_catalog(text, MUSCLES)
    return info.value.problems


def test_valid_file_derives_roles_and_contributions() -> None:
    bench, pull_up = load_catalog(VALID, MUSCLES)

    assert bench.slug == "barbell_bench_press"
    assert bench.is_active is True
    assert bench.muscles == (
        CatalogMuscle("chest", "primary", Decimal("1.0")),
        CatalogMuscle("triceps", "secondary", Decimal("0.5")),
        CatalogMuscle("front_side_delts", "secondary", Decimal("0.5")),
    )
    assert pull_up.load_type == "bodyweight"
    assert pull_up.is_active is False
    assert pull_up.muscles == (CatalogMuscle("back", "primary", Decimal("1.0")),)


@pytest.mark.parametrize(
    ("exercise", "expected"),
    [
        pytest.param(_exercise(primary=[]), "no primary muscle", id="no-primary-list"),
        pytest.param(_exercise(primary=""), "no primary muscle", id="no-primary-empty"),
        pytest.param(
            _exercise(primary=["chest", "back"]), "more than one primary", id="two-primaries"
        ),
        pytest.param(_exercise(primary="pecs"), "unknown muscle group 'pecs'", id="unknown"),
        pytest.param(
            _exercise(secondary=["chest"]),
            "'chest' is listed more than once",
            id="primary-repeated",
        ),
        pytest.param(
            _exercise(secondary=["triceps", "triceps"]),
            "'triceps' is listed more than once",
            id="secondary-repeated",
        ),
        pytest.param(_exercise(name=""), "name", id="empty-name"),
        pytest.param(_exercise(name="   "), "name", id="blank-name"),
        pytest.param(_exercise(name=" Supino"), "name", id="name-with-spaces"),
        pytest.param(_exercise(load_type="machine"), "load_type", id="bad-load-type"),
        pytest.param(_exercise(slug="Bench Press"), "slug", id="bad-slug"),
        pytest.param(_exercise(secundary=["triceps"]), "secundary", id="unknown-key"),
        pytest.param(_exercise(active="yes"), "active", id="active-not-bool"),
    ],
)
def test_invalid_exercise_is_reported_with_its_position_and_slug(
    exercise: str, expected: str
) -> None:
    problems = _problems(VALID + exercise)

    assert len(problems) >= 1
    assert all(problem.startswith("exercise #3") for problem in problems)
    assert any(expected in problem for problem in problems)


def test_missing_primary_key_is_reported() -> None:
    text = '[[exercise]]\nslug = "x"\nname = "X"\nload_type = "external"\n'

    assert _problems(text) == [
        "exercise #1 'x': no primary muscle (exactly one is required, ADR-0001)"
    ]


def test_duplicate_slug_and_name_are_reported() -> None:
    problems = _problems(
        VALID
        + _exercise(slug="barbell_bench_press", name="Outro")
        + _exercise(slug="other", name="SUPINO RETO COM BARRA")
    )

    assert problems == [
        "exercise #3 'barbell_bench_press': duplicate slug (also exercise #1)",
        "exercise #4 'other': duplicate name 'SUPINO RETO COM BARRA' (also exercise #1;"
        " case is ignored)",
    ]


def test_every_problem_in_the_file_is_reported() -> None:
    problems = _problems(
        _exercise(slug="a", name="A", primary=[])
        + _exercise(slug="b", name="B", primary="pecs")
        + _exercise(slug="c", name="C", load_type="machine")
    )

    assert [problem.split(":")[0] for problem in problems] == [
        "exercise #1 'a'",
        "exercise #2 'b'",
        "exercise #3 'c'",
    ]


def test_malformed_toml_is_reported() -> None:
    problems = _problems('[[exercise]]\nslug = "x\n')

    assert len(problems) == 1
    assert problems[0].startswith("invalid TOML:")
    assert "line 2" in problems[0]


def test_unknown_top_level_key_is_reported() -> None:
    assert _problems("version = 1\n\n" + VALID) == ["unknown top-level keys: version"]
