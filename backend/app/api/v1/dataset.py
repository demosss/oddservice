from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.core.roles import EDIT_ROLES
from app.db.models import DatasetObjectClass, DatasetSituation, Function, User
from app.schemas.dataset import (
    DatasetCalculateOut,
    DatasetGenerateOut,
    DatasetObjectClassIn,
    DatasetObjectClassOut,
    DatasetObjectClassPatch,
    DatasetRequirementOut,
    DatasetSituationOut,
    DatasetSituationPatch,
    DatasetSpecOut,
    DatasetSpecPatch,
    DatasetYamlOut,
)
from app.services.audit import write_audit
from app.services.dataset import (
    DatasetError,
    apply_rgb_template,
    calculate_dataset_requirements,
    dataset_csv,
    dataset_xlsx,
    delete_object_class,
    export_dataset_json,
    generate_situations,
    get_spec,
    list_situations,
    measurement_document,
    object_class_to_dict,
    requirements_view,
    save_object_class,
    situation_to_dict,
    spec_view,
    taxonomy_document,
    update_situation,
    update_spec,
    yaml_text,
)

router = APIRouter(
    prefix="/projects/{project_id}/workflow/functions/{function_id}/dataset",
    tags=["dataset"],
)
EDIT_MESSAGE = "Изменять требования к датасету могут владелец, руководитель и аналитик"
MATRIX_FIELDS = ("n_min", "n_train", "g_min", "g_train")


def _error(exc: DatasetError) -> HTTPException:
    return HTTPException(status_code=422, detail=". ".join(exc.errors))


def _function(
    db: Session, project_id: int, function_id: int, user: User, edit: bool = False
) -> Function:
    _, role = get_project_access(db, project_id, user)
    if edit:
        ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    function = db.get(Function, function_id)
    if function is None or function.project_id != project_id:
        raise HTTPException(status_code=404, detail="Функция не найдена")
    return function


def _audit(db: Session, project_id: int, user_id: int, entity_id: int | str, action: str) -> None:
    write_audit(
        db,
        project_id=project_id,
        user_id=user_id,
        entity_type="dataset_requirement",
        entity_id=str(entity_id),
        action=action,
    )


