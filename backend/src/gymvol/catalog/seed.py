"""Apply the catalog seed file to the database: atomic, idempotent, never deletes (ADR-0017)."""

from dataclasses import dataclass

from sqlalchemy import Engine, func, select, text
from sqlalchemy.orm import Session, selectinload

from gymvol.catalog.seed_file import CatalogEntry, CatalogError, load_catalog
from gymvol.models import Exercise, ExerciseMuscle, MuscleGroup, WorkoutSet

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


def _refuse_load_type_changes_with_sets(
    session: Session, existing: dict[str, Exercise], entries: list[CatalogEntry]
) -> None:
    """ADR-0002: weight_kg means different things per load_type, so an exercise with logged
    sets (deleted ones included: they keep the old meaning) cannot change it."""
    changing = {
        exercise.id: (exercise.slug, exercise.load_type, entry.load_type)
        for entry in entries
        if (exercise := existing.get(entry.slug)) is not None
        and exercise.load_type != entry.load_type
    }
    if not changing:
        return
    counts = session.execute(
        select(WorkoutSet.exercise_id, func.count())
        .where(WorkoutSet.exercise_id.in_(changing))
        .group_by(WorkoutSet.exercise_id)
    ).all()
    problems = [
        f"exercise '{changing[exercise_id][0]}': load_type cannot change from"
        f" '{changing[exercise_id][1]}' to '{changing[exercise_id][2]}' because it has"
        f" {count} logged set{'s' if count != 1 else ''} (ADR-0002)"
        for exercise_id, count in sorted(counts, key=lambda row: changing[row[0]][0])
    ]
    if problems:
        raise CatalogError(problems)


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
        # FOR UPDATE: a set being logged reads its exercise FOR SHARE (gymvol.sets.service), so
        # it either waits for this seed and validates against the new load_type, or this seed
        # waits for it and sees the set when counting below (READ COMMITTED).
        existing = {
            exercise.slug: exercise
            for exercise in session.scalars(
                select(Exercise)
                .options(selectinload(Exercise.muscles))
                .with_for_update(of=Exercise)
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

        _refuse_load_type_changes_with_sets(session, existing, entries)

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
