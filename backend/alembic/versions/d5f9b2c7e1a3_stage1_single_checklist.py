"""stage 1 single checklist default

Revision ID: d5f9b2c7e1a3
Revises: c4e8a1b6d9f2
Create Date: 2026-12-27 13:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d5f9b2c7e1a3"
down_revision: str | None = "c4e8a1b6d9f2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _replace_checklists_min(source: int, target: int) -> None:
    connection = op.get_bind()
    profiles = sa.table(
        "transport_profiles",
        sa.column("id", sa.Integer),
        sa.column("config", sa.JSON),
    )
    projects = sa.table(
        "projects",
        sa.column("id", sa.Integer),
        sa.column("settings", sa.JSON),
    )

    for row in connection.execute(sa.select(profiles.c.id, profiles.c.config)).mappings():
        config = row["config"]
        defaults = config.get("defaults") if isinstance(config, dict) else None
        if not isinstance(defaults, dict) or defaults.get("checklists_min") != source:
            continue
        updated = {**config, "defaults": {**defaults, "checklists_min": target}}
        connection.execute(
            profiles.update().where(profiles.c.id == row["id"]).values(config=updated)
        )

    for row in connection.execute(sa.select(projects.c.id, projects.c.settings)).mappings():
        settings = row["settings"]
        if not isinstance(settings, dict) or settings.get("checklists_min") != source:
            continue
        connection.execute(
            projects.update()
            .where(projects.c.id == row["id"])
            .values(settings={**settings, "checklists_min": target})
        )


def upgrade() -> None:
    _replace_checklists_min(2, 1)


def downgrade() -> None:
    _replace_checklists_min(1, 2)
