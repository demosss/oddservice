import shutil

from fastapi import APIRouter, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.core.roles import EDIT_ROLES, MANAGE_ROLES
from app.db.models import (
    AuditLog,
    Checklist,
    ChecklistItem,
    Classification,
    ClassificationVersion,
    DocumentAnalysisRun,
    DoubleCodingEntry,
    ExpertRound,
    ExpertScore,
    HazardousCondition,
    NormativeDocument,
    NormativeGap,
    NormativeGroup,
    NormativeRequirement,
    NormativeStatement,
    Parameter,
    Project,
    ProjectMember,
    StageFeedback,
    StageProgress,
    Stakeholder,
    TransportProfile,
    User,
)
from app.schemas.project import (
    MemberAdd,
    MemberOut,
    MemberUpdate,
    ProjectCreate,
    ProjectDetailOut,
    ProjectOut,
    ProjectSettingsOut,
    ProjectTermsOut,
    ProjectUpdate,
)
from app.services.audit import write_audit
from app.services.document_parser import storage_root
from app.services.project_settings import (
    SettingsValidationError,
    merge_settings,
    validate_settings,
)

router = APIRouter(prefix="/projects", tags=["projects"])

TERM_OVERRIDE_MAX_LENGTH = 200


def _validate_terminology_overrides(value: object) -> dict[str, str]:
    """Проверяет переопределения терминов: только строковые значения до 200 символов."""
    if not isinstance(value, dict):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Переопределения терминов должны быть объектом JSON",
        )
    overrides: dict[str, str] = {}
    for key, item in value.items():
        if not isinstance(item, str):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Значение термина «{key}» должно быть строкой",
            )
        if len(item) > TERM_OVERRIDE_MAX_LENGTH:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Значение термина «{key}» не должно превышать "
                    f"{TERM_OVERRIDE_MAX_LENGTH} символов"
                ),
            )
        overrides[str(key)] = item
    return overrides


def _validate_project_settings(value: object) -> dict:
    try:
        return validate_settings(value)
    except SettingsValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc


