from fastapi import APIRouter, HTTPException, status
from fastapi.responses import JSONResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.core.roles import EDIT_ROLES, MANAGE_ROLES
from app.db.models import (
    BoundaryAttribute,
    BoundaryPair,
    Classification,
    ClassificationVersion,
    DatasetSituation,
    DatasetSpec,
    Function,
    FunctionParameter,
    Parameter,
    TransportProfile,
    User,
)
from app.schemas.classification import (
    ClassificationCreate,
    ClassificationDetail,
    ClassificationOut,
    ClassificationUpdate,
    ParameterCreate,
    ParameterOut,
    ParameterUpdate,
    PublishIn,
    PublishOut,
    VersionOut,
    VersionSnapshotOut,
)
from app.services.audit import write_audit
from app.services.classification import (
    PARAMETER_FIELDS,
    ClassificationError,
    create_classification,
    export_classification,
    normalize_parameter_data,
    publish_classification,
)
from app.services.parameter_validation import validate_parameter

router = APIRouter(tags=["classifications"])


def _get_classification(db: Session, classification_id: int) -> Classification:
    classification = db.get(Classification, classification_id)
    if classification is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Классификация не найдена"
        )
    return classification


def _classification_access(
    db: Session, classification_id: int, user: User
) -> tuple[Classification, str]:
    classification = _get_classification(db, classification_id)
    _, role = get_project_access(db, classification.project_id, user)
    return classification, role


def _get_parameter(db: Session, parameter_id: int) -> Parameter:
    parameter = db.get(Parameter, parameter_id)
    if parameter is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Параметр не найден"
        )
    return parameter


def _parameter_access(
    db: Session, parameter_id: int, user: User
) -> tuple[Parameter, Classification, str]:
    parameter = _get_parameter(db, parameter_id)
    classification, role = _classification_access(db, parameter.classification_id, user)
    return parameter, classification, role


def _parameters_count(db: Session, classification_id: int) -> int:
    return (
        db.query(func.count(Parameter.id))
        .filter(Parameter.classification_id == classification_id)
        .scalar()
        or 0
    )


def _classification_out(db: Session, classification: Classification) -> ClassificationOut:
    profile = classification.transport_profile
    return ClassificationOut(
        id=classification.id,
        project_id=classification.project_id,
        name=classification.name,
        transport_profile_id=classification.transport_profile_id,
        transport_profile_code=profile.code if profile is not None else "",
        transport_profile_name=profile.name if profile is not None else "",
        version=classification.version,
        status=classification.status,
        extension_rule=classification.extension_rule,
        parameters_count=_parameters_count(db, classification.id),
        published_at=classification.published_at,
        created_at=classification.created_at,
        updated_at=classification.updated_at,
        parent_classification_id=classification.parent_classification_id,
    )


def _classification_detail(
    db: Session, classification: Classification
) -> ClassificationDetail:
    parameters = (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification.id)
        .order_by(Parameter.layer_code, Parameter.level, Parameter.code)
        .all()
    )
    base = _classification_out(db, classification)
    return ClassificationDetail(
        **base.model_dump(),
        parameters=[ParameterOut.model_validate(parameter) for parameter in parameters],
        pending_changes=classification.status == "draft",
    )


def _mark_draft(classification: Classification) -> None:
    if classification.status == "published":
        classification.status = "draft"


def _parameter_data(parameter: Parameter) -> dict:
    return {field: getattr(parameter, field) for field in PARAMETER_FIELDS}


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text
    )


@router.get(
    "/projects/{project_id}/classifications", response_model=list[ClassificationOut]
)
def list_classifications(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[ClassificationOut]:
    get_project_access(db, project_id, user)
    classifications = (
        db.query(Classification)
        .filter(Classification.project_id == project_id)
        .order_by(Classification.updated_at.desc(), Classification.id.desc())
        .all()
    )
    return [_classification_out(db, item) for item in classifications]


@router.post(
    "/projects/{project_id}/classifications",
    response_model=ClassificationDetail,
    status_code=status.HTTP_201_CREATED,
)
def create_classification_route(
    project_id: int,
    payload: ClassificationCreate,
    db: DbSession,
    user: CurrentUser,
) -> ClassificationDetail:
    project, role = get_project_access(db, project_id, user)
    ensure_role(
        role,
        EDIT_ROLES,
        "Создавать классификацию могут владелец, руководитель и аналитик",
    )
    name = payload.name.strip()
    if not name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Укажите название классификации",
        )

    profile = project.transport_profile
    if payload.transport_profile_id is not None:
        profile = db.get(TransportProfile, payload.transport_profile_id)
        if profile is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Вид транспорта не найден",
            )

    source: Classification | None = None
    if payload.mode == "copy":
        if payload.source_classification_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Выберите классификацию для копирования",
            )
        source = db.get(Classification, payload.source_classification_id)
        if source is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Исходная классификация не найдена",
            )
        get_project_access(db, source.project_id, user)
    if payload.mode == "import" and payload.payload is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Загрузите файл JSON для импорта классификации",
        )

    try:
        classification = create_classification(
            db,
            project,
            user,
            name=name,
            mode=payload.mode,
            template_profile=profile,
            source_classification=source,
            payload=payload.payload,
        )
    except ClassificationError as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc

    write_audit(
        db,
        entity_type="classification",
        entity_id=str(classification.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "name": classification.name,
            "mode": payload.mode,
            "transport_profile_id": classification.transport_profile_id,
            "source_classification_id": source.id if source else None,
        },
    )
    db.commit()
    db.refresh(classification)
    return _classification_detail(db, classification)


