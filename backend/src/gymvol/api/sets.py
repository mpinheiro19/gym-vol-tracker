"""Logged sets: the push of ADR-0006 and the day view (RF-B1, RF-B4)."""

import datetime as dt
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.exceptions import RequestValidationError
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from gymvol.api.deps import CurrentUser, DbSession
from gymvol.api.errors import error_responses
from gymvol.catalog.rules import LoadType
from gymvol.models import WorkoutSet as WorkoutSetRow
from gymvol.sets import service
from gymvol.sets.rules import LoadKg, Notes, Reps, SetWeightKg, effective_load_kg

# Mounted under the protected router (gymvol.api.routing).
router = APIRouter(prefix="/sets", tags=["sets"])

MAX_BATCH = 100


class SetIn(BaseModel):
    """A set as the device sends it. weight_kg follows the exercise's load_type (ADR-0002)."""

    model_config = ConfigDict(extra="forbid")

    client_id: UUID
    exercise_id: int
    weight_kg: SetWeightKg
    reps: Reps
    is_warmup: bool = False
    notes: Notes | None = None
    performed_at: AwareDatetime
    # Device clock at the last change (ADR-0006).
    updated_at: AwareDatetime
    # Set = deleted (tombstone). A newer version without it restores the set.
    deleted_at: AwareDatetime | None = None


class SetSyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sets: list[SetIn] = Field(min_length=1, max_length=MAX_BATCH)


class SyncItemResult(BaseModel):
    client_id: UUID
    status: service.SyncStatus


class SyncResult(BaseModel):
    # One entry per item, in the order of the request.
    results: list[SyncItemResult]


class SetExercise(BaseModel):
    id: int
    name: str
    load_type: LoadType
    is_active: bool


class WorkoutSet(BaseModel):
    id: int
    client_id: UUID
    exercise: SetExercise
    weight_kg: SetWeightKg
    # Computed on every read with the current profile weight; never stored (ADR-0003, ADR-0004).
    effective_load_kg: LoadKg
    reps: int
    is_warmup: bool
    notes: str | None
    performed_at: dt.datetime
    updated_at: dt.datetime
    server_updated_at: dt.datetime


class DaySets(BaseModel):
    # The day in the profile time zone, and that time zone.
    date: dt.date
    timezone: str
    sets: list[WorkoutSet]


def _utc(value: dt.datetime) -> dt.datetime:
    return value.astimezone(dt.UTC)


def _workout_set(row: WorkoutSetRow, body_weight_kg: Decimal) -> WorkoutSet:
    exercise = row.exercise
    return WorkoutSet(
        id=row.id,
        client_id=row.client_id,
        exercise=SetExercise(
            id=exercise.id,
            name=exercise.name,
            load_type=exercise.load_type,
            is_active=exercise.is_active,
        ),
        weight_kg=row.weight_kg,
        effective_load_kg=effective_load_kg(
            exercise.load_type,  # type: ignore[arg-type]
            row.weight_kg,
            body_weight_kg,
        ),
        reps=row.reps,
        is_warmup=row.is_warmup,
        notes=row.notes,
        performed_at=_utc(row.performed_at),
        updated_at=_utc(row.updated_at),
        server_updated_at=_utc(row.server_updated_at),
    )


@router.post(
    "/sync",
    operation_id="syncSets",
    response_model=SyncResult,
    responses=error_responses(401, 409),
)
def sync_sets(body: SetSyncRequest, user: CurrentUser, session: DbSession) -> SyncResult:
    """Upsert a batch of sets by last-write-wins on updated_at (ADR-0006).

    Idempotent by client_id: an existing set is replaced only by a newer updated_at
    ("applied"); the same or an older version is "ignored". deleted_at marks a tombstone.
    All or nothing: if any item is invalid the whole batch is refused with 422, and `loc`
    names the item and the field.
    """
    outcomes = service.sync_sets(session, user, body.sets)
    return SyncResult(
        results=[SyncItemResult(client_id=o.client_id, status=o.status) for o in outcomes]
    )


@router.get(
    "/day",
    operation_id="listDaySets",
    response_model=DaySets,
    responses=error_responses(401),
)
def list_day_sets(
    user: CurrentUser,
    session: DbSession,
    day: Annotated[
        dt.date | None,
        Query(alias="date", description="Day in the profile time zone; defaults to today."),
    ] = None,
) -> DaySets:
    """The sets of a day in the profile time zone, oldest first. The server decides "today"."""
    day = day or service.today(user.timezone)
    try:
        rows = service.list_day_sets(session, user, day)
    except OverflowError:
        # Days at the edge of the calendar (e.g. 9999-12-31) do not fit a UTC datetime.
        raise RequestValidationError(
            [
                {
                    "type": "date_out_of_range",
                    "loc": ("query", "date"),
                    "msg": "date is out of the supported range",
                    "input": day.isoformat(),
                }
            ]
        ) from None
    return DaySets(
        date=day,
        timezone=user.timezone,
        sets=[_workout_set(row, user.weight_kg) for row in rows],
    )
