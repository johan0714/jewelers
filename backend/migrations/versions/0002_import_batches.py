"""Add import_batches table for idempotent Excel/CSV mass imports.

Revision ID: 0002_import_batches
Revises: 0001_initial_schema
Create Date: 2026-12-17
"""

from alembic import op
from app.models.entities import ImportBatch

revision = "0002_import_batches"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    ImportBatch.__table__.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    bind = op.get_bind()
    ImportBatch.__table__.drop(bind=bind, checkfirst=True)
