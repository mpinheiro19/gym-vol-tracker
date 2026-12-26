"""Move the history of one user from the server to a backup file of the local app (SPIKE-02).

Read only on the server. The file is the same that the app exports, so the way in is "Import".

    uv run --project backend python specs/spikes/spike-02/tools/export_server.py \
        --email you@example.com --out history.gymvol
"""

import argparse
import hashlib
import json
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import select
from sqlalchemy.orm import Session

from gymvol.db import get_engine
from gymvol.models import DeloadWeek, Exercise, ExerciseMuscle, MuscleGroup, User, WorkoutSet

SCHEMA = Path(__file__).resolve().parents[1] / "src" / "schema.sql"
SCHEMA_VERSION = 1


def iso(value: datetime | None) -> str | None:
    """The app's text format. Refuses to lose precision: the app only writes milliseconds."""
    if value is None:
        return None
    if value.microsecond % 1000:
        raise ValueError(f"{value.isoformat()} has more precision than the app keeps")
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def number(value) -> float | None:
    return None if value is None else float(value)


def write_database(session: Session, user: User, path: Path) -> int:
    db = sqlite3.connect(path)
    db.executescript(SCHEMA.read_text(encoding="utf-8"))

    def insert(table: str, rows: list[tuple]) -> None:
        if rows:
            marks = ", ".join("?" * len(rows[0]))
            db.executemany(f"INSERT INTO {table} VALUES ({marks})", rows)

    birth = user.birth_date.isoformat() if user.birth_date else None
    insert(
        "profile",
        [
            (
                1,
                user.name,
                number(user.weight_kg),
                number(user.height_cm),
                birth,
                user.timezone,
                user.trend_threshold_percent,
            )
        ],
    )
    weeks = session.scalars(select(DeloadWeek.week_start).where(DeloadWeek.user_id == user.id))
    insert("deload_weeks", [(week.isoformat(),) for week in weeks])

    muscles = {m.id: m for m in session.scalars(select(MuscleGroup))}
    exercises = {e.id: e for e in session.scalars(select(Exercise))}
    insert("muscle_groups", [(m.slug, m.name, m.id) for m in muscles.values()])
    insert(
        "exercises",
        [(e.slug, e.name, e.load_type, int(e.is_active)) for e in exercises.values()],
    )
    insert(
        "exercise_muscles",
        [
            (
                exercises[row.exercise_id].slug,
                muscles[row.muscle_group_id].slug,
                row.role,
                number(row.contribution),
            )
            for row in session.scalars(select(ExerciseMuscle))
        ],
    )
    # Deleted sets too: nothing is dropped on the way.
    sets = [
        (
            str(s.client_id),
            exercises[s.exercise_id].slug,
            number(s.weight_kg),
            s.reps,
            int(s.is_warmup),
            s.notes,
            iso(s.performed_at),
            iso(s.updated_at),
            iso(s.deleted_at),
        )
        for s in session.scalars(select(WorkoutSet).where(WorkoutSet.user_id == user.id))
    ]
    insert("sets", sets)
    db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
    db.commit()
    db.close()
    return len(sets)


def backup_file(session: Session, user: User) -> tuple[bytes, int]:
    with TemporaryDirectory() as folder:
        path = Path(folder) / "export.db"
        count = write_database(session, user, path)
        data = path.read_bytes()
    info = {
        "schema": SCHEMA_VERSION,
        "exported_at": iso(datetime.now(UTC).replace(microsecond=0)),
        "sets": count,
        "size": len(data),
    }
    body = json.dumps(info).encode() + b"\n" + data
    return f"GYMVOL1 {hashlib.sha256(body).hexdigest()}\n".encode() + body, count


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--email", required=True)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    with Session(get_engine()) as session:
        # One snapshot for every query, and no way to write.
        session.connection(
            execution_options={
                "isolation_level": "REPEATABLE READ",
                "postgresql_readonly": True,
            }
        )
        user = session.scalars(
            select(User).where(User.email == args.email.strip().lower())
        ).one_or_none()
        if user is None:
            parser.exit(1, f"no user with e-mail {args.email}\n")
        content, count = backup_file(session, user)
    args.out.write_bytes(content)
    print(f"{args.out}: {count} sets (deleted ones included), {len(content)} bytes")


if __name__ == "__main__":
    main()
