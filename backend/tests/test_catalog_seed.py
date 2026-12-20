from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import Engine, create_engine, func, insert, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gymvol.catalog.cli import DEFAULT_FILE, main
from gymvol.models import Exercise, ExerciseMuscle, MuscleGroup
from tests.conftest import alembic_config

BENCH = """
[[exercise]]
slug = "barbell_bench_press"
name = "Supino reto com barra"
load_type = "external"
primary = "chest"
secondary = ["triceps", "front_side_delts"]
"""

ROW = """
[[exercise]]
slug = "barbell_bent_over_row"
name = "Remada curvada com barra"
load_type = "external"
primary = "back"
secondary = ["rear_delts", "biceps"]
"""


def _seed(engine: Engine, tmp_path: Path, content: str) -> int:
    path = tmp_path / "catalog.toml"
    path.write_text(content, encoding="utf-8")
    return main(["seed", "--file", str(path)], engine=engine)


def _counts(engine: Engine) -> tuple[int, int]:
    with engine.connect() as conn:
        exercises = conn.scalar(select(func.count()).select_from(Exercise))
        muscles = conn.scalar(select(func.count()).select_from(ExerciseMuscle))
    return exercises or 0, muscles or 0


def _muscles(engine: Engine, slug: str) -> set[tuple[str, str, Decimal]]:
    with engine.connect() as conn:
        rows = conn.execute(
            select(MuscleGroup.slug, ExerciseMuscle.role, ExerciseMuscle.contribution)
            .join(ExerciseMuscle.muscle_group)
            .join(ExerciseMuscle.exercise)
            .where(Exercise.slug == slug)
        )
        return {tuple(row) for row in rows}


def _exercise(engine: Engine, slug: str) -> Exercise:
    with Session(engine) as session:
        return session.scalars(select(Exercise).where(Exercise.slug == slug)).one()


def test_repository_file_seeds_an_empty_catalog(
    db_engine: Engine, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["seed"], engine=db_engine) == 0

    assert capsys.readouterr().out.strip() == (
        f"Catalog seeded from {DEFAULT_FILE}: 61 created, 0 updated, 0 unchanged."
    )
    with db_engine.connect() as conn:
        per_exercise = conn.execute(
            text(
                "SELECT e.slug,"
                " count(*) FILTER (WHERE m.role = 'primary' AND m.contribution = 1.0),"
                " count(*) FILTER (WHERE m.role = 'primary'),"
                " count(*) FILTER (WHERE m.role = 'secondary' AND m.contribution <> 0.5)"
                " FROM exercises e JOIN exercise_muscles m ON m.exercise_id = e.id"
                " GROUP BY e.slug"
            )
        ).all()
    assert len(per_exercise) == 61
    assert all(row[1:] == (1, 1, 0) for row in per_exercise)


def test_second_run_changes_nothing(db_engine: Engine, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["seed"], engine=db_engine) == 0
    with db_engine.connect() as conn:
        ids_before = {slug: id_ for slug, id_ in conn.execute(select(Exercise.slug, Exercise.id))}
    counts_before = _counts(db_engine)
    capsys.readouterr()

    assert main(["seed"], engine=db_engine) == 0

    assert capsys.readouterr().out.strip().endswith("0 created, 0 updated, 61 unchanged.")
    with db_engine.connect() as conn:
        assert {
            slug: id_ for slug, id_ in conn.execute(select(Exercise.slug, Exercise.id))
        } == ids_before
    assert _counts(db_engine) == counts_before


