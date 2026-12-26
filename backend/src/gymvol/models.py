from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import CHAR
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from gymvol.db import Base

DEFAULT_TIMEZONE = "America/Sao_Paulo"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="ck_users_email_lowercase"),
        CheckConstraint("weight_kg > 0", name="ck_users_weight_positive"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    password_hash: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(String(100))
    # Range rules live in gymvol.profile_rules (Pydantic), so they can change without a migration.
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    height_cm: Mapped[Decimal | None] = mapped_column(Numeric(4, 1))
    birth_date: Mapped[date | None] = mapped_column(Date)
    timezone: Mapped[str] = mapped_column(String(64), server_default=DEFAULT_TIMEZONE)
    # Smallest change, in percent, that is a trend and not "stable" (ADR-0019).
    trend_threshold_percent: Mapped[int] = mapped_column(Integer, server_default=text("5"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class DeloadWeek(Base):
    """An ISO week the user marked as deload: left out of the trend window (RF-D6, ADR-0019)."""

    __tablename__ = "deload_weeks"
    __table_args__ = (
        CheckConstraint("extract(isodow FROM week_start) = 1", name="ck_deload_weeks_monday"),
    )

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # The Monday. A calendar date: changing the profile time zone does not move it.
    week_start: Mapped[date] = mapped_column(Date, primary_key=True)


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    # sha256 hex of the opaque token; the token itself is never stored.
    token_hash: Mapped[str] = mapped_column(CHAR(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# Exercise catalog (ADR-0001, ADR-0002, ADR-0017). Global: no user_id (RF-A1).


class MuscleGroup(Base):
    """The 13 fixed groups of ADR-0001, inserted by the migration."""

    __tablename__ = "muscle_groups"

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    slug: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(64))


class Exercise(Base):
    __tablename__ = "exercises"
    __table_args__ = (
        CheckConstraint("slug ~ '^[a-z][a-z0-9_]*$'", name="ck_exercises_slug_format"),
        CheckConstraint("char_length(btrim(name)) > 0", name="ck_exercises_name_not_blank"),
        CheckConstraint("load_type IN ('external', 'bodyweight')", name="ck_exercises_load_type"),
        Index("uq_exercises_name_lower", text("lower(name)"), unique=True),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    # Stable key used by the seed; never changes once seeded (ADR-0017).
    slug: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    # Defines what weight_kg means for the sets of this exercise (ADR-0002).
    load_type: Mapped[str] = mapped_column(String(16))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    muscles: Mapped[list["ExerciseMuscle"]] = relationship(
        back_populates="exercise", cascade="all, delete-orphan"
    )


class ExerciseMuscle(Base):
    __tablename__ = "exercise_muscles"
    __table_args__ = (
        CheckConstraint("role IN ('primary', 'secondary')", name="ck_exercise_muscles_role"),
        CheckConstraint(
            "contribution > 0 AND contribution <= 1", name="ck_exercise_muscles_contribution"
        ),
        CheckConstraint(
            "role <> 'primary' OR contribution = 1", name="ck_exercise_muscles_primary_full"
        ),
        # At most one primary per exercise; "at least one" is enforced by the seed.
        Index(
            "uq_exercise_muscles_one_primary",
            "exercise_id",
            unique=True,
            postgresql_where=text("role = 'primary'"),
        ),
    )

    exercise_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("exercises.id", ondelete="RESTRICT"), primary_key=True
    )
    muscle_group_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("muscle_groups.id", ondelete="RESTRICT"), primary_key=True
    )
    role: Mapped[str] = mapped_column(String(16))
    contribution: Mapped[Decimal] = mapped_column(Numeric(3, 2))

    exercise: Mapped[Exercise] = relationship(back_populates="muscles")
    muscle_group: Mapped[MuscleGroup] = relationship()


class WorkoutSet(Base):
    """A logged set (RF-B1). The meaning of weight_kg depends on exercises.load_type (ADR-0002).

    Sync control columns follow ADR-0006: client_id is generated on the device and makes the
    push idempotent; updated_at is the device clock; server_updated_at is assigned here.
    """

    __tablename__ = "workout_sets"
    __table_args__ = (
        CheckConstraint("reps >= 1", name="ck_workout_sets_reps_positive"),
        CheckConstraint("char_length(notes) <= 300", name="ck_workout_sets_notes_length"),
        Index("ix_workout_sets_user_performed_at", "user_id", "performed_at"),
        Index("ix_workout_sets_user_server_updated_at", "user_id", "server_updated_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    client_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), unique=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    exercise_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("exercises.id", ondelete="RESTRICT")
    )
    # No sign check here: the valid range depends on load_type and the profile weight (API).
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    # The upper bound lives in gymvol.sets.rules (Pydantic), so it can change without a migration.
    reps: Mapped[int] = mapped_column(Integer)
    is_warmup: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    notes: Mapped[str | None] = mapped_column(String(300))
    performed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    server_updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    exercise: Mapped[Exercise] = relationship()
