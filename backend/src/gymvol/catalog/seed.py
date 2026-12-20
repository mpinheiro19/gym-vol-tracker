"""Apply the catalog seed file to the database: atomic, idempotent, never deletes (ADR-0017)."""

from dataclasses import dataclass

from sqlalchemy import Engine, select, text
from sqlalchemy.orm import Session, selectinload

from gymvol.catalog.seed_file import CatalogEntry, CatalogError, load_catalog
from gymvol.models import Exercise, ExerciseMuscle, MuscleGroup

# Arbitrary constant: two seeds running at once wait for each other instead of interleaving.
_SEED_LOCK_ID = 2_026_122_002


@dataclass(frozen=True)
class SeedResult:
    created: int
    updated: int
    unchanged: int


def _muscle_set(exercise: Exercise, slug_by_id: dict[int, str]) -> set[tuple[str, str, object]]:
    return {(slug_by_id[m.muscle_group_id], m.role, m.contribution) for m in exercise.muscles}


def _entry_muscle_set(entry: CatalogEntry) -> set[tuple[str, str, object]]:
    return {(m.slug, m.role, m.contribution) for m in entry.muscles}


def _rows(entry: CatalogEntry, id_by_slug: dict[str, int]) -> list[ExerciseMuscle]:
    return [
        ExerciseMuscle(muscle_group_id=id_by_slug[m.slug], role=m.role, contribution=m.contribution)
        for m in entry.muscles
    ]


def seed_catalog(engine: Engine, file_text: str) -> SeedResult:
    """Validate `file_text` against the database and apply it in a single transaction.

    Raises CatalogError (nothing written) if the file is invalid or if an exercise in the
    database is missing from the file: exercises are deactivated, never removed.
    """
    with Session(engine) as session, session.begin():
        session.execute(text("SELECT pg_advisory_xact_lock(:id)"), {"id": _SEED_LOCK_ID})
        groups = session.execute(select(MuscleGroup.id, MuscleGroup.slug)).all()
        id_by_slug = {slug: id_ for id_, slug in groups}
        slug_by_id = {id_: slug for id_, slug in groups}

        entries = load_catalog(file_text, set(id_by_slug))
        existing = {
            exercise.slug: exercise
            for exercise in session.scalars(
                select(Exercise).options(selectinload(Exercise.muscles))
            )
        }
        missing = sorted(set(existing) - {entry.slug for entry in entries})
        if missing:
            raise CatalogError(
                [
                    f"exercise '{slug}' exists in the database but not in the file;"
                    " mark it with active = false instead of removing it"
                    for slug in missing
                ]
            )

        created = updated = unchanged = 0
        for entry in entries:
            exercise = existing.get(entry.slug)
            if exercise is None:
                session.add(
                    Exercise(
                        slug=entry.slug,
                        name=entry.name,
                        load_type=entry.load_type,
                        is_active=entry.is_active,
                        muscles=_rows(entry, id_by_slug),
                    )
                )
                created += 1
                continue

            changed = False
            for field, value in (
                ("name", entry.name),
                ("load_type", entry.load_type),
                ("is_active", entry.is_active),
            ):
                if getattr(exercise, field) != value:
                    setattr(exercise, field, value)
                    changed = True
            if _muscle_set(exercise, slug_by_id) != _entry_muscle_set(entry):
                exercise.muscles.clear()
                # Delete the old rows before inserting the new ones (primary key and the
                # one-primary index would otherwise clash within the flush).
                session.flush()
                exercise.muscles.extend(_rows(entry, id_by_slug))
                changed = True
            if changed:
                updated += 1
            else:
                unchanged += 1
        session.flush()
    return SeedResult(created=created, updated=updated, unchanged=unchanged)
