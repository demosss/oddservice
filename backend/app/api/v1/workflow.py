from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.core.roles import EDIT_ROLES
from app.db.models import BoundaryAttribute, BoundaryPair, Function, Project, SystemElement, TripPhase, User
from app.schemas.workflow import (
    WorkflowBoundaryPatch,
    WorkflowBoundaryRowOut,
    WorkflowBoundaryWorkspaceOut,
    WorkflowCriterionIn,
    WorkflowFunctionIn,
    WorkflowFunctionOut,
    WorkflowFunctionPatch,
    WorkflowPhaseIn,
    WorkflowPhaseOut,
    WorkflowPhasePatch,
    WorkflowSummaryOut,
    WorkflowSyncOut,
    WorkflowSystemIn,
    WorkflowSystemOut,
    WorkflowSystemPatch,
)
from app.services.audit import write_audit
from app.services.workflow import (
    WorkflowError,
    boundary_workspace,
    delete_function,
    delete_phase,
    delete_system,
    export_workflow,
    function_to_dict,
    list_functions,
    list_phases,
    list_systems,
    phase_to_dict,
    save_criterion,
    save_function,
    save_phase,
    save_system,
    sync_boundaries,
    system_to_dict,
    update_boundary,
    workflow_csv,
    workflow_summary,
)

router = APIRouter(prefix="/projects/{project_id}/workflow", tags=["workflow"])
EDIT_MESSAGE = "Изменять данные проекта могут владелец, руководитель и аналитик"


def _error(exc: WorkflowError) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail=". ".join(exc.errors),
    )


def _project(db: Session, project_id: int, user: User, edit: bool = False) -> Project:
    project, role = get_project_access(db, project_id, user)
    if edit:
        ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    return project


def _audit(
    db: Session,
    project_id: int,
    user_id: int,
    entity_type: str,
    entity_id: int | str,
    action: str,
) -> None:
    write_audit(
        db,
        project_id=project_id,
        user_id=user_id,
        entity_type=entity_type,
        entity_id=str(entity_id),
        action=action,
    )


@router.get("", response_model=WorkflowSummaryOut)
def get_workflow(project_id: int, db: DbSession, user: CurrentUser) -> dict:
    project = _project(db, project_id, user)
    return workflow_summary(db, project)


@router.get("/phases", response_model=list[WorkflowPhaseOut])
def get_phases(project_id: int, db: DbSession, user: CurrentUser) -> list[dict]:
    _project(db, project_id, user)
    return list_phases(db, project_id)


@router.post("/phases", response_model=WorkflowPhaseOut, status_code=status.HTTP_201_CREATED)
def create_phase(
    project_id: int, payload: WorkflowPhaseIn, db: DbSession, user: CurrentUser
) -> dict:
    project = _project(db, project_id, user, edit=True)
    try:
        phase = save_phase(db, project, payload.model_dump())
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_phase", phase.id, "create")
    db.commit()
    return phase_to_dict(phase)


