import logging

import pytest
from fastapi.testclient import TestClient

from tests.conftest import DEFAULT_PASSWORD, login


def test_secrets_never_reach_the_logs(
    db_client: TestClient, user_factory, caplog: pytest.LogCaptureFixture
) -> None:
    user_factory()
    caplog.set_level(logging.DEBUG)
    # SQL statements and their parameters: the most likely place for a token to leak.
    caplog.set_level(logging.DEBUG, logger="sqlalchemy.engine")

    login(db_client, password="wrong password!!")
    first = login(db_client).json()
    second = db_client.post("/auth/refresh", json={"refresh_token": first["refresh_token"]}).json()
    headers = {"Authorization": f"Bearer {second['access_token']}"}
    for method, path, body in [
        ("GET", "/profile", None),
        ("PATCH", "/profile", {"name": "Novo"}),
        ("POST", "/auth/logout", {"refresh_token": second["refresh_token"]}),
    ]:
        db_client.request(method, path, json=body, headers=headers)

    assert caplog.records, "expected some log records to inspect"
    secrets = [
        DEFAULT_PASSWORD,
        "wrong password!!",
        first["access_token"],
        first["refresh_token"],
        second["access_token"],
        second["refresh_token"],
    ]
    for record in caplog.records:
        message = record.getMessage()
        for secret in secrets:
            assert secret not in message, f"secret leaked in log: {record.name}"