@router.get("/classifications/{classification_id}", response_model=ClassificationDetail)
def get_classification(
    classification_id: int, db: DbSession, user: CurrentUser
) -> ClassificationDetail:
    classification, _ = _classification_access(db, classification_id, user)
    return _classification_detail(db, classification)


@router.patch("/classifications/{classification_id}", response_model=ClassificationOut)
def update_classification(
    classification_id: int,
    payload: ClassificationUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ClassificationOut:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(
        role,
        EDIT_ROLES,
        "Изменять классификацию могут владелец, руководитель и аналитик",
    )
    data = payload.model_dump(exclude_unset=True)
    fields: list[str] = []
    if "name" in data and data["name"] is not None:
        name = data["name"].strip()
        if not name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Укажите название классификации",
            )
        classification.name = name
        fields.append("name")
    write_audit(
        db,
        entity_type="classification",
        entity_id=str(classification.id),
        action="update",
        user_id=user.id,
        project_id=classification.project_id,
        payload={"fields": fields},
    )
    db.commit()
    db.refresh(classification)
    return _classification_out(db, classification)


@router.delete(
    "/classifications/{classification_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_classification(
    classification_id: int, db: DbSession, user: CurrentUser
) -> None:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(
        role,
        MANAGE_ROLES,
        "Удалять классификацию могут владелец и руководитель",
    )
    if classification.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Удалить можно только черновик классификации",
        )
    write_audit(
        db,
        entity_type="classification",
        entity_id=str(classification.id),
        action="delete",
        user_id=user.id,
        project_id=classification.project_id,
        payload={"name": classification.name, "version": classification.version},
    )
    db.query(Parameter).filter(
        Parameter.classification_id == classification.id
    ).update({Parameter.parent_id: None}, synchronize_session=False)
    db.delete(classification)
    db.commit()


@router.get(
    "/classifications/{classification_id}/parameters",
    response_model=list[ParameterOut],
)
def list_parameters(
    classification_id: int, db: DbSession, user: CurrentUser
) -> list[ParameterOut]:
    _classification_access(db, classification_id, user)
    parameters = (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification_id)
        .order_by(Parameter.layer_code, Parameter.level, Parameter.code)
        .all()
    )
    return [ParameterOut.model_validate(parameter) for parameter in parameters]


@router.post(
    "/classifications/{classification_id}/parameters",
    response_model=ParameterOut,
    status_code=status.HTTP_201_CREATED,
)
def create_parameter(
    classification_id: int,
    payload: ParameterCreate,
    db: DbSession,
    user: CurrentUser,
) -> ParameterOut:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(
        role,
        EDIT_ROLES,
        "Изменять параметры могут владелец, руководитель и аналитик",
    )
    data = payload.model_dump()
    data = normalize_parameter_data(db, classification.id, data, updating=False)
    errors = validate_parameter(db, classification.id, data)
    if errors:
        raise _validation_error(errors)

    parameter = Parameter(classification_id=classification.id, **data)
    db.add(parameter)
    _mark_draft(classification)
    db.flush()
    write_audit(
        db,
        entity_type="parameter",
        entity_id=str(parameter.id),
        action="create",
        user_id=user.id,
        project_id=classification.project_id,
        payload={"classification_id": classification.id, "code": parameter.code},
    )
    db.commit()
    db.refresh(parameter)
    return ParameterOut.model_validate(parameter)


@router.get("/parameters/{parameter_id}", response_model=ParameterOut)
def get_parameter(parameter_id: int, db: DbSession, user: CurrentUser) -> ParameterOut:
    parameter, _, _ = _parameter_access(db, parameter_id, user)
    return ParameterOut.model_validate(parameter)