@router.patch("/phases/{phase_id}", response_model=WorkflowPhaseOut)
def patch_phase(
    project_id: int,
    phase_id: int,
    payload: WorkflowPhasePatch,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    project = _project(db, project_id, user, edit=True)
    phase = db.get(TripPhase, phase_id)
    if phase is None or phase.project_id != project_id:
        raise HTTPException(status_code=404, detail="Фаза не найдена")
    data = {**phase_to_dict(phase), **payload.model_dump(exclude_unset=True)}
    try:
        phase = save_phase(db, project, data, phase)
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_phase", phase.id, "update")
    db.commit()
    return phase_to_dict(phase)


@router.delete("/phases/{phase_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_phase(project_id: int, phase_id: int, db: DbSession, user: CurrentUser) -> None:
    _project(db, project_id, user, edit=True)
    phase = db.get(TripPhase, phase_id)
    if phase is None or phase.project_id != project_id:
        raise HTTPException(status_code=404, detail="Фаза не найдена")
    delete_phase(db, phase)
    _audit(db, project_id, user.id, "workflow_phase", phase_id, "delete")
    db.commit()


@router.get("/systems", response_model=list[WorkflowSystemOut])
def get_systems(project_id: int, db: DbSession, user: CurrentUser) -> list[dict]:
    _project(db, project_id, user)
    return list_systems(db, project_id)


@router.post("/systems", response_model=WorkflowSystemOut, status_code=status.HTTP_201_CREATED)
def create_system(
    project_id: int, payload: WorkflowSystemIn, db: DbSession, user: CurrentUser
) -> dict:
    project = _project(db, project_id, user, edit=True)
    try:
        system = save_system(db, project, payload.model_dump())
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_system", system.id, "create")
    db.commit()
    return system_to_dict(system)


@router.patch("/systems/{system_id}", response_model=WorkflowSystemOut)
def patch_system(
    project_id: int,
    system_id: int,
    payload: WorkflowSystemPatch,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    project = _project(db, project_id, user, edit=True)
    system = db.get(SystemElement, system_id)
    if system is None or system.project_id != project_id:
        raise HTTPException(status_code=404, detail="Система не найдена")
    data = {**system_to_dict(system), **payload.model_dump(exclude_unset=True)}
    try:
        system = save_system(db, project, data, system)
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_system", system.id, "update")
    db.commit()
    return system_to_dict(system)


@router.delete("/systems/{system_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_system(project_id: int, system_id: int, db: DbSession, user: CurrentUser) -> None:
    _project(db, project_id, user, edit=True)
    system = db.get(SystemElement, system_id)
    if system is None or system.project_id != project_id:
        raise HTTPException(status_code=404, detail="Система не найдена")
    try:
        delete_system(db, system)
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_system", system_id, "delete")
    db.commit()


@router.get("/functions", response_model=list[WorkflowFunctionOut])
def get_functions(project_id: int, db: DbSession, user: CurrentUser) -> list[dict]:
    _project(db, project_id, user)
    return list_functions(db, project_id)


@router.post("/functions", response_model=WorkflowFunctionOut, status_code=status.HTTP_201_CREATED)
def create_function(
    project_id: int, payload: WorkflowFunctionIn, db: DbSession, user: CurrentUser
) -> dict:
    project = _project(db, project_id, user, edit=True)
    try:
        function = save_function(db, project, payload.model_dump())
        sync_boundaries(db, project)
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_function", function.id, "create")
    db.commit()
    return function_to_dict(db, function)


@router.patch("/functions/{function_id}", response_model=WorkflowFunctionOut)
def patch_function(
    project_id: int,
    function_id: int,
    payload: WorkflowFunctionPatch,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    project = _project(db, project_id, user, edit=True)
    function = db.get(Function, function_id)
    if function is None or function.project_id != project_id:
        raise HTTPException(status_code=404, detail="Функция не найдена")
    data = {**function_to_dict(db, function), **payload.model_dump(exclude_unset=True)}
    try:
        function = save_function(db, project, data, function)
        sync_boundaries(db, project)
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_function", function.id, "update")
    db.commit()
    return function_to_dict(db, function)


@router.delete("/functions/{function_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_function(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> None:
    _project(db, project_id, user, edit=True)
    function = db.get(Function, function_id)
    if function is None or function.project_id != project_id:
        raise HTTPException(status_code=404, detail="Функция не найдена")
    delete_function(db, function)
    _audit(db, project_id, user.id, "workflow_function", function_id, "delete")
    db.commit()


@router.post("/boundaries/sync", response_model=WorkflowSyncOut)
def synchronize_boundaries(project_id: int, db: DbSession, user: CurrentUser) -> dict[str, int]:
    project = _project(db, project_id, user, edit=True)
    result = sync_boundaries(db, project)
    _audit(db, project_id, user.id, "workflow_boundaries", "sync", "update")
    db.commit()
    return result


@router.get("/boundaries", response_model=WorkflowBoundaryWorkspaceOut)
def get_boundaries(project_id: int, db: DbSession, user: CurrentUser) -> dict:
    project = _project(db, project_id, user)
    return boundary_workspace(db, project)


def _boundary_for_project(
    db: Session, project_id: int, boundary_id: int, user: User, edit: bool = True
) -> tuple[Project, BoundaryAttribute]:
    project = _project(db, project_id, user, edit=edit)
    record = db.get(BoundaryAttribute, boundary_id)
    pair = db.get(BoundaryPair, record.pair_id) if record is not None else None
    if record is None or pair is None or pair.project_id != project_id:
        raise HTTPException(status_code=404, detail="Граница параметра не найдена")
    return project, record


def _row_response(project: Project, db: Session, boundary_id: int) -> dict:
    workspace = boundary_workspace(db, project)
    for pair in workspace["pairs"]:
        for row in pair["rows"]:
            if row["id"] == boundary_id:
                return row
    raise HTTPException(status_code=404, detail="Граница параметра не найдена")


@router.patch("/boundaries/{boundary_id}", response_model=WorkflowBoundaryRowOut)
def patch_boundary(
    project_id: int,
    boundary_id: int,
    payload: WorkflowBoundaryPatch,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    project, record = _boundary_for_project(db, project_id, boundary_id, user)
    try:
        update_boundary(db, record, payload.model_dump(exclude_unset=True))
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_boundary", boundary_id, "update")
    db.commit()
    return _row_response(project, db, boundary_id)


@router.put("/boundaries/{boundary_id}/criteria/{criterion}", response_model=WorkflowBoundaryRowOut)
def put_criterion(
    project_id: int,
    boundary_id: int,
    criterion: str,
    payload: WorkflowCriterionIn,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    project, record = _boundary_for_project(db, project_id, boundary_id, user)
    try:
        save_criterion(db, project, record, criterion, payload.model_dump())
    except WorkflowError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, "workflow_boundary", boundary_id, f"criterion_{criterion}")
    db.commit()
    return _row_response(project, db, boundary_id)


@router.get("/export")
def export_project_workflow(project_id: int, db: DbSession, user: CurrentUser) -> dict:
    project = _project(db, project_id, user)
    return export_workflow(db, project)


@router.get("/export/csv")
def export_project_workflow_csv(project_id: int, db: DbSession, user: CurrentUser) -> Response:
    project = _project(db, project_id, user)
    return Response(
        content=workflow_csv(db, project),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="project_{project_id}_boundaries.csv"'
        },
    )
