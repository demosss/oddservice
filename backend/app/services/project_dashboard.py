from datetime import datetime
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.roles import ROLE_LABELS
from app.db.models import (
    Classification,
    Parameter,
    Project,
    ProjectMember,
    Specification,
    StageExpertReview,
    StageFeedback,
    StageProgress,
)

STAGE_DEFINITIONS: list[tuple[int, str, str]] = [
    (1, "Классификация параметров ОЭП", "Параметры и паспорта"),
    (2, "Нормативные ограничения", "Корпус и требования"),
    (3, "Декомпозиция эксплуатации", "Маршрут и фазы"),
    (4, "Декомпозиция систем и распределение функций", "Функции и ФО₀"),
    (5, "Граничные условия параметров", "Критерии и границы"),
    (6, "Деградация и отказы", "СОЭП и резерв"),
    (7, "Композиция ПУЭ и передача управления", "ПУЭ и автомат"),
    (8, "Представление ПУЭ и мониторинг ОЭП", "Спецификация и монитор"),
    (9, "Верификация и валидация", "Сценарии и испытания"),
    (10, "Аргументация безопасности и одобрение", "Аргумент и одобрение"),
]


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def _criteria_items(criteria: Any) -> list[dict[str, Any]] | None:
    """Извлекает список критериев из сохранённого значения stage_progress.criteria."""
    if isinstance(criteria, dict):
        criteria = criteria.get("criteria")
    if not isinstance(criteria, list):
        return None
    return [item for item in criteria if isinstance(item, dict)]


def stage_titles() -> dict[int, str]:
    return {number: title for number, title, _ in STAGE_DEFINITIONS}


def build_stages_progress(db: Session, project_id: int) -> list[dict[str, Any]]:
    """Возвращает статусы всех этапов 1–10 для проекта."""
    progress_rows = (
        db.query(StageProgress).filter(StageProgress.project_id == project_id).all()
    )
    progress_by_stage = {row.stage: row for row in progress_rows}
    stages: list[dict[str, Any]] = []
    for number, title, short in STAGE_DEFINITIONS:
        progress = progress_by_stage.get(str(number))
        status = progress.status if progress is not None else "draft"
        passed_criteria: int | None = None
        total_criteria: int | None = None
        approved_at: datetime | None = None
        if progress is not None and status == "approved":
            items = _criteria_items(progress.criteria)
            if items is not None:
                passed_criteria = sum(1 for item in items if item.get("passed"))
                total_criteria = len(items)
            approved_at = progress.approved_at
        stages.append(
            {
                "stage": number,
                "title": title,
                "short": short,
                "status": status,
                "passed_criteria": passed_criteria,
                "total_criteria": total_criteria,
                "approved_at": _iso(approved_at),
            }
        )
    return stages


def build_dashboard(db: Session, project: Project, role: str) -> dict[str, Any]:
    """Собирает данные дашборда проекта: прогресс этапов, классификацию, счётчики."""
    stages = build_stages_progress(db, project.id)
    next_step: dict[str, Any] | None = None
    for item in stages:
        if item["status"] != "approved":
            next_step = {
                "stage": item["stage"],
                "title": item["title"],
                "route": f"/projects/{project.id}/stages/{item['stage']}",
            }
            break

    classifications = (
        db.query(Classification)
        .filter(Classification.project_id == project.id)
        .order_by(Classification.updated_at.desc(), Classification.id.desc())
        .all()
    )
    active = classifications[0] if classifications else None
    parameters_count = 0
    significant_count = 0
    if active is not None:
        parameters = (
            db.query(Parameter).filter(Parameter.classification_id == active.id).all()
        )
        from app.services.stage4_expert import significant_parameter_codes

        parameters_count = len(parameters)
        significant_count = len(significant_parameter_codes(db, project.id))

    open_feedback = (
        db.query(func.count(StageFeedback.id))
        .filter(
            StageFeedback.project_id == project.id,
            StageFeedback.status == "open",
        )
        .scalar()
        or 0
    )
    open_expert_reviews = (
        db.query(func.count(StageExpertReview.id))
        .filter(
            StageExpertReview.project_id == project.id,
            StageExpertReview.status == "open",
        )
        .scalar()
        or 0
    )
    pending_specifications = (
        db.query(func.count(Specification.id))
        .filter(
            Specification.project_id == project.id,
            Specification.status == "pending_approval",
        )
        .scalar()
        or 0
    )
    members_count = (
        db.query(func.count(ProjectMember.id))
        .filter(ProjectMember.project_id == project.id)
        .scalar()
        or 0
    )

    return {
        "project": {
            "id": project.id,
            "name": project.name,
            "description": project.description,
            "status": project.status,
            "transport_profile_id": project.transport_profile_id,
            "transport_profile_code": project.transport_profile.code,
            "transport_profile_name": project.transport_profile.name,
            "owner_id": project.owner_id,
            "owner_name": project.owner.full_name if project.owner is not None else None,
            "role": role,
            "role_label": ROLE_LABELS.get(role, role),
            "members_count": members_count,
            "created_at": _iso(project.created_at),
            "updated_at": _iso(project.updated_at),
        },
        "stages": stages,
        "classification": {
            "count": len(classifications),
            "active": (
                {
                    "id": active.id,
                    "name": active.name,
                    "version": active.version,
                    "status": active.status,
                    "parameters_count": parameters_count,
                    "significant_count": significant_count,
                }
                if active is not None
                else None
            ),
        },
        "open_feedback": open_feedback,
        "open_expert_reviews": open_expert_reviews,
        "pending_specifications": pending_specifications,
        "next_step": next_step,
    }


__all__ = ["STAGE_DEFINITIONS", "build_dashboard", "stage_titles"]