@router.patch("/parameters/{parameter_id}", response_model=ParameterOut)
def update_parameter(
    parameter_id: int,
    payload: ParameterUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ParameterOut:
    parameter, classification, role = _parameter_access(db, parameter_id, user)
    ensure_role(
        role,
        EDIT_ROLES,
        "Изменять параметры могут владелец, руководитель и аналитик",
    )
    updates = payload.model_dump(exclude_unset=True)
    children = (
        db.query(Parameter)
        .filter(Parameter.parent_id == parameter.id)
        .order_by(Parameter.id)
        .all()
    )
    if (
        "level" in updates
        and updates["level"] is not None
        and updates["level"] != parameter.level
        and children
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Нельзя изменить уровень детализации параметра, у которого есть дочерние параметры",
        )

    merged = _parameter_data(parameter)
    for field, value in updates.items():
        merged[field] = value
    old_code = parameter.code
    if parameter.level == 0 and "code" in updates and "layer_code" not in updates:
        merged["layer_code"] = merged.get("code")
    merged = normalize_parameter_data(
        db, classification.id, merged, updating=True
    )
    errors = validate_parameter(
        db, classification.id, merged, parameter_id=parameter.id
    )
    if errors:
        raise _validation_error(errors)

    for field, value in updates.items():
        setattr(parameter, field, value)
    if parameter.level == 0 and "code" in updates and "layer_code" not in updates:
        parameter.layer_code = parameter.code
    if "layer_code" in updates or "code" in updates:
        parameter.layer_code = merged["layer_code"]

    if parameter.code != old_code:
        others = (
            db.query(Parameter)
            .filter(
                Parameter.classification_id == classification.id,
                Parameter.id != parameter.id,
            )
            .all()
        )
        for other in others:
            inputs = list(other.calc_inputs or [])
            if old_code in inputs:
                other.calc_inputs = [
                    parameter.code if item == old_code else item for item in inputs
                ]

    for child in children:
        if parameter.level == 0 and child.layer_code == old_code:
            child.layer_code = parameter.code
        elif parameter.level == 1:
            child.layer_code = parameter.layer_code

    _mark_draft(classification)
    db.flush()
    write_audit(
        db,
        entity_type="parameter",
        entity_id=str(parameter.id),
        action="update",
        user_id=user.id,
        project_id=classification.project_id,
        payload={
            "classification_id": classification.id,
            "code": parameter.code,
            "fields": sorted(updates),
        },
    )
    db.commit()
    db.refresh(parameter)
    return ParameterOut.model_validate(parameter)


@router.delete("/parameters/{parameter_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_parameter(parameter_id: int, db: DbSession, user: CurrentUser) -> None:
    parameter, classification, role = _parameter_access(db, parameter_id, user)
    ensure_role(
        role,
        EDIT_ROLES,
        "Изменять параметры могут владелец, руководитель и аналитик",
    )
    descendants: list[Parameter] = []
    queue = [parameter]
    while queue:
        current = queue.pop()
        children = (
            db.query(Parameter).filter(Parameter.parent_id == current.id).all()
        )
        for child in children:
            descendants.append(child)
            queue.append(child)
    deleting_ids = {parameter.id, *(item.id for item in descendants)}
    deleting_codes = {parameter.code, *(item.code for item in descendants)}

    all_parameters = (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification.id)
        .all()
    )
    dependents: list[str] = []
    for other in all_parameters:
        if other.id in deleting_ids:
            continue
        inputs = set(other.calc_inputs or [])
        if inputs & deleting_codes:
            dependents.append(other.code)
    if dependents:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Параметр используется в расчётных моделях: "
                + ", ".join(sorted(dependents))
            ),
        )

    project_function_ids = [
        row[0]
        for row in db.query(Function.id).filter(Function.project_id == classification.project_id)
    ]
    if project_function_ids:
        linked_function_ids = [
            row[0]
            for row in db.query(FunctionParameter.function_id)
            .filter(
                FunctionParameter.function_id.in_(project_function_ids),
                FunctionParameter.parameter_code.in_(deleting_codes),
            )
            .distinct()
        ]
        situations = db.query(DatasetSituation).filter(
            DatasetSituation.function_id.in_(linked_function_ids)
        ).all() if linked_function_ids else []
        for situation in situations:
            if deleting_codes & set((situation.values or {}).keys()):
                db.delete(situation)
        db.query(FunctionParameter).filter(
            FunctionParameter.function_id.in_(project_function_ids),
            FunctionParameter.parameter_code.in_(deleting_codes),
        ).delete(synchronize_session=False)
        specs = db.query(DatasetSpec).filter(DatasetSpec.function_id.in_(linked_function_ids)).all() if linked_function_ids else []
        for spec in specs:
            values = dict(spec.measurement_values or {})
            for code in deleting_codes:
                values.pop(code, None)
            spec.measurement_values = values

    pairs = db.query(BoundaryPair).filter(BoundaryPair.project_id == classification.project_id).all()
    pair_ids = [pair.id for pair in pairs]
    if pair_ids:
        db.query(BoundaryAttribute).filter(
            BoundaryAttribute.pair_id.in_(pair_ids),
            BoundaryAttribute.attribute_code.in_(deleting_codes),
        ).delete(synchronize_session=False)
    for pair in pairs:
        attributes = pair.significant_attributes or []
        if deleting_codes & set(attributes):
            pair.significant_attributes = [code for code in attributes if code not in deleting_codes]

    for item in reversed(descendants):
        db.delete(item)
    db.flush()
    db.delete(parameter)
    _mark_draft(classification)
    write_audit(
        db,
        entity_type="parameter",
        entity_id=str(parameter.id),
        action="delete",
        user_id=user.id,
        project_id=classification.project_id,
        payload={
            "classification_id": classification.id,
            "code": parameter.code,
            "deleted_count": len(deleting_ids),
        },
    )
    db.commit()


