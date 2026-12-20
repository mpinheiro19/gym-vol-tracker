from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, inspect

DOMAIN_TABLES = {"users", "refresh_tokens"}


def _tables(engine: Engine) -> set[str]:
    return set(inspect(engine).get_table_names())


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
