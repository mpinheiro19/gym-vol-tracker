"""Random histories in a disposable PostgreSQL database, with what the backend answers for them.

For each history it writes the backup file made by export_server.py and a line in cases.jsonl with
the answers of the real route functions. The TypeScript side imports the file and must give the
same answers. The database is created here (gymvol_spike2_*) and dropped at the end.
"""

import argparse
import json
import os
import random
from collections.abc import Iterator
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo, available_timezones

from alembic import command
from alembic.config import Config
from sqlalchemy import make_url, select, text
from sqlalchemy.orm import Session

from export_server import backup_file, iso
from gymvol.api import deloads as deloads_api
from gymvol.api.metrics import get_week_metrics
from gymvol.api.profile import get_profile
from gymvol.api.sets import list_day_sets, list_set_changes
from gymvol.catalog.cli import DEFAULT_FILE
from gymvol.catalog.seed import seed_catalog
from gymvol.config import get_settings
from gymvol.db import build_engine
from gymvol.metrics.weeks import week_start
from gymvol.models import DeloadWeek, Exercise, ExerciseMuscle, User, WorkoutSet
from gymvol.sets.service import day_bounds, today

BACKEND = Path(__file__).resolve().parents[4] / "backend"
CENT = Decimal("0.01")
# Zones that change the clock in different ways: at midnight, by 30 minutes, more than twice a
# year, or by skipping a whole day.
ODD_ZONES = [
    "America/New_York", "America/Havana", "America/Santiago", "America/Asuncion", "Asia/Beirut",
    "Asia/Amman", "Asia/Tehran", "Asia/Gaza", "Africa/Cairo", "Africa/Casablanca",
    "Australia/Lord_Howe", "Pacific/Apia", "Pacific/Chatham", "Asia/Kathmandu", "Europe/Lisbon",
    "America/Buenos_Aires", "Pacific/Kiritimati", "Asia/Pyongyang",
]  # fmt: skip
ALL_ZONES = sorted(available_timezones() - {"localtime", "Factory"})


def pick_zone(rng: random.Random) -> str:
    kind = rng.random()
    if kind < 0.35:
        return "America/Sao_Paulo"
    return rng.choice(ODD_ZONES if kind < 0.75 else ALL_ZONES)


def clock_change_week(rng: random.Random, zone: str) -> date | None:
    """A Monday next to a change of offset, if the zone has one in a random year."""
    tz = ZoneInfo(zone)
    # Up to 2025: from November 2026 on, Python and Node may have different tzdata (Cuba).
    start = date(rng.randint(2000, 2025), 1, 1)
    noon = [datetime.combine(start + timedelta(days=n), time(12), tz) for n in range(365)]
    changes = [
        b.date() for a, b in zip(noon, noon[1:], strict=False) if a.utcoffset() != b.utcoffset()
    ]
    return week_start(rng.choice(changes)) if changes else None