@router.post(
    "/classifications/{classification_id}/publish", response_model=PublishOut
)
def publish_classification_route(
    classification_id: int,
    payload: PublishIn,
    db: DbSession,
    user: CurrentUser,
) -> PublishOut:
    classification, role = _classification_access(db, classification_id, user)
    ensure_role(
        role,
        EDIT_ROLES,
        "Публиковать классификацию могут владелец, руководитель и аналитик",
    )
    result = publish_classification(
        db,
        classification,
        user,
        note=payload.note.strip(),
        basis=payload.basis.strip(),
    )
    write_audit(
        db,
        entity_type="classification",
        entity_id=str(classification.id),
        action="publish",
        user_id=user.id,
        project_id=classification.project_id,
        payload={
            "version": result["version"],
            "change_kind": result["change_kind"],
        },
    )
    db.commit()
    db.refresh(classification)
    return PublishOut(
        version=classification.version,
        status=classification.status,
        published_at=classification.published_at,
        change_kind=result["change_kind"],
    )


@router.get(
    "/classifications/{classification_id}/versions", response_model=list[VersionOut]
)
def list_versions(
    classification_id: int, db: DbSession, user: CurrentUser
) -> list[VersionOut]:
    classification, _ = _classification_access(db, classification_id, user)
    records = (
        db.query(ClassificationVersion)
        .filter(ClassificationVersion.classification_id == classification.id)
        .order_by(ClassificationVersion.created_at.desc(), ClassificationVersion.id.desc())
        .all()
    )
    latest_published = next(
        (
            item
            for item in records
            if (item.snapshot or {}).get("published_at")
        ),
        None,
    )
    current_id = latest_published.id if latest_published is not None else (
        records[0].id if records else None
    )
    user_ids = {item.approved_by_id for item in records if item.approved_by_id}
    users: dict[int, str] = {}
    if user_ids:
        for row in db.query(User).filter(User.id.in_(user_ids)).all():
            users[row.id] = row.full_name
    return [
        VersionOut(
            id=item.id,
            version=item.version,
            created_at=item.created_at,
            change_note=item.change_note,
            basis=item.basis,
            change_reason=item.change_reason,
            approved_by_name=users.get(item.approved_by_id)
            if item.approved_by_id
            else None,
            parameters_count=len((item.snapshot or {}).get("parameters") or []),
            is_current=item.id == current_id,
        )
        for item in records
    ]


@router.get("/classifications/{classification_id}/export")
def export_classification_route(
    classification_id: int, db: DbSession, user: CurrentUser
) -> JSONResponse:
    classification, _ = _classification_access(db, classification_id, user)
    content = export_classification(db, classification)
    filename = f"classification_{classification.id}_v{classification.version}.json"
    return JSONResponse(
        content=content,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/classifications/{classification_id}/versions/{version}/snapshot",
    response_model=VersionSnapshotOut,
)
def get_version_snapshot(
    classification_id: int, version: str, db: DbSession, user: CurrentUser
) -> VersionSnapshotOut:
    classification, _ = _classification_access(db, classification_id, user)
    records = (
        db.query(ClassificationVersion)
        .filter(
            ClassificationVersion.classification_id == classification.id,
            ClassificationVersion.version == version,
        )
        .order_by(ClassificationVersion.id.desc())
        .all()
    )
    if not records:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Версия не найдена"
        )
    record = next(
        (item for item in records if (item.snapshot or {}).get("published_at")),
        records[0],
    )
    return VersionSnapshotOut(version=record.version, snapshot=record.snapshot or {})
