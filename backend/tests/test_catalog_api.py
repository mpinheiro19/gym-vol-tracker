from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import Engine

from gymvol.catalog.cli import DEFAULT_FILE, main
from gymvol.catalog.seed import SeedResult
from gymvol.main import app


def test_lists_the_whole_catalog_with_its_muscles(
    db_client: TestClient, auth_headers: dict[str, str], seeded_catalog: SeedResult
) -> None:
    response = db_client.get("/exercises", headers=auth_headers)

    assert response.status_code == 200
    exercises = response.json()
    assert len(exercises) == seeded_catalog.created == 61
    assert all(
        set(item) == {"id", "slug", "name", "load_type", "is_active", "muscles"}
        for item in exercises
    )
    ids = [item["id"] for item in exercises]
    assert ids == sorted(ids)

    (bench,) = [item for item in exercises if item["slug"] == "barbell_bench_press"]
    assert bench["name"] == "Supino reto com barra"
    assert bench["load_type"] == "external"
    assert bench["is_active"] is True
    # Primary first, then the secondaries in the order of ADR-0001; contributions are numbers.
    assert bench["muscles"] == [
        {"slug": "chest", "name": "Peito", "role": "primary", "contribution": 1.0},
        {
            "slug": "front_side_delts",
            "name": "Deltoide anterior + lateral",
            "role": "secondary",
            "contribution": 0.5,
        },
        {"slug": "triceps", "name": "Tríceps", "role": "secondary", "contribution": 0.5},
    ]
    (push_up,) = [item for item in exercises if item["slug"] == "push_up"]
    assert push_up["load_type"] == "bodyweight"


def test_deactivated_exercises_are_still_listed(
    db_client: TestClient,
    auth_headers: dict[str, str],
    db_engine: Engine,
    seeded_catalog: SeedResult,
    tmp_path: Path,
) -> None:
    content = DEFAULT_FILE.read_text(encoding="utf-8").replace(
        'slug = "push_up"\n', 'slug = "push_up"\nactive = false\n'
    )
    path = tmp_path / "catalog.toml"
    path.write_text(content, encoding="utf-8")
    assert main(["seed", "--file", str(path)], engine=db_engine) == 0

    exercises = db_client.get("/exercises", headers=auth_headers).json()

    assert len(exercises) == 61
    inactive = [item["slug"] for item in exercises if not item["is_active"]]
    assert inactive == ["push_up"]


def test_empty_catalog_is_an_empty_list(
    db_client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = db_client.get("/exercises", headers=auth_headers)

    assert response.status_code == 200
    assert response.json() == []


def test_contract_types(client: TestClient) -> None:
    spec = app.openapi()
    operation = spec["paths"]["/exercises"]["get"]
    schemas = spec["components"]["schemas"]

    assert operation["operationId"] == "listExercises"
    assert {"200", "401"} <= operation["responses"].keys()
    # ADR-0016: decimals are plain JSON numbers in the contract.
    assert schemas["ExerciseMuscle"]["properties"]["contribution"]["type"] == "number"
    assert schemas["ExerciseMuscle"]["properties"]["role"]["enum"] == ["primary", "secondary"]
    assert schemas["Exercise"]["properties"]["load_type"]["enum"] == ["external", "bodyweight"]
