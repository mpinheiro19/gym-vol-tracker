"""Set persistence: the push of ADR-0006 and the day view."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Literal, Protocol
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from fastapi.exceptions import RequestValidationError
from sqlalchemy import func, literal, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, joinedload

from gymvol.models import Exercise, User, WorkoutSet
from gymvol.sets.cursor import Cursor
from gymvol.sets.rules import datetime_error, load_error

CLIENT_ID_CONFLICT = "client_id_conflict"
UNKNOWN_EXERCISE = "unknown_exercise"
DUPLICATE_CLIENT_ID = "duplicate_client_id"

# Dates checked by datetime_error, with the message of each error code.
_DATE_FIELDS = ("performed_at", "updated_at", "deleted_at")
_DATE_MESSAGES = {
    "out_of_range": "{field} is before 2000-01-01T00:00Z",
    "in_future": "{field} is more than 1 hour ahead of the server clock",
}

SyncStatus = Literal["applied", "ignored"]

_LOAD_ERROR_MESSAGES = {
    "negative_external_load": "weight_kg cannot be negative for an external-load exercise",
    "assistance_exceeds_body_weight": "assistance must be lower than the profile body weight",
}


class SetItem(Protocol):
    """What sync_sets needs from each validated item of the request."""

    client_id: UUID
    exercise_id: int
    weight_kg: Decimal
    reps: int
    is_warmup: bool
    notes: str | None
    performed_at: datetime
    updated_at: datetime
    deleted_at: datetime | None


@dataclass(frozen=True)
class SyncItemOutcome:
    client_id: UUID
    status: SyncStatus


def _error(index: int, field: str, error_type: str, message: str, value: object) -> dict[str, Any]:
    # Same shape as FastAPI's own validation errors, so the app reads both the same way.
    return {
        "type": error_type,
        "loc": ("body", "sets", index, field),
        "msg": message,
        "input": value,
    }


def _validate(
    session: Session, user: User, items: Sequence[SetItem], now: datetime
) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []
    seen: set[UUID] = set()
    for index, item in enumerate(items):
        if item.client_id in seen:
            errors.append(
                _error(
                    index,
                    "client_id",
                    DUPLICATE_CLIENT_ID,
                    "client_id repeated in the batch",
                    str(item.client_id),
                )
            )
        seen.add(item.client_id)

    # FOR SHARE: a concurrent seed (FOR UPDATE) cannot change a load_type between this check
    # and the insert below (see gymvol.catalog.seed).
    exercise_ids = {item.exercise_id for item in items}
    exercises = {
        exercise.id: exercise
        for exercise in session.scalars(
            select(Exercise).where(Exercise.id.in_(exercise_ids)).with_for_update(read=True)
        )
    }
    for index, item in enumerate(items):
        exercise = exercises.get(item.exercise_id)
        if exercise is None:
            errors.append(
                _error(
                    index, "exercise_id", UNKNOWN_EXERCISE, "exercise not found", item.exercise_id
                )
            )
        elif item.deleted_at is None:
            # Inactive exercises are accepted: a set logged offline must not be lost because
            # the exercise was deactivated in the meantime.
            # A tombstone skips the load rule (slice 005, D5): a deleted set counts in no metric
            # (RF-D4), so its load need not be valid for the current profile, and a set whose
            # edit was refused can still be deleted. A newer version without deleted_at
            # (a restore) goes through every rule again.
            code = load_error(exercise.load_type, item.weight_kg, user.weight_kg)  # type: ignore[arg-type]
            if code is not None:
                errors.append(
                    _error(
                        index, "weight_kg", code, _LOAD_ERROR_MESSAGES[code], float(item.weight_kg)
                    )
                )
        for field in _DATE_FIELDS:
            value: datetime | None = getattr(item, field, None)
            if value is None:
                continue
            code = datetime_error(field, value, now)
            if code is not None:
                kind = code.removeprefix(f"{field}_")
                message = _DATE_MESSAGES[kind].format(field=field)
                errors.append(_error(index, field, code, message, value.isoformat()))
    return errors


def sync_sets(session: Session, user: User, items: Sequence[SetItem]) -> list[SyncItemOutcome]:
    """Upsert the sets of a push batch by last-write-wins (ADR-0006), all or nothing.

    Idempotent by client_id. A set that does not exist yet is created; an existing one is
    replaced only if the item's updated_at is newer ("applied"), otherwise it is left as it is
    ("ignored"). deleted_at travels like any other field: a newer version with it is a
    tombstone, and a newer version without it restores the set. A tombstone is validated like
    any other item except for the load rule (slice 005, D5): the exercise must exist and the
    dates must be in range, but its weight need not be valid for the profile.
    Raises RequestValidationError (422) if any item is invalid and HTTPException (409) if a
    client_id belongs to another user; nothing is written in either case.
    """
    # Pushes of the same user run one after the other, and each write is stamped with
    # clock_timestamp() after this lock. So a push that commits later always has a larger
    # server_updated_at than every push before it, and the pull cursor (ordered by it) never
    # moves past a set that is still uncommitted.
    session.execute(select(User.id).where(User.id == user.id).with_for_update())
    now = datetime.now(UTC)
    errors = _validate(session, user, items, now)
    if errors:
        session.rollback()
        raise RequestValidationError(errors)

    outcomes: list[SyncItemOutcome] = []
    for item in items:
        values = {
            "exercise_id": item.exercise_id,
            "weight_kg": item.weight_kg,
            "reps": item.reps,
            "is_warmup": item.is_warmup,
            "notes": item.notes,
            "performed_at": item.performed_at,
            "updated_at": item.updated_at,
            "deleted_at": item.deleted_at,
        }
        statement = insert(WorkoutSet).values(
            client_id=item.client_id,
            user_id=user.id,
            server_updated_at=func.clock_timestamp(),
            **values,
        )
        # Safe with concurrent retries too: the unique index decides, not a prior SELECT.
        written = session.execute(
            statement.on_conflict_do_update(
                index_elements=[WorkoutSet.client_id],
                set_={
                    **{name: statement.excluded[name] for name in values},
                    "server_updated_at": func.clock_timestamp(),
                },
                # Equal updated_at is "ignored": a retry of the same version changes nothing.
                where=(WorkoutSet.user_id == statement.excluded.user_id)
                & (WorkoutSet.updated_at < statement.excluded.updated_at),
            ).returning(WorkoutSet.id)
        ).scalar_one_or_none()
        if written is not None:
            outcomes.append(SyncItemOutcome(item.client_id, "applied"))
            continue
        owner = session.scalar(
            select(WorkoutSet.user_id).where(WorkoutSet.client_id == item.client_id)
        )
        if owner != user.id:
            # A UUID collision with another user's set: never overwrite or reveal it.
            session.rollback()
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=CLIENT_ID_CONFLICT)
        outcomes.append(SyncItemOutcome(item.client_id, "ignored"))
    session.commit()
    return outcomes


def day_bounds(day: date, timezone: str) -> tuple[datetime, datetime]:
    """[local midnight of day, local midnight of the next day), in UTC.

    Built with zoneinfo, so days of 23 or 25 hours (DST changes) are handled.
    """
    zone = ZoneInfo(timezone)
    start = datetime.combine(day, time.min, tzinfo=zone)
    end = datetime.combine(day + timedelta(days=1), time.min, tzinfo=zone)
    return start.astimezone(UTC), end.astimezone(UTC)


def today(timezone: str, now: datetime | None = None) -> date:
    return (now or datetime.now(UTC)).astimezone(ZoneInfo(timezone)).date()


def list_day_sets(session: Session, user: User, day: date) -> list[WorkoutSet]:
    """The user's non-deleted sets of `day` in the profile time zone, in chronological order."""
    start, end = day_bounds(day, user.timezone)
    return list(
        session.scalars(
            select(WorkoutSet)
            .options(joinedload(WorkoutSet.exercise))
            .where(
                WorkoutSet.user_id == user.id,
                WorkoutSet.deleted_at.is_(None),
                WorkoutSet.performed_at >= start,
                WorkoutSet.performed_at < end,
            )
            .order_by(WorkoutSet.performed_at, WorkoutSet.id)
        )
    )


def list_changes(
    session: Session, user: User, after: Cursor | None, limit: int
) -> tuple[list[WorkoutSet], bool]:
    """The user's sets written after `after`, in (server_updated_at, id) order (ADR-0006).

    Includes deleted sets (tombstones) and sets of inactive exercises. Returns at most
    `limit` sets and whether there are more.
    """
    query = (
        select(WorkoutSet)
        .options(joinedload(WorkoutSet.exercise))
        .where(WorkoutSet.user_id == user.id)
        .order_by(WorkoutSet.server_updated_at, WorkoutSet.id)
        .limit(limit + 1)
    )
    if after is not None:
        query = query.where(
            tuple_(WorkoutSet.server_updated_at, WorkoutSet.id)
            > tuple_(literal(after.server_updated_at), literal(after.id))
        )
    rows = list(session.scalars(query))
    return rows[:limit], len(rows) > limit
