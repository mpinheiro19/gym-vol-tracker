"""Exercise catalog, read-only: it changes only through the seed (ADR-0017)."""

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from gymvol.api.deps import DbSession
from gymvol.api.errors import error_responses
from gymvol.catalog.rules import Contribution, LoadType, MuscleRole
from gymvol.models import Exercise as ExerciseRow
from gymvol.models import ExerciseMuscle as ExerciseMuscleRow

# Mounted under the protected router (gymvol.api.routing). Global catalog: no user filter.
router = APIRouter(prefix="/exercises", tags=["catalog"])


class ExerciseMuscle(BaseModel):
    slug: str
    name: str
    role: MuscleRole
    contribution: Contribution


class Exercise(BaseModel):
    id: int
    slug: str
    name: str
    load_type: LoadType
    is_active: bool
    # Primary first, then the secondaries in the order of ADR-0001.
    muscles: list[ExerciseMuscle]


def _muscle_order(row: ExerciseMuscleRow) -> tuple[bool, int]:
    return (row.role != "primary", row.muscle_group_id)


def _exercise(row: ExerciseRow) -> Exercise:
    return Exercise(
        id=row.id,
        slug=row.slug,
        name=row.name,
        load_type=row.load_type,
        is_active=row.is_active,
        muscles=[
            ExerciseMuscle(
                slug=muscle.muscle_group.slug,
                name=muscle.muscle_group.name,
                role=muscle.role,
                contribution=muscle.contribution,
            )
            for muscle in sorted(row.muscles, key=_muscle_order)
        ],
    )


@router.get(
    "",
    operation_id="listExercises",
    response_model=list[Exercise],
    responses=error_responses(401),
)
def list_exercises(session: DbSession) -> list[Exercise]:
    """Every exercise, active or not: past sets keep pointing at deactivated ones."""
    rows = session.scalars(
        select(ExerciseRow)
        .options(selectinload(ExerciseRow.muscles).selectinload(ExerciseMuscleRow.muscle_group))
        .order_by(ExerciseRow.id)
    )
    return [_exercise(row) for row in rows]
