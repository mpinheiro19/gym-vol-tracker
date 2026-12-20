from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase

from gymvol.config import get_settings


class Base(DeclarativeBase):
    pass


def build_engine(database_url: str, connect_timeout_s: int) -> Engine:
    # create_engine does not connect; the first connection happens on first use.
    return create_engine(
        database_url,
        pool_pre_ping=True,
        connect_args={"connect_timeout": connect_timeout_s},
    )


@lru_cache
def get_engine() -> Engine:
    settings = get_settings()
    return build_engine(settings.database_url, settings.db_connect_timeout_s)