@pytest.mark.parametrize(
    ("broken", "expected"),
    [
        pytest.param(BENCH.replace('primary = "chest"\n', ""), "no primary", id="no-primary"),
        pytest.param(
            BENCH.replace('primary = "chest"', 'primary = ["chest", "triceps"]'),
            "more than one primary",
            id="two-primaries",
        ),
        pytest.param(
            BENCH.replace('"triceps"', '"pecs"'), "unknown muscle group 'pecs'", id="unknown"
        ),
        pytest.param(BENCH.replace('"triceps"', '"chest"'), "listed more than once", id="repeated"),
        pytest.param(BENCH + BENCH, "duplicate slug", id="duplicate-slug"),
        pytest.param(
            BENCH + ROW.replace("Remada curvada com barra", "supino reto com barra"),
            "duplicate name",
            id="duplicate-name",
        ),
        pytest.param(BENCH.replace("Supino reto com barra", ""), "name", id="empty-name"),
        pytest.param(BENCH.replace('"external"', '"machine"'), "load_type", id="bad-load-type"),
    ],
)
def test_invalid_file_writes_nothing(
    db_engine: Engine,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    broken: str,
    expected: str,
) -> None:
    assert _seed(db_engine, tmp_path, ROW) == 0
    before = _counts(db_engine)
    capsys.readouterr()

    # A valid new exercise in the same file must not be written either.
    valid_new = ROW.replace("barbell_bent_over_row", "new_row").replace("Remada curvada", "Nova")
    assert _seed(db_engine, tmp_path, ROW + valid_new + broken) == 1

    err = capsys.readouterr().err
    assert err.startswith("error: the catalog was not changed:")
    assert "exercise #3 'barbell_bench_press'" in err or "exercise #4" in err
    assert expected in err
    assert _counts(db_engine) == before