def _project_out(project: Project, role: str) -> ProjectOut:
    return ProjectOut(
        id=project.id,
        name=project.name,
        description=project.description,
        transport_profile_id=project.transport_profile_id,
        transport_profile_code=project.transport_profile.code,
        transport_profile_name=project.transport_profile.name,
        owner_id=project.owner_id,
        role=role,
        status=project.status,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def _member_out(member: ProjectMember) -> MemberOut:
    return MemberOut(
        id=member.id,
        user_id=member.user_id,
        email=member.user.email,
        full_name=member.user.full_name,
        role=member.role,
    )


def _project_detail(db: Session, project: Project, role: str) -> ProjectDetailOut:
    members = (
        db.query(ProjectMember)
        .filter(ProjectMember.project_id == project.id)
        .order_by(ProjectMember.id)
        .all()
    )
    base = _project_out(project, role)
    return ProjectDetailOut(
        **base.model_dump(),
        terminology_overrides=project.terminology_overrides or {},
        settings=project.settings or {},
        members=[_member_out(m) for m in members],
    )




def _delete_project_relations(db: Session, project_id: int) -> None:
    """Удаляет все связанные с проектом записи в безопасном порядке."""
    classification_ids = [
        row[0]
        for row in db.query(Classification.id)
        .filter(Classification.project_id == project_id)
        .all()
    ]
    if classification_ids:
        checklist_ids = [
            row[0]
            for row in db.query(Checklist.id)
            .filter(Checklist.classification_id.in_(classification_ids))
            .all()
        ]
        if checklist_ids:
            db.query(ChecklistItem).filter(
                ChecklistItem.checklist_id.in_(checklist_ids)
            ).delete(synchronize_session=False)
        db.query(Checklist).filter(
            Checklist.classification_id.in_(classification_ids)
        ).delete(synchronize_session=False)
        round_ids = [
            row[0]
            for row in db.query(ExpertRound.id)
            .filter(ExpertRound.classification_id.in_(classification_ids))
            .all()
        ]
        if round_ids:
            db.query(ExpertScore).filter(
                ExpertScore.round_id.in_(round_ids)
            ).delete(synchronize_session=False)
        db.query(ExpertRound).filter(
            ExpertRound.classification_id.in_(classification_ids)
        ).delete(synchronize_session=False)
        db.query(HazardousCondition).filter(
            HazardousCondition.classification_id.in_(classification_ids)
        ).delete(synchronize_session=False)
        db.query(Parameter).filter(
            Parameter.classification_id.in_(classification_ids)
        ).update({Parameter.parent_id: None}, synchronize_session=False)
        db.query(Parameter).filter(
            Parameter.classification_id.in_(classification_ids)
        ).delete(synchronize_session=False)
        db.query(ClassificationVersion).filter(
            ClassificationVersion.classification_id.in_(classification_ids)
        ).delete(synchronize_session=False)
    db.query(Classification).filter(Classification.project_id == project_id).update(
        {Classification.parent_classification_id: None}, synchronize_session=False
    )
    db.query(Classification).filter(Classification.project_id == project_id).delete(
        synchronize_session=False
    )
    db.query(DocumentAnalysisRun).filter(
        DocumentAnalysisRun.project_id == project_id
    ).delete(synchronize_session=False)
    db.query(DoubleCodingEntry).filter(
        DoubleCodingEntry.project_id == project_id
    ).delete(synchronize_session=False)
    db.query(NormativeStatement).filter(
        NormativeStatement.project_id == project_id
    ).delete(synchronize_session=False)
    db.query(NormativeGap).filter(NormativeGap.project_id == project_id).delete(
        synchronize_session=False
    )
    db.query(NormativeRequirement).filter(
        NormativeRequirement.project_id == project_id
    ).delete(synchronize_session=False)
    db.query(NormativeDocument).filter(
        NormativeDocument.project_id == project_id
    ).delete(synchronize_session=False)
    db.query(NormativeGroup).filter(NormativeGroup.project_id == project_id).delete(
        synchronize_session=False
    )
    db.query(Stakeholder).filter(Stakeholder.project_id == project_id).delete(
        synchronize_session=False
    )
    db.query(StageFeedback).filter(StageFeedback.project_id == project_id).delete(
        synchronize_session=False
    )
    db.query(StageProgress).filter(StageProgress.project_id == project_id).delete(
        synchronize_session=False
    )
    db.query(AuditLog).filter(AuditLog.project_id == project_id).delete(
        synchronize_session=False
    )
    db.query(ProjectMember).filter(ProjectMember.project_id == project_id).delete(
        synchronize_session=False
    )


@router.get("", response_model=list[ProjectOut])
def list_projects(db: DbSession, user: CurrentUser) -> list[ProjectOut]:
    if user.global_role == "admin":
        projects = db.query(Project).order_by(Project.updated_at.desc()).all()
        return [_project_out(project, "owner") for project in projects]
    rows = (
        db.query(Project, ProjectMember.role)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .filter(ProjectMember.user_id == user.id)
        .order_by(Project.updated_at.desc())
        .all()
    )
    return [_project_out(project, role) for project, role in rows]


@router.post("", response_model=ProjectDetailOut, status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, db: DbSession, user: CurrentUser) -> ProjectDetailOut:
    profile = db.get(TransportProfile, payload.transport_profile_id)
    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Профиль вида транспорта не найден"
        )
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Укажите название проекта")
    project = Project(
        name=name,
        description=payload.description.strip(),
        transport_profile_id=profile.id,
        owner_id=user.id,
    )
    db.add(project)
    db.flush()
    db.add(ProjectMember(project_id=project.id, user_id=user.id, role="owner"))
    write_audit(
        db,
        entity_type="project",
        entity_id=str(project.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"name": project.name, "transport_profile_id": profile.id},
    )
    db.commit()
    db.refresh(project)
    return _project_detail(db, project, "owner")


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: int, db: DbSession, user: CurrentUser) -> None:
    if user.global_role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Удалять проекты может только администратор",
        )
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Проект не найден"
        )
    project_name = project.name
    _delete_project_relations(db, project_id)
    db.delete(project)
    write_audit(
        db,
        entity_type="project",
        entity_id=str(project_id),
        action="delete",
        user_id=user.id,
        payload={"name": project_name},
    )
    db.commit()
    project_dir = storage_root() / f"project_{project_id}"
    shutil.rmtree(project_dir, ignore_errors=True)


@router.get("/{project_id}", response_model=ProjectDetailOut)
def get_project(project_id: int, db: DbSession, user: CurrentUser) -> ProjectDetailOut:
    project, role = get_project_access(db, project_id, user)
    return _project_detail(db, project, role)


