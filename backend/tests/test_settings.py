import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from gymvol.config import InvalidSettingsError, Settings
from gymvol.main import create_app

VALID_SECRET = SecretStr("x" * 32)


@pytest.mark.parametrize("secret", [None, SecretStr(""), SecretStr("x" * 31)])
def test_startup_fails_without_a_valid_jwt_secret(secret: SecretStr | None) -> None:
    app = create_app(Settings(jwt_secret=secret))

    with pytest.raises(InvalidSettingsError, match="JWT_SECRET"), TestClient(app):
        pass


def test_startup_succeeds_with_a_valid_jwt_secret() -> None:
    with TestClient(create_app(Settings(jwt_secret=VALID_SECRET))) as client:
        assert client.get("/docs").status_code == 200


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_docs_can_be_disabled(path: str) -> None:
    app = create_app(Settings(jwt_secret=VALID_SECRET, api_docs_enabled=False))

    with TestClient(app) as client:
        assert client.get(path).status_code == 404
