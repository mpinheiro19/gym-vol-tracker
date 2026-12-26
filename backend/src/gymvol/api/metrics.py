"""Weekly volume metrics and trends (RF-D, RF-E1, RF-E4).

Computed only here: clients never recalculate (ADR-0004).
"""

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict

from gymvol.api.deps import CurrentUser, DbSession
from gymvol.api.errors import date_out_of_range, error_responses
from gymvol.metrics import service
from gymvol.metrics.trend import TrendStatus
from gymvol.profile_rules import JsonDecimal
from gymvol.sets.service import today

# Mounted under the protected router (gymvol.api.routing).
router = APIRouter(prefix="/metrics", tags=["metrics"])


class Week(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Monday and Sunday, in the profile time zone.
    start: dt.date
    end: dt.date
    # Marked by the user: left out of the trends, with the same totals (RF-D6).
    is_deload: bool


class Trend(BaseModel):
    """Trend over the last complete, non-deload weeks (ADR-0019)."""

    model_config = ConfigDict(from_attributes=True)

    status: TrendStatus
    # One decimal place, cut toward zero. Null without data or if the previous average is zero.
    change_percent: JsonDecimal | None
    # Per week: sets for a muscle, kg for an exercise. Null without data.
    previous_average: JsonDecimal | None
    recent_average: JsonDecimal | None
    # No valid set in the recent weeks of the comparison.
    no_recent_sets: bool


class MuscleTotals(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Fractional: the sum of the contribution of each valid set (ADR-0001).
    sets: JsonDecimal
    tonnage_kg: JsonDecimal


class ExerciseTotals(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Number of valid sets, never fractional.
    sets: int
    tonnage_kg: JsonDecimal


class MuscleWeeks(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    slug: str
    name: str
    current: MuscleTotals
    previous: MuscleTotals
    trend: Trend


class ExerciseWeeks(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    current: ExerciseTotals
    previous: ExerciseTotals
    trend: Trend


class MuscleAlert(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    slug: str
    name: str
    trend: Trend


class ExerciseAlert(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    trend: Trend


class Attention(BaseModel):
    """What is regressing, largest decrease first (RF-E4)."""

    model_config = ConfigDict(from_attributes=True)

    muscles: list[MuscleAlert]
    # Also exercises without a set in the two weeks, which are not in `exercises`.
    exercises: list[ExerciseAlert]


class WeekMetrics(BaseModel):
    timezone: str
    current_week: Week
    previous_week: Week
    # Always the 13 groups, in the order of ADR-0001.
    muscles: list[MuscleWeeks]
    # Only those with a valid set in either week, in alphabetical order.
    exercises: list[ExerciseWeeks]
    attention: Attention


@router.get(
    "/week",
    operation_id="getWeekMetrics",
    response_model=WeekMetrics,
    responses=error_responses(401),
)
def get_week_metrics(
    user: CurrentUser,
    session: DbSession,
    day: Annotated[
        dt.date | None,
        Query(
            alias="date",
            description="Any day of the week, in the profile time zone; defaults to today.",
        ),
    ] = None,
) -> WeekMetrics:
    """Sets, tonnage and trend by muscle and by exercise, for an ISO week and the week before it.

    Warm-up and deleted sets do not count. The server decides which week is the current one. The
    trends compare complete weeks only, so they never include the week of `date`.
    """
    day = day or today(user.timezone)
    try:
        metrics = service.week_metrics(session, user, day)
    except OverflowError:
        raise date_out_of_range(day) from None
    return WeekMetrics(
        timezone=user.timezone,
        current_week=Week.model_validate(metrics.current_week),
        previous_week=Week.model_validate(metrics.previous_week),
        muscles=[MuscleWeeks.model_validate(row) for row in metrics.muscles],
        exercises=[ExerciseWeeks.model_validate(row) for row in metrics.exercises],
        attention=Attention.model_validate(metrics.attention),
    )
