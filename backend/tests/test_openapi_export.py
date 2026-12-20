import json
import os
import subprocess
from pathlib import Path


def test_export_works_without_database_or_jwt_secret(tmp_path: Path) -> None:
    output = tmp_path / "openapi.json"
    env = {**os.environ, "DATABASE_URL": "postgresql+psycopg://x:x@127.0.0.1:1/x"}
    # An empty value overrides the .env file too.
    env["JWT_SECRET"] = ""

    subprocess.run(["gymvol-export-openapi", str(output)], env=env, check=True, timeout=30)

    spec = json.loads(output.read_text())
    responses = spec["paths"]["/health"]["get"]["responses"]
    assert {"200", "503"} <= responses.keys()