def test_changes_to_an_existing_exercise_keep_its_id(
    db_engine: Engine, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert _seed(db_engine, tmp_path, BENCH + ROW) == 0
    bench_id = _exercise(db_engine, "barbell_bench_press").id
    capsys.readouterr()

    changed = (
        BENCH.replace("Supino reto com barra", "Supino reto (barra)")
        .replace('primary = "chest"', 'primary = "triceps"')
        .replace('["triceps", "front_side_delts"]', '["chest"]')
        + "active = false\n"
    )
    assert _seed(db_engine, tmp_path, changed + ROW) == 0

    assert capsys.readouterr().out.strip().endswith("0 created, 1 updated, 1 unchanged.")
    bench = _exercise(db_engine, "barbell_bench_press")
    assert (bench.id, bench.name, bench.is_active) == (bench_id, "Supino reto (barra)", False)
    assert _muscles(db_engine, "barbell_bench_press") == {
        ("triceps", "primary", Decimal("1.00")),
        ("chest", "secondary", Decimal("0.50")),
    }


def test_exercise_removed_from_the_file_fails_and_writes_nothing(
    db_engine: Engine, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert _seed(db_engine, tmp_path, BENCH + ROW) == 0
    before = _counts(db_engine)
    capsys.readouterr()

    assert _seed(db_engine, tmp_path, BENCH.replace("Supino reto com barra", "Novo nome")) == 1

    err = capsys.readouterr().err
    assert "'barbell_bent_over_row' exists in the database but not in the file" in err
    assert "active = false" in err
    assert _counts(db_engine) == before
    assert _exercise(db_engine, "barbell_bench_press").name == "Supino reto com barra"


def test_unmigrated_database_asks_for_make_migrate(
    test_database_url: str, capsys: pytest.CaptureFixture[str]
) -> None:
    from alembic import command

    config = alembic_config(test_database_url)
    engine = create_engine(test_database_url)
    try:
        command.downgrade(config, "0002")
        assert main(["seed"], engine=engine) == 1
        assert "make migrate" in capsys.readouterr().err
    finally:
        engine.dispose()
        command.upgrade(config, "head")


def test_unreachable_database_asks_for_make_db_up(capsys: pytest.CaptureFixture[str]) -> None:
    engine = create_engine(
        "postgresql+psycopg://x:x@127.0.0.1:1/x", connect_args={"connect_timeout": 1}
    )

    assert main(["seed"], engine=engine) == 1
    assert "make db-up" in capsys.readouterr().err


def test_missing_file_is_a_data_error(
    db_engine: Engine, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["seed", "--file", str(tmp_path / "nope.toml")], engine=db_engine) == 1
    assert "cannot read the seed file" in capsys.readouterr().err


# Database constraints back the seed up (ADR-0001, ADR-0002).


def _new_exercise(session: Session, slug: str = "x", name: str = "X") -> int:
    exercise_id = session.scalar(
        insert(Exercise).values(slug=slug, name=name, load_type="external").returning(Exercise.id)
    )
    assert exercise_id is not None
    return exercise_id


def _group_id(session: Session, slug: str) -> int:
    group_id = session.scalar(select(MuscleGroup.id).where(MuscleGroup.slug == slug))
    assert group_id is not None
    return group_id


@pytest.mark.parametrize(
    "rows",
    [
        pytest.param([("chest", "primary", "1.0"), ("back", "primary", "1.0")], id="two-primaries"),
        pytest.param([("chest", "primary", "1.0"), ("chest", "secondary", "0.5")], id="repeated"),
        pytest.param([("chest", "main", "1.0")], id="bad-role"),
        pytest.param([("chest", "primary", "0.5")], id="partial-primary"),
        pytest.param([("chest", "secondary", "0")], id="zero-contribution"),
    ],
)
def test_database_rejects_invalid_muscle_rows(
    db_engine: Engine, rows: list[tuple[str, str, str]]
) -> None:
    with Session(db_engine) as session:
        exercise_id = _new_exercise(session)
        with pytest.raises(IntegrityError):
            session.execute(
                insert(ExerciseMuscle),
                [
                    {
                        "exercise_id": exercise_id,
                        "muscle_group_id": _group_id(session, slug),
                        "role": role,
                        "contribution": Decimal(contribution),
                    }
                    for slug, role, contribution in rows
                ],
            )


@pytest.mark.parametrize(
    "values",
    [
        pytest.param({"slug": "y", "name": "x"}, id="name-case-insensitive-unique"),
        pytest.param({"slug": "x", "name": "Y"}, id="slug-unique"),
        pytest.param({"slug": "Bad Slug", "name": "Y"}, id="slug-format"),
        pytest.param({"slug": "y", "name": "  "}, id="blank-name"),
        pytest.param({"slug": "y", "name": "Y", "load_type": "machine"}, id="load-type"),
    ],
)
def test_database_rejects_invalid_exercises(db_engine: Engine, values: dict[str, str]) -> None:
    with Session(db_engine) as session:
        _new_exercise(session)
        with pytest.raises(IntegrityError):
            session.execute(insert(Exercise).values({"load_type": "external", **values}))


# ADR-0002: weight_kg of a set means different things per load_type.

PULL_UP = """
[[exercise]]
slug = "pull_up"
name = "Barra fixa pronada"
load_type = "bodyweight"
primary = "back"
secondary = ["biceps"]
"""


def _log_set(engine: Engine, slug: str, deleted: bool = False) -> None:
    from datetime import UTC, datetime
    from uuid import uuid4

    from gymvol.models import User, WorkoutSet

    now = datetime.now(UTC)
    with Session(engine) as session, session.begin():
        user = session.scalars(select(User)).first()
        if user is None:
            user = User(email="dono@example.com", password_hash="x", name="Dono", weight_kg=80)
            session.add(user)
            session.flush()
        exercise = session.scalars(select(Exercise).where(Exercise.slug == slug)).one()
        session.add(
            WorkoutSet(
                client_id=uuid4(),
                user_id=user.id,
                exercise_id=exercise.id,
                weight_kg=10,
                reps=8,
                performed_at=now,
                updated_at=now,
                deleted_at=now if deleted else None,
            )
        )


@pytest.mark.parametrize("deleted", [False, True], ids=["set", "deleted-set"])
def test_load_type_change_is_refused_for_an_exercise_with_sets(
    db_engine: Engine, tmp_path: Path, capsys: pytest.CaptureFixture[str], deleted: bool
) -> None:
    assert _seed(db_engine, tmp_path, PULL_UP + ROW) == 0
    _log_set(db_engine, "pull_up", deleted=deleted)
    capsys.readouterr()

    # Another valid change in the same file must not be written either.
    changed = PULL_UP.replace('"bodyweight"', '"external"') + ROW.replace(
        "Remada curvada com barra", "Remada curvada"
    )
    assert _seed(db_engine, tmp_path, changed) == 1

    err = capsys.readouterr().err
    assert "exercise 'pull_up': load_type cannot change from 'bodyweight' to 'external'" in err
    assert "1 logged set (ADR-0002)" in err
    assert _exercise(db_engine, "pull_up").load_type == "bodyweight"
    assert _exercise(db_engine, "barbell_bent_over_row").name == "Remada curvada com barra"


def test_load_type_change_is_accepted_without_sets(
    db_engine: Engine, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert _seed(db_engine, tmp_path, PULL_UP + ROW) == 0
    _log_set(db_engine, "barbell_bent_over_row")
    capsys.readouterr()

    assert _seed(db_engine, tmp_path, PULL_UP.replace('"bodyweight"', '"external"') + ROW) == 0

    assert capsys.readouterr().out.strip().endswith("0 created, 1 updated, 1 unchanged.")
    assert _exercise(db_engine, "pull_up").load_type == "external"
