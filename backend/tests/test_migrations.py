from pathlib import Path

from alembic import command
from alembic.config import Config

ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"


def test_upgrade_and_downgrade(test_database_url: str) -> None:
    config = Config(str(ALEMBIC_INI))
    config.set_main_option("sqlalchemy.url", test_database_url.replace("%", "%%"))

    command.upgrade(config, "head")
    command.downgrade(config, "base")
