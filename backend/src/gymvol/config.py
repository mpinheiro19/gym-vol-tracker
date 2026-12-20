from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

# Repo root: src/gymvol/config.py -> gymvol -> src -> backend -> root
REPO_ROOT = Path(__file__).resolve().parents[3]

JWT_SECRET_MIN_LENGTH = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    database_url: str = "postgresql+psycopg://gymvol:gymvol@localhost:5432/gymvol"
    db_connect_timeout_s: int = 2

    # Optional here so the app can be imported without it (e.g. the OpenAPI export in CI).
    # The API refuses to start without a valid secret: see `check_runtime_settings`.
    # Always read it through `get_settings()` at the time of use, never at import time.
    jwt_secret: SecretStr | None = None
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 60
    login_max_failures: int = 5
    login_failure_window_minutes: int = 15
    api_docs_enabled: bool = True


class InvalidSettingsError(RuntimeError):
    pass


def check_runtime_settings(settings: Settings) -> None:
    """Fail fast on settings the running API cannot work without."""
    secret = settings.jwt_secret.get_secret_value() if settings.jwt_secret else ""
    if len(secret) < JWT_SECRET_MIN_LENGTH:
        raise InvalidSettingsError(
            f"JWT_SECRET must be set with at least {JWT_SECRET_MIN_LENGTH} characters "
            "(add it to .env; generate one with `openssl rand -hex 32`)."
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
