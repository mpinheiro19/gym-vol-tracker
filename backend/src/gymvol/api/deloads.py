"""Deload weeks (US-4.2, RF-D6): weeks the user leaves out of the trend window."""

import datetime as dt

from fastapi import APIRouter, status
from pydantic import BaseModel

from gymvol.api.deps import CurrentUser, DbSession
from gymvol.api.errors import error_responses, invalid_week_start
from gymvol.metrics import deloads
from gymvol.metrics.weeks import WEEK, week_end, week_start
from gymvol.models import User
from gymvol.sets.service import today

# Mounted under the protected router (gymvol.api.routing).
router = APIRouter(prefix="/deload-weeks", tags=["metrics"])

# The current week and the 12 before it (slice 007, D3).
LISTED_WEEKS = 13


class MarkableWeek(BaseModel):
    # Monday and Sunday.
    start: dt.date
    end: dt.date
    is_deload: bool


class DeloadWeeks(BaseModel):
    timezone: str
    # Most recent first; the first one is the current week in the profile time zone.
    weeks: list[MarkableWeek]


def _check(day: dt.date, user: User) -> None:
    if day != week_start(day):
        raise invalid_week_start(day, "not_a_monday", "week_start must be a Monday")
    if day > today(user.timezone):
        raise invalid_week_start(day, "week_in_future", "week_start cannot be in the future")


@router.get(
    "",
    operation_id="listDeloadWeeks",
    response_model=DeloadWeeks,
    responses=error_responses(401),
)
def list_deload_weeks(user: CurrentUser, session: DbSession) -> DeloadWeeks:
    """The current week and the 12 before it, each with its mark."""
    marked = deloads.deload_weeks(session, user)
    current = week_start(today(user.timezone))
    starts = [current - WEEK * n for n in range(LISTED_WEEKS)]
    return DeloadWeeks(
        timezone=user.timezone,
        weeks=[
            MarkableWeek(start=start, end=week_end(start), is_deload=start in marked)
            for start in starts
        ],
    )


@router.put(
    "/{week_start}",
    operation_id="markDeloadWeek",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=error_responses(401),
)
def mark_deload_week(week_start: dt.date, user: CurrentUser, session: DbSession) -> None:
    """Marks the week that starts on this Monday. Marking it again changes nothing."""
    _check(week_start, user)
    deloads.mark(session, user, week_start)


@router.delete(
    "/{week_start}",
    operation_id="unmarkDeloadWeek",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=error_responses(401),
)
def unmark_deload_week(week_start: dt.date, user: CurrentUser, session: DbSession) -> None:
    """Removes the mark. A week that is not marked stays that way."""
    _check(week_start, user)
    deloads.unmark(session, user, week_start)
