from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, inspect, text

DOMAIN_TABLES = {"users", "refresh_tokens", "muscle_groups", "exercises", "exercise_muscles"}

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
