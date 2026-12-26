"""deload weeks and trend threshold

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-25 21:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0005"
down_revision: str | Sequence[str] | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "deload_weeks",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.CheckConstraint("extract(isodow FROM week_start) = 1", name="ck_deload_weeks_monday"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "week_start"),
    )
    op.add_column(
        "users",
        sa.Column(
            "trend_threshold_percent", sa.Integer(), server_default=sa.text("5"), nullable=False
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("users", "trend_threshold_percent")
    op.drop_table("deload_weeks")