@router.patch("/{project_id}", response_model=ProjectDetailOut)
def update_project(
    project_id: int, payload: ProjectUpdate, db: DbSession, user: CurrentUser
) -> ProjectDetailOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, "Изменять проект могут владелец и руководитель")
    data = payload.model_dump(exclude_unset=True)
    fields: list[str] = []
    for field in ("name", "description", "terminology_overrides", "settings"):
        if field not in data or data[field] is None:
            continue
        value = data[field]
        if field == "name":
            value = value.strip()
            if not value:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Укажите название проекта"
                )
        elif field == "description":
            value = value.strip()
        elif field == "terminology_overrides":
            value = _validate_terminology_overrides(value)
        elif field == "settings":
            value = _validate_project_settings(value)
        setattr(project, field, value)
        fields.append(field)
    write_audit(
        db,
        entity_type="project",
        entity_id=str(project.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"fields": fields},
    )
    db.commit()
    db.refresh(project)
    return _project_detail(db, project, role)


@router.get("/{project_id}/terms", response_model=ProjectTermsOut)
def get_project_terms(project_id: int, db: DbSession, user: CurrentUser) -> ProjectTermsOut:
    project, _ = get_project_access(db, project_id, user)
    profile_terms = (project.transport_profile.config or {}).get("terms") or {}
    return ProjectTermsOut(
        terms={**profile_terms, **(project.terminology_overrides or {})}
    )


@router.get("/{project_id}/settings", response_model=ProjectSettingsOut)
def get_project_settings(project_id: int, db: DbSession, user: CurrentUser) -> ProjectSettingsOut:
    project, _ = get_project_access(db, project_id, user)
    config = project.transport_profile.config or {}
    defaults = config.get("defaults") or {}
    return ProjectSettingsOut(
        defaults=defaults,
        effective=merge_settings(config, project.settings),
    )


@router.get("/{project_id}/members", response_model=list[MemberOut])
def list_members(project_id: int, db: DbSession, user: CurrentUser) -> list[MemberOut]:
    get_project_access(db, project_id, user)
    members = (
        db.query(ProjectMember)
        .filter(ProjectMember.project_id == project_id)
        .order_by(ProjectMember.id)
        .all()
    )
    return [_member_out(member) for member in members]


@router.post("/{project_id}/members", response_model=MemberOut, status_code=status.HTTP_201_CREATED)
def add_member(
    project_id: int, payload: MemberAdd, db: DbSession, user: CurrentUser
) -> MemberOut:
    _, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, "Управлять участниками могут владелец и руководитель")
    target: User | None = db.query(User).filter(User.email == payload.email.lower()).first()
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Пользователь с таким email не найден"
        )
    existing = (
        db.query(ProjectMember)
        .filter(ProjectMember.project_id == project_id, ProjectMember.user_id == target.id)
        .first()
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Пользователь уже участвует в проекте"
        )
    member = ProjectMember(project_id=project_id, user_id=target.id, role=payload.role)
    db.add(member)
    db.flush()
    write_audit(
        db,
        entity_type="project_member",
        entity_id=str(member.id),
        action="add",
        user_id=user.id,
        project_id=project_id,
        payload={"email": target.email, "role": payload.role},
    )
    db.commit()
    db.refresh(member)
    return _member_out(member)


@router.patch("/{project_id}/members/{member_id}", response_model=MemberOut)
def update_member(
    project_id: int, member_id: int, payload: MemberUpdate, db: DbSession, user: CurrentUser
) -> MemberOut:
    _, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, "Управлять участниками могут владелец и руководитель")
    member = db.get(ProjectMember, member_id)
    if member is None or member.project_id != project_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Участник не найден")
    if member.role == "owner":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Нельзя изменить роль владельца проекта"
        )
    member.role = payload.role
    write_audit(
        db,
        entity_type="project_member",
        entity_id=str(member.id),
        action="update",
        user_id=user.id,
        project_id=project_id,
        payload={"role": payload.role},
    )
    db.commit()
    db.refresh(member)
    return _member_out(member)


@router.delete("/{project_id}/members/{member_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(project_id: int, member_id: int, db: DbSession, user: CurrentUser) -> None:
    _, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, "Управлять участниками могут владелец и руководитель")
    member = db.get(ProjectMember, member_id)
    if member is None or member.project_id != project_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Участник не найден")
    if member.role == "owner":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Нельзя удалить владельца проекта"
        )
    write_audit(
        db,
        entity_type="project_member",
        entity_id=str(member.id),
        action="remove",
        user_id=user.id,
        project_id=project_id,
        payload={"email": member.user.email},
    )
    db.delete(member)
    db.commit()


__all__ = ["router", "EDIT_ROLES"]