def money(rng: random.Random, low: int, high: int) -> Decimal:
    """A load with 0, 1 or 2 decimals."""
    step = rng.choice([1, 25, 50, 125, 250, 500])
    return Decimal(rng.randint(low * 100 // step, high * 100 // step) * step) * CENT


def random_sets(rng, zone, monday, weeks, exercises) -> Iterator[dict]:
    for _ in range(rng.choice([0, 3, 10, 40, 80, 120])):
        week = monday + timedelta(days=7 * rng.randrange(weeks))
        start, end = (day_bounds(d, zone)[0] for d in (week, week + timedelta(days=7)))
        near = rng.random()
        if near < 0.2:
            at = rng.choice([start, end]) + timedelta(milliseconds=rng.choice([-1, 0, 1, 999]))
        elif near < 0.4:
            at = rng.choice([start, end]) + timedelta(minutes=rng.randint(-200, 200))
        else:
            at = start + (end - start) * rng.random()
        exercise = rng.choice(exercises)
        body = exercise.load_type == "bodyweight"
        yield {
            "exercise_id": exercise.id,
            "weight_kg": rng.choice([Decimal(0), money(rng, -120 if body else 0, 60)]),
            "reps": 1000 if rng.random() < 0.02 else rng.randint(1, 30),
            "is_warmup": rng.random() < 0.12,
            "performed_at": at,
        }


def threshold_sets(rng, zone, monday, weeks, exercises, threshold) -> Iterator[dict]:
    """Weekly tonnage exactly at the threshold, or one cent away from it."""
    external = [e for e in exercises if e.load_type == "external"]
    for exercise in external[:3]:
        base = Decimal(rng.randint(1, 900))
        limit = base * (100 + rng.choice([-threshold, threshold])) / 100
        for n in range(weeks):
            recent = n >= weeks - 2
            load = limit + rng.choice([-CENT, Decimal(0), Decimal(0), CENT]) if recent else base
            yield {
                "exercise_id": exercise.id,
                "weight_kg": min(max(load, Decimal(0)), Decimal(1000)),
                "reps": 1,
                "is_warmup": False,
                "performed_at": day_bounds(monday + timedelta(days=7 * n + 2), zone)[0]
                + timedelta(hours=18),
            }


def history(rng: random.Random, session: Session, exercises: list[Exercise]) -> tuple[User, date]:
    zone = pick_zone(rng)
    weeks = rng.randint(1, 9)
    monday = (clock_change_week(rng, zone) if rng.random() < 0.6 else None) or week_start(
        date(2000, 1, 10) + timedelta(days=rng.randrange(9700))
    )
    monday -= timedelta(days=7 * rng.randrange(weeks))
    monday = max(monday, date(2000, 1, 10))
    threshold = rng.choice([5, 5, rng.randint(5, 20)])
    user = User(
        email="case@example.com",
        password_hash="x",
        name="Histórico 💪",
        weight_kg=money(rng, 40, 120),
        height_cm=rng.choice([None, Decimal("178.5")]),
        birth_date=rng.choice([None, date(1990, 2, 28)]),
        timezone=zone,
        trend_threshold_percent=threshold,
    )
    session.add(user)
    # Contributions other than 0.5 are allowed by the schema (ADR-0017).
    for row in session.scalars(select(ExerciseMuscle).where(ExerciseMuscle.role == "secondary")):
        row.contribution = Decimal(rng.choice([50, 50, 50, rng.randint(1, 100)])) * CENT
    session.flush()

    chosen = rng.sample(exercises, rng.randint(1, 6))
    if rng.random() < 0.4:
        sets = threshold_sets(rng, zone, monday, weeks, chosen, threshold)
    else:
        sets = random_sets(rng, zone, monday, weeks, chosen)
    for fields in sets:
        at = fields["performed_at"]
        fields["performed_at"] = at.replace(microsecond=at.microsecond // 1000 * 1000)
        updated = datetime(2026, 12, 1, 12, 0, 0, rng.randrange(1000) * 1000, UTC)
        session.add(
            WorkoutSet(
                client_id=UUID(int=rng.getrandbits(128), version=4),
                user_id=user.id,
                notes=rng.choice([None, None, "nota: \"aspas\", 'ç' e 🏋️\nsegunda linha"]),
                updated_at=updated,
                deleted_at=updated if rng.random() < 0.1 else None,
                **fields,
            )
        )
    for n in range(-1, weeks + 1):
        if rng.random() < 0.15:
            week = monday + timedelta(days=7 * n)
            session.add(DeloadWeek(user_id=user.id, week_start=week))
    session.flush()
    session.expire_all()
    return user, monday + timedelta(days=7 * weeks)


def by_slug(rows: list[dict], slugs: dict[int, str]) -> list[dict]:
    return [{"slug": slugs[row.pop("id")], **row} for row in rows]


def answers(rng: random.Random, session: Session, user: User, end: date, slugs) -> dict:
    queries = []
    for _ in range(3):
        day = end + timedelta(days=rng.randint(-21, 16))
        week = get_week_metrics(user, session, day).model_dump(mode="json")
        week["exercises"] = by_slug(week["exercises"], slugs)
        week["attention"]["exercises"] = by_slug(week["attention"]["exercises"], slugs)
        loads = {
            s["client_id"]: s["effective_load_kg"]
            for s in list_day_sets(user, session, day).model_dump(mode="json")["sets"]
        }
        queries.append({"day": day.isoformat(), "week": week, "loads": loads})

    now = datetime.combine(end, time(0), UTC) + timedelta(minutes=rng.randint(-3000, 3000))
    deloads_api.today = lambda zone: today(zone, now)
    sets = [
        {
            "client_id": str(s.client_id),
            "exercise": slugs[s.exercise.id],
            "weight_kg": float(s.weight_kg),
            "reps": s.reps,
            "is_warmup": s.is_warmup,
            "notes": s.notes,
            "performed_at": iso(s.performed_at),
            "updated_at": iso(s.updated_at),
            "deleted_at": iso(s.deleted_at),
        }
        for s in list_set_changes(user, session, None, 500).sets
    ]
    return {
        "profile": get_profile(user).model_dump(mode="json", exclude={"id", "email"}),
        "sets": sorted(sets, key=lambda s: s["client_id"]),
        "queries": queries,
        "now": iso(now),
        "deloads": deloads_api.list_deload_weeks(user, session).model_dump(mode="json"),
    }


def midnights(out: Path) -> None:
    """Midnight of every Monday and of every day around a clock change, 2000 to 2037, per zone."""
    first = date(2000, 1, 3)
    with out.open("w") as file:
        for zone in ALL_ZONES:
            tz = ZoneInfo(zone)
            days = [first + timedelta(days=n) for n in range(365 * 38)]
            offsets = [datetime.combine(d, time(0), tz).utcoffset() for d in days]
            chosen = {}
            for n, day in enumerate(days[:-2]):
                around = offsets[max(n - 1, 0) : n + 3]
                if day.weekday() == 0 or len(set(around)) > 1:
                    chosen[day.isoformat()] = int(day_bounds(day, zone)[0].timestamp())
            file.write(json.dumps({"zone": zone, "midnights": chosen}) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--cases", type=int, default=400)
    parser.add_argument("--seed", type=int, default=2)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    server = get_settings().database_url
    name = f"gymvol_spike2_{os.getpid()}"
    url = make_url(server).set(database=name).render_as_string(hide_password=False)
    admin = build_engine(server, connect_timeout_s=5)
    with admin.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    engine = build_engine(url, connect_timeout_s=5)
    try:
        config = Config(str(BACKEND / "alembic.ini"))
        config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
        command.upgrade(config, "head")
        seed_catalog(engine, DEFAULT_FILE.read_text(encoding="utf-8"))
        with (args.out / "cases.jsonl").open("w") as file:
            for n in range(args.cases):
                rng = random.Random(f"{args.seed}-{n}")
                with Session(engine) as session:  # rolled back at the end of each case
                    exercises = list(session.scalars(select(Exercise).order_by(Exercise.id)))
                    slugs = {e.id: e.slug for e in exercises}
                    user, end = history(rng, session, exercises)
                    case = {"case": n, **answers(rng, session, user, end, slugs)}
                    (args.out / f"case-{n}.gymvol").write_bytes(backup_file(session, user)[0])
                file.write(json.dumps(case) + "\n")
        midnights(args.out / "midnights.jsonl")
    finally:
        engine.dispose()
        with admin.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()
    print(f"{args.cases} histories in {args.out} (seed {args.seed}); database {name} dropped")


if __name__ == "__main__":
    main()
