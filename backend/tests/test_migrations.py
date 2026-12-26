from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, delete, insert, inspect, text
from sqlalchemy.exc import DataError, IntegrityError

from gymvol.models import Exercise, User, WorkoutSet

DOMAIN_TABLES = {
    "users",
    "refresh_tokens",
    "muscle_groups",
    "exercises",
    "exercise_muscles",
    "workout_sets",
    "deload_weeks",
}

# Independent oracle: the table of ADR-0001, not the list in the migration.
ADR_0001_MUSCLE_GROUPS = {
    "chest": "Peito",
    "back": "Costas / dorsais",
    "front_side_delts": "Deltoide anterior + lateral",
    "rear_delts": "Deltoide posterior",
    "biceps": "Bíceps",
    "triceps": "Tríceps",
    "forearms": "Antebraço",
    "quads": "Quadríceps",
    "hamstrings": "Posteriores de coxa",
    "glutes": "Glúteos",
    "adductors": "Adutores",
    "calves": "Panturrilhas",
    "abs": "Abdômen",
}


def _tables(engine: Engine) -> set[str]:
    return set(inspect(engine).get_table_names())


def _muscle_groups(engine: Engine) -> dict[str, str]:
    with engine.connect() as conn:
        return {
            slug: name for slug, name in conn.execute(text("SELECT slug, name FROM muscle_groups"))
        }


def test_upgrade_and_downgrade(alembic_cfg: Config, test_engine: Engine) -> None:
    config = alembic_cfg
    try:
        command.upgrade(config, "head")
        assert _tables(test_engine) >= DOMAIN_TABLES

        command.downgrade(config, "base")
        assert not DOMAIN_TABLES & _tables(test_engine)
    finally:
        # Leave the database at head for the tests that run afterwards.
        command.upgrade(config, "head")


def test_migration_inserts_the_13_muscle_groups_of_adr_0001(db_engine: Engine) -> None:
    assert _muscle_groups(db_engine) == ADR_0001_MUSCLE_GROUPS


def test_muscle_groups_survive_the_per_test_truncate(db_engine: Engine) -> None:
    # Guard: db_engine already truncated before this test; the groups must still be there.
    assert len(_muscle_groups(db_engine)) == 13


def test_downgrade_to_0003_removes_the_newer_tables(
    alembic_cfg: Config, test_engine: Engine
) -> None:
    try:
        command.upgrade(alembic_cfg, "head")
        command.downgrade(alembic_cfg, "0003")
        tables = _tables(test_engine)
        assert "workout_sets" not in tables
        assert tables >= DOMAIN_TABLES - {"workout_sets", "deload_weeks"}
    finally:
        command.upgrade(alembic_cfg, "head")


def test_a_user_from_0004_gets_the_default_trend_threshold(
    alembic_cfg: Config, db_engine: Engine
) -> None:
    try:
        command.downgrade(alembic_cfg, "0004")
        assert "deload_weeks" not in _tables(db_engine)
        with db_engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO users (email, password_hash, name, weight_kg)"
                    " VALUES ('old@example.com', 'x', 'Old', 80)"
                )
            )
        command.upgrade(alembic_cfg, "head")
        with db_engine.connect() as conn:
            assert conn.execute(text("SELECT trend_threshold_percent FROM users")).all() == [(5,)]
    finally:
        command.upgrade(alembic_cfg, "head")


def test_a_deload_week_starts_on_a_monday(db_engine: Engine, set_row: dict[str, object]) -> None:
    def mark(day: str) -> None:
        with db_engine.begin() as conn:
            conn.execute(
                text("INSERT INTO deload_weeks (user_id, week_start) VALUES (:user, :day)"),
                {"user": set_row["user_id"], "day": day},
            )

    mark("2026-12-21")
    with pytest.raises(IntegrityError):
        mark("2026-12-22")
    with pytest.raises(IntegrityError):
        mark("2026-12-21")


def test_workout_sets_columns(db_engine: Engine) -> None:
    columns = {c["name"]: c for c in inspect(db_engine).get_columns("workout_sets")}

    assert set(columns) == {
        "id",
        "client_id",
        "user_id",
        "exercise_id",
        "weight_kg",
        "reps",
        "is_warmup",
        "notes",
        "performed_at",
        "updated_at",
        "deleted_at",
        "server_updated_at",
    }
    nullable = {name for name, column in columns.items() if column["nullable"]}
    assert nullable == {"notes", "deleted_at"}


@pytest.fixture
def set_row(db_engine: Engine) -> dict[str, object]:
    now = datetime.now(UTC)
    with db_engine.begin() as conn:
        user_id = conn.execute(
            insert(User)
            .values(email="dono@example.com", password_hash="x", name="Dono", weight_kg=80)
            .returning(User.id)
        ).scalar_one()
        exercise_id = conn.execute(
            insert(Exercise)
            .values(slug="pull_up", name="Barra fixa pronada", load_type="bodyweight")
            .returning(Exercise.id)
        ).scalar_one()
    return {
        "user_id": user_id,
        "exercise_id": exercise_id,
        "weight_kg": -20,
        "reps": 8,
        "performed_at": now,
        "updated_at": now,
    }


def _insert_set(engine: Engine, row: dict[str, object], client_id: UUID | None = None) -> None:
    with engine.begin() as conn:
        conn.execute(insert(WorkoutSet).values(client_id=client_id or uuid4(), **row))


def test_valid_set_row_gets_server_defaults(db_engine: Engine, set_row: dict[str, object]) -> None:
    _insert_set(db_engine, set_row)

    with db_engine.connect() as conn:
        is_warmup, server_updated_at = conn.execute(
            text("SELECT is_warmup, server_updated_at FROM workout_sets")
        ).one()
    assert is_warmup is False
    assert server_updated_at is not None


@pytest.mark.parametrize(
    ("change", "error"),
    [
        pytest.param({"reps": 0}, IntegrityError, id="reps-zero"),
        # varchar(300) refuses it before the CHECK, which guards a future type change.
        pytest.param({"notes": "x" * 301}, DataError, id="long-notes"),
        pytest.param({"exercise_id": 999_999}, IntegrityError, id="unknown-exercise"),
    ],
)
def test_database_constraints(
    db_engine: Engine,
    set_row: dict[str, object],
    change: dict[str, object],
    error: type[Exception],
) -> None:
    with pytest.raises(error):
        _insert_set(db_engine, {**set_row, **change})


def test_client_id_is_unique(db_engine: Engine, set_row: dict[str, object]) -> None:
    client_id = uuid4()
    _insert_set(db_engine, set_row, client_id)

    with pytest.raises(IntegrityError):
        _insert_set(db_engine, set_row, client_id)


def test_exercise_with_sets_cannot_be_deleted(
    db_engine: Engine, set_row: dict[str, object]
) -> None:
    _insert_set(db_engine, set_row)

    with pytest.raises(IntegrityError), db_engine.begin() as conn:
        conn.execute(delete(Exercise).where(Exercise.id == set_row["exercise_id"]))
