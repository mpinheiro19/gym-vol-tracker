"""exercise catalog

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-20 18:31:31.936654

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MUSCLE_GROUPS = [
    ("chest", "Peito"),
    ("back", "Costas / dorsais"),
    ("front_side_delts", "Deltoide anterior + lateral"),
    ("rear_delts", "Deltoide posterior"),
    ("biceps", "Bíceps"),
    ("triceps", "Tríceps"),
    ("forearms", "Antebraço"),
    ("quads", "Quadríceps"),
    ("hamstrings", "Posteriores de coxa"),
    ("glutes", "Glúteos"),
    ("adductors", "Adutores"),
    ("calves", "Panturrilhas"),
    ("abs", "Abdômen"),
]


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "exercises",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("slug", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("load_type", sa.String(length=16), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "load_type IN ('external', 'bodyweight')", name="ck_exercises_load_type"
        ),
        sa.CheckConstraint("slug ~ '^[a-z][a-z0-9_]*$'", name="ck_exercises_slug_format"),
        sa.CheckConstraint("char_length(btrim(name)) > 0", name="ck_exercises_name_not_blank"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index(
        "uq_exercises_name_lower", "exercises", [sa.literal_column("lower(name)")], unique=True
    )
    muscle_groups = op.create_table(
        "muscle_groups",
        sa.Column("id", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("slug", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    # ADR-0001, in the ADR's order. Literal on purpose: the migration must not depend on app code.
    op.bulk_insert(muscle_groups, [{"slug": slug, "name": name} for slug, name in MUSCLE_GROUPS])
    op.create_table(
        "exercise_muscles",
        sa.Column("exercise_id", sa.BigInteger(), nullable=False),
        sa.Column("muscle_group_id", sa.Integer(), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("contribution", sa.Numeric(precision=3, scale=2), nullable=False),
        sa.CheckConstraint(
            "role <> 'primary' OR contribution = 1", name="ck_exercise_muscles_primary_full"
        ),
        sa.CheckConstraint("role IN ('primary', 'secondary')", name="ck_exercise_muscles_role"),
        sa.CheckConstraint(
            "contribution > 0 AND contribution <= 1", name="ck_exercise_muscles_contribution"
        ),
        sa.ForeignKeyConstraint(["exercise_id"], ["exercises.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["muscle_group_id"], ["muscle_groups.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("exercise_id", "muscle_group_id"),
    )
    op.create_index(
        "uq_exercise_muscles_one_primary",
        "exercise_muscles",
        ["exercise_id"],
        unique=True,
        postgresql_where=sa.text("role = 'primary'"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        "uq_exercise_muscles_one_primary",
        table_name="exercise_muscles",
        postgresql_where=sa.text("role = 'primary'"),
    )
    op.drop_table("exercise_muscles")
    op.drop_table("muscle_groups")
    op.drop_index("uq_exercises_name_lower", table_name="exercises")
    op.drop_table("exercises")
