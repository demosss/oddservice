import json
from datetime import date, datetime, time
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import (
    AuditLog,
    ChangeLogEntry,
    ChangeRecord,
    Classification,
    ClassificationVersion,
    Specification,
    User,
)


def _iso(value: date | datetime | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    return datetime.combine(value, time.min).isoformat()


def _users(db: Session, user_ids: set[int]) -> dict[int, User]:
    if not user_ids:
        return {}
    return {row.id: row for row in db.query(User).filter(User.id.in_(user_ids)).all()}


def _user_label(user: User | None) -> str | None:
    if user is None:
        return None
    return user.full_name or user.email


def build_changelog(db: Session, project_id: int) -> list[dict[str, Any]]:
    """Объединяет audit_log и доменные журналы проекта, сортирует по дате убывания."""
    entries: list[tuple[tuple[datetime, int, int], dict[str, Any]]] = []

    audits = (
        db.query(AuditLog)
        .filter(AuditLog.project_id == project_id)
        .order_by(AuditLog.id)
        .all()
    )
    users = _users(db, {row.user_id for row in audits if row.user_id is not None})
    for row in audits:
        payload = row.payload if isinstance(row.payload, dict) else {}
        description = (
            json.dumps(payload, ensure_ascii=False, sort_keys=True) if payload else ""
        )
        entries.append(
            (
                (row.created_at or datetime.min, 0, row.id),
                {
                    "source": "audit",
                    "version": None,
                    "title": f"{row.entity_type}: {row.action}",
                    "description": description,
                    "date": _iso(row.created_at),
                    "user": _user_label(users.get(row.user_id))
                    if row.user_id is not None
                    else None,
                },
            )
        )

    version_rows = (
        db.query(ClassificationVersion, Classification)
        .join(Classification, ClassificationVersion.classification_id == Classification.id)
        .filter(Classification.project_id == project_id)
        .order_by(ClassificationVersion.id)
        .all()
    )
    version_users = _users(
        db,
        {row.approved_by_id for row, _ in version_rows if row.approved_by_id is not None},
    )
    for row, classification in version_rows:
        entries.append(
            (
                (row.created_at or datetime.min, 1, row.id),
                {
                    "source": "classification_version",
                    "version": row.version,
                    "title": f"Классификация «{classification.name}»",
                    "description": row.change_note or row.change_reason or row.basis,
                    "date": _iso(row.created_at),
                    "user": _user_label(version_users.get(row.approved_by_id))
                    if row.approved_by_id is not None
                    else None,
                },
            )
        )

    specifications = (
        db.query(Specification)
        .filter(Specification.project_id == project_id)
        .order_by(Specification.id)
        .all()
    )
    spec_users = _users(
        db, {row.created_by_id for row in specifications if row.created_by_id is not None}
    )
    for spec in specifications:
        entries.append(
            (
                (spec.created_at or datetime.min, 2, spec.id),
                {
                    "source": "specification",
                    "version": spec.version,
                    "title": f"Спецификация версии {spec.version}",
                    "description": spec.change_note or spec.status,
                    "date": _iso(spec.created_at),
                    "user": _user_label(spec_users.get(spec.created_by_id))
                    if spec.created_by_id is not None
                    else None,
                },
            )
        )

    change_logs = (
        db.query(ChangeLogEntry)
        .filter(ChangeLogEntry.project_id == project_id)
        .order_by(ChangeLogEntry.id)
        .all()
    )
    for entry in change_logs:
        entry_date: date | None = entry.entry_date
        if entry_date is not None:
            sort_date = datetime.combine(entry_date, time.min)
        else:
            sort_date = datetime.min
        entries.append(
            (
                (sort_date, 3, entry.id),
                {
                    "source": "change_log_entry",
                    "version": entry.new_version or None,
                    "title": f"Изменение, итерация {entry.iteration}",
                    "description": entry.change_description or entry.cause,
                    "date": _iso(entry_date),
                    "user": None,
                },
            )
        )

    change_records = (
        db.query(ChangeRecord)
        .filter(ChangeRecord.project_id == project_id)
        .order_by(ChangeRecord.id)
        .all()
    )
    for record in change_records:
        entries.append(
            (
                (record.created_at or datetime.min, 4, record.id),
                {
                    "source": "change_record",
                    "version": record.version or None,
                    "title": f"Запись об изменении №{record.number}",
                    "description": record.changed_elements or record.notes,
                    "date": _iso(record.created_at),
                    "user": record.initiator or None,
                },
            )
        )

    entries.sort(key=lambda item: item[0], reverse=True)
    return [item for _, item in entries]


__all__ = ["build_changelog"]
