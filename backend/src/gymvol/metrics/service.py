"""Weekly volume metrics, computed on every read (ADR-0004, RF-D1 to RF-D4)."""

import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import CTE, Date, DateTime, case, column, func, select, values
from sqlalchemy.orm import Session

from gymvol.models import Exercise, ExerciseMuscle, MuscleGroup, User, WorkoutSet
from gymvol.sets.service import day_bounds

_WEEK = timedelta(days=7)


@dataclass(frozen=True)
class Totals:
    # Whole sets for an exercise; fractional sets for a muscle (ADR-0001).
    sets: Decimal
    tonnage_kg: Decimal


NO_SETS = Totals(sets=Decimal(0), tonnage_kg=Decimal(0))


@dataclass(frozen=True)
class WeeklyTotals:
    """Totals keyed by (Monday of the week, id). Weeks without valid sets have no key."""

    by_exercise: dict[tuple[date, int], Totals]
    by_muscle: dict[tuple[date, int], Totals]


@dataclass(frozen=True)
class MuscleRow:
    slug: str
    name: str
    current: Totals
    previous: Totals


@dataclass(frozen=True)
class ExerciseRow:
    id: int
    name: str
    current: Totals
    previous: Totals


@dataclass(frozen=True)
class WeekMetrics:
    current_start: date
    previous_start: date
    muscles: list[MuscleRow]
    exercises: list[ExerciseRow]


def week_start(day: date) -> date:
    """Monday of the ISO week of `day`."""
    return day - timedelta(days=day.weekday())


def week_end(start: date) -> date:
    """Sunday of the week that starts on `start`."""
    return start + timedelta(days=6)


def _week_bounds(start: date, timezone: str) -> tuple[datetime, datetime]:
    """[local Monday midnight, next local Monday midnight), in UTC.

    Calendar days, never "+168 hours": weeks with a DST change are an hour longer or shorter.
    """
    return day_bounds(start, timezone)[0], day_bounds(week_end(start), timezone)[1]


def _exercise_totals(user: User, week_starts: Sequence[date]) -> CTE:
    """Valid sets and tonnage per week and exercise.

    Grouped before joining exercise_muscles, so a set is never counted once per muscle.
    """
    # The bounds come from zoneinfo, like the day view: PostgreSQL may not know every time zone
    # name that the profile accepts.
    weeks = values(
        column("week_start", Date),
        column("start_at", DateTime(timezone=True)),
        column("end_at", DateTime(timezone=True)),
        name="weeks",
    ).data([(start, *_week_bounds(start, user.timezone)) for start in week_starts])
    # Same rule as gymvol.sets.rules.effective_load_kg: change both (a test compares them).
    load = case(
        (Exercise.load_type == "external", WorkoutSet.weight_kg),
        else_=func.greatest(user.weight_kg + WorkoutSet.weight_kg, 0),
    )
    return (
        select(
            weeks.c.week_start,
            WorkoutSet.exercise_id,
            func.count().label("sets"),
            func.sum(load * WorkoutSet.reps).label("tonnage_kg"),
        )
        .select_from(weeks)
        .join(
            WorkoutSet,
            (WorkoutSet.performed_at >= weeks.c.start_at)
            & (WorkoutSet.performed_at < weeks.c.end_at),
        )
        .join(Exercise, Exercise.id == WorkoutSet.exercise_id)
        .where(
            WorkoutSet.user_id == user.id,
            # Valid sets (RF-D4). A tombstone may even hold a load that is invalid now.
            WorkoutSet.deleted_at.is_(None),
            WorkoutSet.is_warmup.is_(False),
        )
        .group_by(weeks.c.week_start, WorkoutSet.exercise_id)
        .cte("totals")
    )


def weekly_totals(session: Session, user: User, week_starts: Sequence[date]) -> WeeklyTotals:
    """Totals of the given weeks (Mondays, at least one) in the profile time zone.

    Uses the current profile weight and the current contributions of the catalog.
    """
    totals = _exercise_totals(user, week_starts)
    by_exercise = session.execute(
        select(totals.c.week_start, totals.c.exercise_id, totals.c.sets, totals.c.tonnage_kg)
    )
    by_muscle = session.execute(
        select(
            totals.c.week_start,
            ExerciseMuscle.muscle_group_id,
            func.sum(ExerciseMuscle.contribution * totals.c.sets),
            func.sum(ExerciseMuscle.contribution * totals.c.tonnage_kg),
        )
        .join(ExerciseMuscle, ExerciseMuscle.exercise_id == totals.c.exercise_id)
        .group_by(totals.c.week_start, ExerciseMuscle.muscle_group_id)
    )
    return WeeklyTotals(
        by_exercise={(w, i): Totals(Decimal(sets), kg) for w, i, sets, kg in by_exercise},
        by_muscle={(w, i): Totals(sets, kg) for w, i, sets, kg in by_muscle},
    )


def _alphabetical(name: str) -> str:
    """Sort key without accents or case, whatever the collation of the database."""
    decomposed = unicodedata.normalize("NFKD", name)
    return "".join(c for c in decomposed if not unicodedata.combining(c)).casefold()


def week_metrics(session: Session, user: User, day: date) -> WeekMetrics:
    """The week of `day` and the one before it.

    Every muscle group, in the order of ADR-0001; only the exercises with a valid set in either
    week, in alphabetical order. Raises OverflowError at the edges of the calendar.
    """
    current = week_start(day)
    previous = current - _WEEK
    totals = weekly_totals(session, user, [current, previous])

    muscles = session.scalars(select(MuscleGroup).order_by(MuscleGroup.id))
    exercise_ids = {exercise_id for _, exercise_id in totals.by_exercise}
    exercises = session.scalars(select(Exercise).where(Exercise.id.in_(exercise_ids)))
    return WeekMetrics(
        current_start=current,
        previous_start=previous,
        muscles=[
            MuscleRow(
                slug=muscle.slug,
                name=muscle.name,
                current=totals.by_muscle.get((current, muscle.id), NO_SETS),
                previous=totals.by_muscle.get((previous, muscle.id), NO_SETS),
            )
            for muscle in muscles
        ],
        exercises=[
            ExerciseRow(
                id=exercise.id,
                name=exercise.name,
                current=totals.by_exercise.get((current, exercise.id), NO_SETS),
                previous=totals.by_exercise.get((previous, exercise.id), NO_SETS),
            )
            for exercise in sorted(exercises, key=lambda e: _alphabetical(e.name))
        ],
    )
