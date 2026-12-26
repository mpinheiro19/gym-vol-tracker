"""Deload weeks of a user (RF-D6, ADR-0019)."""

from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from gymvol.models import DeloadWeek, User


def deload_weeks(session: Session, user: User) -> set[date]:
    """Mondays of every week the user marked."""
    return set(session.scalars(select(DeloadWeek.week_start).where(DeloadWeek.user_id == user.id)))


def mark(session: Session, user: User, week_start: date) -> None:
    """Idempotent: marking a marked week changes nothing."""
    session.execute(
        insert(DeloadWeek).values(user_id=user.id, week_start=week_start).on_conflict_do_nothing()
    )
    session.commit()


def unmark(session: Session, user: User, week_start: date) -> None:
    """Idempotent: a week that is not marked stays that way."""
    session.execute(
        delete(DeloadWeek).where(DeloadWeek.user_id == user.id, DeloadWeek.week_start == week_start)
    )
    session.commit()
