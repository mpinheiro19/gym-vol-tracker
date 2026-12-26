"""Weekly volume metrics and trends, computed on every read (ADR-0004, ADR-0019, RF-D)."""

import unicodedata
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import CTE, Date, DateTime, case, column, func, select, values
from sqlalchemy.orm import Session

from gymvol.metrics import deloads
from gymvol.metrics.trend import WINDOW_WEEKS, Trend, WeekValue, classify
from gymvol.metrics.weeks import WEEK, week_end, week_start
from gymvol.models import Exercise, ExerciseMuscle, MuscleGroup, User, WorkoutSet
from gymvol.sets.service import day_bounds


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
    trend: Trend


@dataclass(frozen=True)
class ExerciseRow:
    id: int
    name: str
    current: Totals
    previous: Totals
    trend: Trend


@dataclass(frozen=True)
class MuscleAlert:
    slug: str
    name: str
    trend: Trend


@dataclass(frozen=True)
class ExerciseAlert:
    id: int
    name: str
    trend: Trend


@dataclass(frozen=True)
class Attention:
    """What is regressing, largest decrease first (RF-E4)."""

    muscles: list[MuscleAlert]
    exercises: list[ExerciseAlert]


@dataclass(frozen=True)
class WeekSummary:
    start: date
    end: date
    is_deload: bool


@dataclass(frozen=True)
class WeekMetrics:
    current_week: WeekSummary
    previous_week: WeekSummary
    muscles: list[MuscleRow]
    exercises: list[ExerciseRow]
    attention: Attention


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


def _first_weeks(session: Session, user: User) -> dict[int, date]:
    """Week of the first valid set of each exercise: where its history starts (ADR-0019)."""
    zone = ZoneInfo(user.timezone)
    rows = session.execute(
        select(WorkoutSet.exercise_id, func.min(WorkoutSet.performed_at))
        .where(
            WorkoutSet.user_id == user.id,
            WorkoutSet.deleted_at.is_(None),
            WorkoutSet.is_warmup.is_(False),
        )
        .group_by(WorkoutSet.exercise_id)
    )
    return {exercise: week_start(first.astimezone(zone).date()) for exercise, first in rows}


def _first_muscle_weeks(session: Session, by_exercise: dict[int, date]) -> dict[int, date]:
    """The same for each muscle: the earliest among the exercises that train it now."""
    first: dict[int, date] = {}
    for exercise, muscle in session.execute(
        select(ExerciseMuscle.exercise_id, ExerciseMuscle.muscle_group_id).where(
            ExerciseMuscle.exercise_id.in_(by_exercise)
        )
    ):
        week = by_exercise[exercise]
        first[muscle] = min(first.get(muscle, week), week)
    return first


def _trend_window(before: date, first: date | None, deload: set[date]) -> list[date]:
    """The WINDOW_WEEKS most recent weeks before `before` that are not deload, newest first.

    Stops at `first`, the first week of the user, so it may be shorter.
    """
    window: list[date] = []
    if first is None:
        return window
    week = before
    # Checked before subtracting: never goes past the edge of the calendar.
    while len(window) < WINDOW_WEEKS and week > first:
        week -= WEEK
        if week not in deload:
            window.append(week)
    return window


def week_metrics(session: Session, user: User, day: date) -> WeekMetrics:
    """The week of `day`, the one before it, and the trend of each item before the week of `day`.

    Every muscle group, in the order of ADR-0001; only the exercises with a valid set in either
    week, in alphabetical order. The attention list may have others: an exercise that is no
    longer trained is regressing too. Raises OverflowError at the edges of the calendar.
    """
    current = week_start(day)
    previous = current - WEEK
    deload = deloads.deload_weeks(session, user)
    first_exercise_weeks = _first_weeks(session, user)
    first_muscle_weeks = _first_muscle_weeks(session, first_exercise_weeks)
    window = _trend_window(current, min(first_exercise_weeks.values(), default=None), deload)
    totals = weekly_totals(session, user, sorted({current, previous, *window}))

    def trend(
        by_item: dict[tuple[date, int], Totals],
        item: int,
        first: date | None,
        value: Callable[[Totals], Decimal],
    ) -> Trend:
        weeks = [by_item.get((week, item), NO_SETS) for week in window if first and week >= first]
        return classify(
            [WeekValue(value=value(week), has_sets=week.sets > 0) for week in weeks],
            user.trend_threshold_percent,
        )

    # The main lens of each: sets for a muscle, tonnage for an exercise (ADR-0004).
    muscles = [
        MuscleRow(
            slug=muscle.slug,
            name=muscle.name,
            current=totals.by_muscle.get((current, muscle.id), NO_SETS),
            previous=totals.by_muscle.get((previous, muscle.id), NO_SETS),
            trend=trend(
                totals.by_muscle, muscle.id, first_muscle_weeks.get(muscle.id), lambda t: t.sets
            ),
        )
        for muscle in session.scalars(select(MuscleGroup).order_by(MuscleGroup.id))
    ]
    exercise_ids = {exercise_id for _, exercise_id in totals.by_exercise}
    exercises = [
        ExerciseRow(
            id=exercise.id,
            name=exercise.name,
            current=totals.by_exercise.get((current, exercise.id), NO_SETS),
            previous=totals.by_exercise.get((previous, exercise.id), NO_SETS),
            trend=trend(
                totals.by_exercise,
                exercise.id,
                first_exercise_weeks.get(exercise.id),
                lambda t: t.tonnage_kg,
            ),
        )
        for exercise in sorted(
            session.scalars(select(Exercise).where(Exercise.id.in_(exercise_ids))),
            key=lambda e: _alphabetical(e.name),
        )
    ]

    def by_decrease(row: MuscleRow | ExerciseRow) -> tuple[Decimal, str]:
        # A regressing item always has a change: its previous average is above zero.
        return row.trend.change or Decimal(0), _alphabetical(row.name)

    return WeekMetrics(
        current_week=WeekSummary(current, week_end(current), current in deload),
        previous_week=WeekSummary(previous, week_end(previous), previous in deload),
        muscles=muscles,
        exercises=[row for row in exercises if row.current.sets or row.previous.sets],
        attention=Attention(
            muscles=[
                MuscleAlert(slug=row.slug, name=row.name, trend=row.trend)
                for row in sorted(muscles, key=by_decrease)
                if row.trend.status == "regressing"
            ],
            exercises=[
                ExerciseAlert(id=row.id, name=row.name, trend=row.trend)
                for row in sorted(exercises, key=by_decrease)
                if row.trend.status == "regressing"
            ],
        ),
    )
