"""Weekly volume metrics (RF-D, RF-E1). Computed only here: clients never recalculate (ADR-0004)."""

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict

from gymvol.api.deps import CurrentUser, DbSession
from gymvol.api.errors import date_out_of_range, error_responses
from gymvol.metrics import service
from gymvol.profile_rules import JsonDecimal
from gymvol.sets.service import today

# Mounted under the protected router (gymvol.api.routing).
router = APIRouter(prefix="/metrics", tags=["metrics"])


class Week(BaseModel):
    # Monday and Sunday, in the profile time zone.
    start: dt.date
    end: dt.date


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


class ExerciseWeeks(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    current: ExerciseTotals
    previous: ExerciseTotals


class WeekMetrics(BaseModel):
    timezone: str
    current_week: Week
    previous_week: Week
    # Always the 13 groups, in the order of ADR-0001.
    muscles: list[MuscleWeeks]
    # Only those with a valid set in either week, in alphabetical order.
    exercises: list[ExerciseWeeks]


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
    """Sets and tonnage of an ISO week and of the week before it, by muscle and by exercise.

    Warm-up and deleted sets do not count. The server decides which week is the current one.
    """
    day = day or today(user.timezone)
    try:
        metrics = service.week_metrics(session, user, day)
        current_week, previous_week = (
            Week(start=start, end=service.week_end(start))
            for start in (metrics.current_start, metrics.previous_start)
        )
    except OverflowError:
        raise date_out_of_range(day) from None
    return WeekMetrics(
        timezone=user.timezone,
        current_week=current_week,
        previous_week=previous_week,
        muscles=[MuscleWeeks.model_validate(row) for row in metrics.muscles],
        exercises=[ExerciseWeeks.model_validate(row) for row in metrics.exercises],
    )