@router.get("", response_model=DatasetSpecOut)
def get_dataset(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> dict:
    function = _function(db, project_id, function_id, user)
    result = spec_view(db, function)
    db.commit()
    return result


@router.patch("", response_model=DatasetSpecOut)
def patch_dataset(
    project_id: int,
    function_id: int,
    payload: DatasetSpecPatch,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    function = _function(db, project_id, function_id, user, edit=True)
    try:
        update_spec(db, function, payload.model_dump(exclude_unset=True))
    except DatasetError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, function.id, "update_spec")
    db.commit()
    return spec_view(db, function)


@router.post("/rgb-template", response_model=DatasetSpecOut)
def load_rgb_template(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> dict:
    function = _function(db, project_id, function_id, user, edit=True)
    try:
        apply_rgb_template(db, function)
        if function.phase_codes:
            generate_situations(db, function)
            calculate_dataset_requirements(db, function)
    except DatasetError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, function.id, "load_rgb_template")
    db.commit()
    return spec_view(db, function)


@router.post("/classes", response_model=DatasetObjectClassOut, status_code=status.HTTP_201_CREATED)
def create_class(
    project_id: int,
    function_id: int,
    payload: DatasetObjectClassIn,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    function = _function(db, project_id, function_id, user, edit=True)
    try:
        record = save_object_class(db, function, payload.model_dump())
    except DatasetError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, record.id, "create_class")
    db.commit()
    return object_class_to_dict(record)


@router.patch("/classes/{class_id}", response_model=DatasetObjectClassOut)
def patch_class(
    project_id: int,
    function_id: int,
    class_id: int,
    payload: DatasetObjectClassPatch,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    function = _function(db, project_id, function_id, user, edit=True)
    record = db.get(DatasetObjectClass, class_id)
    if record is None or record.function_id != function.id:
        raise HTTPException(status_code=404, detail="Класс объектов не найден")
    data = {**object_class_to_dict(record), **payload.model_dump(exclude_unset=True)}
    try:
        record = save_object_class(db, function, data, record)
    except DatasetError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, record.id, "update_class")
    db.commit()
    return object_class_to_dict(record)


@router.delete("/classes/{class_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_class(
    project_id: int, function_id: int, class_id: int, db: DbSession, user: CurrentUser
) -> None:
    function = _function(db, project_id, function_id, user, edit=True)
    record = db.get(DatasetObjectClass, class_id)
    if record is None or record.function_id != function.id:
        raise HTTPException(status_code=404, detail="Класс объектов не найден")
    delete_object_class(db, record)
    _audit(db, project_id, user.id, class_id, "delete_class")
    db.commit()


@router.get("/taxonomy", response_model=DatasetYamlOut)
def get_taxonomy(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> dict:
    function = _function(db, project_id, function_id, user)
    get_spec(db, function, persist=False)
    text = yaml_text(taxonomy_document(db, function))
    db.commit()
    return {"yaml": text}


@router.get("/taxonomy.yaml")
def download_taxonomy(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> Response:
    function = _function(db, project_id, function_id, user)
    get_spec(db, function, persist=False)
    text = yaml_text(taxonomy_document(db, function))
    db.commit()
    return Response(
        content=text,
        media_type="text/yaml; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="function_{function.id}_taxonomy.yaml"'},
    )


@router.get("/measurements", response_model=DatasetYamlOut)
def get_measurements(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> dict:
    function = _function(db, project_id, function_id, user)
    get_spec(db, function, persist=False)
    text = yaml_text(measurement_document(db, function))
    db.commit()
    return {"yaml": text}


@router.get("/measurements.yaml")
def download_measurements(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> Response:
    function = _function(db, project_id, function_id, user)
    get_spec(db, function, persist=False)
    text = yaml_text(measurement_document(db, function))
    db.commit()
    return Response(
        content=text,
        media_type="text/yaml; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="function_{function.id}_measurements.yaml"'},
    )


@router.get("/situations", response_model=list[DatasetSituationOut])
def get_situations(
    project_id: int,
    function_id: int,
    db: DbSession,
    user: CurrentUser,
    phase_code: str | None = Query(default=None),
) -> list[dict]:
    function = _function(db, project_id, function_id, user)
    return list_situations(db, function, phase_code)


@router.post("/situations/generate", response_model=DatasetGenerateOut)
def generate_dataset_situations(
    project_id: int, function_id: int, db: DbSession, user: CurrentUser
) -> dict[str, int]:
    function = _function(db, project_id, function_id, user, edit=True)
    try:
        result = generate_situations(db, function)
    except DatasetError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, function.id, "generate_situations")
    db.commit()
    return result


@router.patch("/situations/{situation_id}", response_model=DatasetSituationOut)
def patch_situation(
    project_id: int,
    function_id: int,
    situation_id: int,
    payload: DatasetSituationPatch,
    db: DbSession,
    user: CurrentUser,
) -> dict:
    function = _function(db, project_id, function_id, user, edit=True)
    record = db.get(DatasetSituation, situation_id)
    if record is None or record.function_id != function.id:
        raise HTTPException(status_code=404, detail="Ситуация не найдена")
    try:
        record = update_situation(db, record, payload.is_excluded, payload.exclusion_reason)
    except DatasetError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, record.id, "exclude_situation" if record.is_excluded else "restore_situation")
    db.commit()
    return situation_to_dict(record)


@router.post("/requirements/calculate", response_model=DatasetCalculateOut)
def calculate_requirements(
    project_id: int, function_id: int, db: DbSession, user: CurrentUser
) -> dict[str, int]:
    function = _function(db, project_id, function_id, user, edit=True)
    try:
        result = calculate_dataset_requirements(db, function)
    except DatasetError as exc:
        db.rollback()
        raise _error(exc) from exc
    _audit(db, project_id, user.id, function.id, "calculate_requirements")
    db.commit()
    return result


@router.get("/requirements", response_model=list[DatasetRequirementOut])
def get_requirements(
    project_id: int,
    function_id: int,
    db: DbSession,
    user: CurrentUser,
    phase_code: str | None = Query(default=None),
) -> list[dict]:
    function = _function(db, project_id, function_id, user)
    return requirements_view(db, function, phase_code)


@router.get("/export/json")
def export_json(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> dict:
    function = _function(db, project_id, function_id, user)
    get_spec(db, function, persist=False)
    result = export_dataset_json(db, function)
    db.commit()
    return result


@router.get("/export/csv")
def export_csv(
    project_id: int,
    function_id: int,
    db: DbSession,
    user: CurrentUser,
    field: Literal["n_min", "n_train", "g_min", "g_train"] = Query(default="n_min"),
    phase_code: str | None = Query(default=None),
) -> Response:
    function = _function(db, project_id, function_id, user)
    return Response(
        content=dataset_csv(db, function, field, phase_code),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="function_{function.id}_{field}.csv"'},
    )


@router.get("/export/xlsx")
def export_xlsx(project_id: int, function_id: int, db: DbSession, user: CurrentUser) -> Response:
    function = _function(db, project_id, function_id, user)
    return Response(
        content=dataset_xlsx(db, function),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="function_{function.id}_dataset.xlsx"'},
    )
