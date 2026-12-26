from typing import Annotated

from fastapi import (
    APIRouter,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import func
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.api.pagination import (
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    set_total_count,
    slice_page,
)
from app.core.roles import EDIT_ROLES, MANAGE_ROLES
from app.db.base import utcnow
from app.db.models import (
    Classification,
    DocumentAnalysisRun,
    DoubleCodingEntry,
    NormativeDocument,
    NormativeGap,
    NormativeGroup,
    NormativeRequirement,
    NormativeStatement,
    Stakeholder,
    User,
)
from app.schemas.classification import ParameterOut
from app.schemas.feedback import FeedbackOut
from app.schemas.stage2 import (
    CodingEntryCreate,
    CodingEntryOut,
    CodingSummaryOut,
    CompletenessOut,
    DocumentAnalysisRunOut,
    NormativeDocumentCreate,
    NormativeDocumentOut,
    NormativeDocumentUpdate,
    NormativeGapCreate,
    NormativeGapOut,
    NormativeGapUpdate,
    NormativeGroupIn,
    NormativeGroupOut,
    NormativeRequirementCreate,
    NormativeRequirementOut,
    NormativeRequirementUpdate,
    NormativeStatementCreate,
    NormativeStatementOut,
    NormativeStatementUpdate,
    RequirementAddParameterIn,
    RequirementAddParameterOut,
    Stage2AnalysisOptionsIn,
    Stage2ApproveOut,
    Stage2SummaryOut,
    StakeholderCreate,
    StakeholderOut,
    StakeholderUpdate,
)
from app.services.audit import write_audit
from app.services.classification import ClassificationError, enrich_classification
from app.services.document_parser import (
    DocumentParseError,
    delete_stored_file,
    extracted_blocks_relative_path,
    save_upload_stream,
    suggest_title,
)
from app.services.document_processing import fail_document_processing
from app.services.llm import LlmError, get_llm_config
from app.services.stage2 import (
    REQUIREMENT_CATEGORIES,
    REQUIREMENT_TYPES,
    Stage2Error,
    coding_summary,
    completeness_metrics,
    next_requirement_code,
    normalize_string_list,
    validate_document,
    validate_requirement,
)
from app.services.stage2_llm import DEFAULT_OPTIONS, fail_stage2_analysis
from app.services.stage2_statements import (
    approve_stage2,
    complete_requirement,
    gap_to_dict,
    next_gap_code,
    next_statement_code,
    reset_requirement_result,
    stage2_export,
    stage2_summary,
    stakeholder_to_dict,
    statement_to_dict,
    validate_gap,
    validate_stakeholder,
    validate_statement,
)
from app.tasks.stage2 import enqueue_document_processing, enqueue_stage2_analysis

router = APIRouter(tags=["stage2"])

EDIT_MESSAGE = "Изменять данные этапа 2 могут владелец, руководитель и аналитик"
MANAGE_MESSAGE = "Утверждать реестры этапа 2 могут владелец и руководитель"
ALLOWED_MODES = ("НУ", "КУ", "ОА", "ПА")

DOCUMENT_STRING_FIELDS = ("title", "publisher", "edition", "inclusion_reason")
DOCUMENT_BOOL_FIELDS = ("for_harmonization", "included")
DOCUMENT_FIELDS = (
    "number",
    "title",
    "hierarchy_level",
    "publisher",
    "edition",
    "effective_date",
    "for_harmonization",
    "provisions_total",
    "provisions_declarative",
    "inclusion_reason",
    "included",
)
REQUIREMENT_STRING_FIELDS = (
    "source_edition",
    "source_point",
    "modality",
    "addressee",
    "action",
    "condition_text",
    "notes",
)
REQUIREMENT_FIELDS = (
    "code",
    "document_id",
    "source_edition",
    "source_point",
    "modality",
    "addressee",
    "action",
    "condition_text",
    "condition_expression",
    "category",
    "requirement_type",
    "category_d_basis",
    "processing_result",
    "function_agent",
    "org_details",
    "candidate_attributes",
    "details",
    "notes",
)

STATEMENT_FIELDS = (
    "code",
    "requirement_id",
    "expression",
    "modes",
    "scope_functions",
    "scope_phases",
    "boundary_class",
    "implicit_thresholds",
    "statement_kind",
    "notes",
)
GAP_FIELDS = (
    "code",
    "requirement_id",
    "obstacle",
    "assumption",
    "assumption_agreed",
    "impact",
    "decision",
    "proposal",
    "tod_exclusions",
    "status",
)
STAKEHOLDER_FIELDS = (
    "name",
    "source",
    "power",
    "legitimacy",
    "urgency",
    "required_views",
    "questions",
)


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _strip_text(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _optional_text(value: object) -> str | None:
    text = _strip_text(value)
    return text or None


def _normalize_org_details(value: object) -> object:
    if value is None:
        return None
    if not isinstance(value, dict):
        return value
    cleaned: dict[str, object] = {}
    for key, item in value.items():
        if isinstance(item, str):
            text = item.strip()
            if text:
                cleaned[str(key)] = text
        elif item is not None:
            cleaned[str(key)] = item
    return cleaned or None


def _requirement_codes(db: Session, project_id: int) -> dict[int, str]:
    return {
        row[0]: row[1]
        for row in db.query(NormativeRequirement.id, NormativeRequirement.code)
        .filter(NormativeRequirement.project_id == project_id)
        .all()
    }


def _get_statement(
    db: Session, statement_id: int, user: User
) -> tuple[NormativeStatement, str]:
    statement = db.get(NormativeStatement, statement_id)
    if statement is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Нормативное утверждение не найдено"
        )
    _, role = get_project_access(db, statement.project_id, user)
    return statement, role


def _get_gap(db: Session, gap_id: int, user: User) -> tuple[NormativeGap, str]:
    gap = db.get(NormativeGap, gap_id)
    if gap is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Нормативный пробел не найден"
        )
    _, role = get_project_access(db, gap.project_id, user)
    return gap, role


def _get_stakeholder(
    db: Session, stakeholder_id: int, user: User
) -> tuple[Stakeholder, str]:
    stakeholder = db.get(Stakeholder, stakeholder_id)
    if stakeholder is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Заинтересованная сторона не найдена"
        )
    _, role = get_project_access(db, stakeholder.project_id, user)
    return stakeholder, role


def _statement_out(
    statement: NormativeStatement, requirement_code: str | None
) -> NormativeStatementOut:
    return NormativeStatementOut(**statement_to_dict(statement, requirement_code))


def _gap_out(gap: NormativeGap, requirement_code: str | None) -> NormativeGapOut:
    return NormativeGapOut(**gap_to_dict(gap, requirement_code))


def _stakeholder_out(stakeholder: Stakeholder, project_id: int) -> StakeholderOut:
    return StakeholderOut(project_id=project_id, **stakeholder_to_dict(stakeholder))


def _group_out(project_id: int, group: NormativeGroup | None) -> NormativeGroupOut:
    if group is None:
        return NormativeGroupOut(project_id=project_id)
    return NormativeGroupOut(
        id=group.id,
        project_id=group.project_id,
        transport_kind=group.transport_kind,
        class_code=group.class_code,
        vehicle_type=group.vehicle_type,
        purpose=group.purpose,
        area=group.area,
        allowed_modes=list(group.allowed_modes or []),
        crew_info=group.crew_info,
        control_center_role=group.control_center_role,
        cutoff_date=group.cutoff_date,
        notes=group.notes,
        updated_at=group.updated_at,
    )


def _get_document(db: Session, document_id: int, user: User) -> tuple[NormativeDocument, str]:
    document = db.get(NormativeDocument, document_id)
    if document is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Документ корпуса не найден"
        )
    _, role = get_project_access(db, document.project_id, user)
    return document, role


def _document_number_exists(
    db: Session, project_id: int, number: int, exclude_id: int | None = None
) -> bool:
    query = db.query(NormativeDocument.id).filter(
        NormativeDocument.project_id == project_id,
        NormativeDocument.number == number,
    )
    if exclude_id is not None:
        query = query.filter(NormativeDocument.id != exclude_id)
    return query.first() is not None


def _requirement_out(
    requirement: NormativeRequirement, document_title: str | None
) -> NormativeRequirementOut:
    return NormativeRequirementOut.model_validate(requirement).model_copy(
        update={"document_title": document_title}
    )


def _document_title(db: Session, document_id: int | None) -> str | None:
    if document_id is None:
        return None
    document = db.get(NormativeDocument, document_id)
    return document.title if document is not None else None


def _get_requirement(
    db: Session, requirement_id: int, user: User
) -> tuple[NormativeRequirement, str]:
    requirement = db.get(NormativeRequirement, requirement_id)
    if requirement is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Требование не найдено"
        )
    _, role = get_project_access(db, requirement.project_id, user)
    return requirement, role


def _get_coding_entry(
    db: Session, entry_id: int, user: User
) -> tuple[DoubleCodingEntry, str]:
    entry = db.get(DoubleCodingEntry, entry_id)
    if entry is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Запись двойного кодирования не найдена",
        )
    _, role = get_project_access(db, entry.project_id, user)
    return entry, role


def _coding_out(entry: DoubleCodingEntry, requirement_code: str) -> CodingEntryOut:
    return CodingEntryOut(
        id=entry.id,
        project_id=entry.project_id,
        requirement_id=entry.requirement_id,
        requirement_code=requirement_code,
        coder1_category=entry.coder1_category,
        coder2_category=entry.coder2_category,
        match=entry.match,
        comment=entry.comment,
        created_at=entry.created_at,
        updated_at=entry.updated_at,
    )


def _feedback_out(db: Session, feedback: object) -> FeedbackOut:
    creator = db.get(User, feedback.created_by_id)
    resolver = db.get(User, feedback.resolved_by_id) if feedback.resolved_by_id else None
    return FeedbackOut(
        id=feedback.id,
        project_id=feedback.project_id,
        from_stage=feedback.from_stage,
        to_stage=feedback.to_stage,
        reason=feedback.reason,
        entity_type=feedback.entity_type,
        entity_id=feedback.entity_id,
        status=feedback.status,
        created_by_id=feedback.created_by_id,
        created_by_name=creator.full_name if creator is not None else None,
        created_at=feedback.created_at,
        resolved_at=feedback.resolved_at,
        resolved_by_id=feedback.resolved_by_id,
        resolved_by_name=resolver.full_name if resolver is not None else None,
    )


@router.get(
    "/projects/{project_id}/stage2/normative-group",
    response_model=NormativeGroupOut,
)
def get_normative_group(
    project_id: int, db: DbSession, user: CurrentUser
) -> NormativeGroupOut:
    project, _ = get_project_access(db, project_id, user)
    group = (
        db.query(NormativeGroup)
        .filter(NormativeGroup.project_id == project.id)
        .first()
    )
    return _group_out(project.id, group)


@router.put(
    "/projects/{project_id}/stage2/normative-group",
    response_model=NormativeGroupOut,
)
def save_normative_group(
    project_id: int,
    payload: NormativeGroupIn,
    db: DbSession,
    user: CurrentUser,
) -> NormativeGroupOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    errors: list[str] = []
    modes: list[str] = []
    for item in payload.allowed_modes:
        mode = _strip_text(item)
        if mode not in ALLOWED_MODES:
            errors.append(
                "Допустимые режимы управления: " + ", ".join(ALLOWED_MODES)
            )
        elif mode not in modes:
            modes.append(mode)
    if errors:
        raise _validation_error(errors)

    group = (
        db.query(NormativeGroup)
        .filter(NormativeGroup.project_id == project.id)
        .first()
    )
    if group is None:
        group = NormativeGroup(project_id=project.id)
        db.add(group)
    group.transport_kind = _strip_text(payload.transport_kind)
    group.class_code = _strip_text(payload.class_code)
    group.vehicle_type = _strip_text(payload.vehicle_type)
    group.purpose = _strip_text(payload.purpose)
    group.area = _strip_text(payload.area)
    group.allowed_modes = modes
    group.crew_info = _strip_text(payload.crew_info)
    group.control_center_role = _strip_text(payload.control_center_role)
    group.cutoff_date = payload.cutoff_date
    group.notes = _strip_text(payload.notes)
    group.updated_at = utcnow()
    db.flush()
    write_audit(
        db,
        entity_type="normative_group",
        entity_id=str(group.id),
        action="upsert",
        user_id=user.id,
        project_id=project.id,
        payload={"cutoff_date": group.cutoff_date.isoformat() if group.cutoff_date else None},
    )
    db.commit()
    db.refresh(group)
    return _group_out(project.id, group)


@router.get(
    "/projects/{project_id}/stage2/documents",
    response_model=list[NormativeDocumentOut],
)
def list_documents(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[NormativeDocumentOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(NormativeDocument).filter(NormativeDocument.project_id == project.id)
    set_total_count(response, query.count())
    documents = (
        query.order_by(NormativeDocument.number, NormativeDocument.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [NormativeDocumentOut.model_validate(item) for item in documents]


@router.post(
    "/projects/{project_id}/stage2/documents",
    response_model=NormativeDocumentOut,
    status_code=status.HTTP_201_CREATED,
)
def create_document(
    project_id: int,
    payload: NormativeDocumentCreate,
    db: DbSession,
    user: CurrentUser,
) -> NormativeDocumentOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    errors = validate_document(data)
    number = payload.number
    if number is None:
        max_number = (
            db.query(func.max(NormativeDocument.number))
            .filter(NormativeDocument.project_id == project.id)
            .scalar()
            or 0
        )
        number = max_number + 1
    elif (
        not isinstance(number, bool)
        and isinstance(number, int)
        and number > 0
        and _document_number_exists(db, project.id, number)
    ):
        errors.append(f"Документ с номером {number} уже существует")
    if errors:
        raise _validation_error(errors)

    document = NormativeDocument(
        project_id=project.id,
        number=number,
        title=payload.title.strip(),
        hierarchy_level=payload.hierarchy_level,
        publisher=payload.publisher.strip(),
        edition=payload.edition.strip(),
        effective_date=payload.effective_date,
        for_harmonization=payload.for_harmonization,
        provisions_total=payload.provisions_total,
        provisions_declarative=payload.provisions_declarative,
        inclusion_reason=payload.inclusion_reason.strip(),
        included=payload.included,
    )
    db.add(document)
    db.flush()
    write_audit(
        db,
        entity_type="normative_document",
        entity_id=str(document.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"number": document.number, "title": document.title},
    )
    db.commit()
    db.refresh(document)
    return NormativeDocumentOut.model_validate(document)


@router.patch("/stage2/documents/{document_id}", response_model=NormativeDocumentOut)
def update_document(
    document_id: int,
    payload: NormativeDocumentUpdate,
    db: DbSession,
    user: CurrentUser,
) -> NormativeDocumentOut:
    document, role = _get_document(db, document_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data: dict = {field: getattr(document, field) for field in DOCUMENT_FIELDS}
    for field, value in updates.items():
        if field in DOCUMENT_STRING_FIELDS and value is None:
            value = ""
        if field in DOCUMENT_BOOL_FIELDS and value is None:
            value = False
        data[field] = value
    errors = validate_document(data, document_id=document.id)
    number = data.get("number")
    if (
        not errors
        and isinstance(number, int)
        and not isinstance(number, bool)
        and number > 0
        and _document_number_exists(db, document.project_id, number, document.id)
    ):
        errors.append(f"Документ с номером {number} уже существует")
    if errors:
        raise _validation_error(errors)
    for field in DOCUMENT_FIELDS:
        value = data[field]
        if field in DOCUMENT_STRING_FIELDS and isinstance(value, str):
            value = value.strip()
        setattr(document, field, value)
    document.updated_at = utcnow()
    write_audit(
        db,
        entity_type="normative_document",
        entity_id=str(document.id),
        action="update",
        user_id=user.id,
        project_id=document.project_id,
        payload={"fields": sorted(updates)},
    )
    db.commit()
    db.refresh(document)
    return NormativeDocumentOut.model_validate(document)


@router.delete(
    "/stage2/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_document(document_id: int, db: DbSession, user: CurrentUser) -> None:
    document, role = _get_document(db, document_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    (
        db.query(NormativeRequirement)
        .filter(
            NormativeRequirement.project_id == document.project_id,
            NormativeRequirement.document_id == document.id,
        )
        .update({NormativeRequirement.document_id: None}, synchronize_session="fetch")
    )
    db.query(DocumentAnalysisRun).filter(
        DocumentAnalysisRun.document_id == document.id
    ).delete(synchronize_session="fetch")
    stored_path = document.source_file_path
    extracted_path = document.extracted_text_path
    write_audit(
        db,
        entity_type="normative_document",
        entity_id=str(document.id),
        action="delete",
        user_id=user.id,
        project_id=document.project_id,
        payload={"number": document.number, "title": document.title},
    )
    db.delete(document)
    db.commit()
    delete_stored_file(stored_path)
    delete_stored_file(extracted_path)
    if stored_path:
        delete_stored_file(extracted_blocks_relative_path(stored_path))


def _analysis_run_out(run: DocumentAnalysisRun) -> DocumentAnalysisRunOut:
    return DocumentAnalysisRunOut.model_validate(run)


def _start_analysis_run(
    db: Session,
    project_id: int,
    document: NormativeDocument,
    user: User,
    options: dict[str, bool],
) -> DocumentAnalysisRun:
    try:
        config = get_llm_config()
    except LlmError as exc:
        raise _validation_error([str(exc)]) from exc
    if config is None:
        raise _validation_error(
            ["LLM не настроена. Задайте LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env"]
        )
    active_run = (
        db.query(DocumentAnalysisRun)
        .filter(
            DocumentAnalysisRun.document_id == document.id,
            DocumentAnalysisRun.status.in_(("pending", "running")),
        )
        .first()
    )
    if active_run is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Автоматический анализ документа уже выполняется",
        )
    run = DocumentAnalysisRun(
        project_id=project_id,
        document_id=document.id,
        user_id=user.id,
        status="pending",
        options={step: bool(options.get(step, True)) for step in DEFAULT_OPTIONS},
        current_step="pending",
        progress_message="Запуск автоматического анализа...",
    )
    db.add(run)
    db.flush()
    document.analysis_status = "pending"
    document.analysis_message = "Запуск автоматического анализа..."
    document.analyzed_at = None
    document.updated_at = utcnow()
    write_audit(
        db,
        entity_type="document_analysis_run",
        entity_id=str(run.id),
        action="start",
        user_id=user.id,
        project_id=project_id,
        payload={"document_id": document.id, "options": run.options},
    )
    db.commit()
    db.refresh(run)
    return run


def _enqueue_analysis(run_id: int) -> bool:
    """Ставит задачу анализа в очередь. При ошибке помечает запуск как неуспешный."""
    try:
        enqueue_stage2_analysis(run_id)
        return True
    except Exception as exc:
        message = f"Не удалось поставить задачу анализа в очередь: {exc}"
        fail_stage2_analysis(run_id, message, processing_error=message)
        return False


def _enqueue_processing(document_id: int) -> bool:
    """Ставит задачу обработки документа в очередь. При ошибке помечает обработку как неуспешную."""
    try:
        enqueue_document_processing(document_id)
        return True
    except Exception as exc:
        fail_document_processing(
            document_id,
            f"Не удалось поставить задачу обработки в очередь: {exc}",
        )
        return False


@router.post(
    "/projects/{project_id}/stage2/documents/upload",
    response_model=NormativeDocumentOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_document(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    file: Annotated[UploadFile, File()],
    number: Annotated[int | None, Form()] = None,
    title: Annotated[str, Form()] = "",
    included: Annotated[bool, Form()] = True,
    auto_analyze: Annotated[bool, Form()] = True,
) -> NormativeDocumentOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        stored = await run_in_threadpool(
            save_upload_stream, project.id, file.filename, file.file
        )
    except DocumentParseError as exc:
        raise _validation_error([str(exc)]) from exc
    errors: list[str] = []
    document_number = number
    if document_number is None:
        max_number = (
            db.query(func.max(NormativeDocument.number))
            .filter(NormativeDocument.project_id == project.id)
            .scalar()
            or 0
        )
        document_number = max_number + 1
    elif (
        not isinstance(document_number, bool)
        and isinstance(document_number, int)
        and document_number > 0
        and _document_number_exists(db, project.id, document_number)
    ):
        errors.append(f"Документ с номером {document_number} уже существует")
    document_title = _strip_text(title) or suggest_title(stored.file_name)
    data = {
        "number": document_number,
        "title": document_title,
        "hierarchy_level": 1,
        "publisher": "",
        "edition": "",
        "effective_date": None,
        "for_harmonization": False,
        "provisions_total": 0,
        "provisions_declarative": 0,
        "inclusion_reason": "",
        "included": included,
    }
    errors.extend(validate_document(data))
    if errors:
        delete_stored_file(stored.relative_path)
        raise _validation_error(errors)

    run_id_to_start: int | None = None
    analysis_message = ""
    analysis_status = "not_started"
    if auto_analyze:
        try:
            config = get_llm_config()
        except LlmError as exc:
            config = None
            analysis_message = str(exc)
        if config is None:
            analysis_message = analysis_message or (
                "LLM не настроена: задайте LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env"
            )
        else:
            analysis_status = "pending"
            analysis_message = "Запуск автоматического анализа..."
    document = NormativeDocument(
        project_id=project.id,
        number=document_number,
        title=document_title,
        hierarchy_level=1,
        publisher="",
        edition="",
        effective_date=None,
        for_harmonization=False,
        provisions_total=0,
        provisions_declarative=0,
        inclusion_reason="",
        included=included,
        source_file_name=stored.file_name,
        source_file_path=stored.relative_path,
        source_file_type=stored.extension,
        source_file_size=stored.size,
        analysis_status=analysis_status,
        analysis_message=analysis_message,
        processing_status="pending",
        processing_message="Обработка файла...",
    )
    db.add(document)
    db.flush()
    if auto_analyze and analysis_status == "pending":
        run = DocumentAnalysisRun(
            project_id=project.id,
            document_id=document.id,
            user_id=user.id,
            status="pending",
            options=dict(DEFAULT_OPTIONS),
            current_step="pending",
            progress_message="Запуск автоматического анализа...",
        )
        db.add(run)
        db.flush()
        run_id_to_start = run.id
    write_audit(
        db,
        entity_type="normative_document",
        entity_id=str(document.id),
        action="upload",
        user_id=user.id,
        project_id=project.id,
        payload={
            "number": document.number,
            "title": document.title,
            "file_name": stored.file_name,
            "auto_analyze": bool(run_id_to_start),
        },
    )
    db.commit()
    db.refresh(document)
    if run_id_to_start is not None:
        if not _enqueue_analysis(run_id_to_start):
            db.refresh(document)
    else:
        if not _enqueue_processing(document.id):
            db.refresh(document)
    return NormativeDocumentOut.model_validate(document)


@router.post(
    "/projects/{project_id}/stage2/documents/{document_id}/file",
    response_model=NormativeDocumentOut,
)
async def attach_document_file(
    project_id: int,
    document_id: int,
    db: DbSession,
    user: CurrentUser,
    file: Annotated[UploadFile, File()],
) -> NormativeDocumentOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    document = db.get(NormativeDocument, document_id)
    if document is None or document.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Документ корпуса не найден"
        )
    try:
        stored = await run_in_threadpool(
            save_upload_stream, project.id, file.filename, file.file
        )
    except DocumentParseError as exc:
        raise _validation_error([str(exc)]) from exc
    previous_path = document.source_file_path
    previous_extracted_path = document.extracted_text_path
    document.source_file_name = stored.file_name
    document.source_file_path = stored.relative_path
    document.source_file_type = stored.extension
    document.source_file_size = stored.size
    document.analysis_status = "not_started"
    document.analysis_message = ""
    document.analyzed_at = None
    document.processing_status = "pending"
    document.processing_message = "Обработка файла..."
    document.extracted_text_path = None
    document.updated_at = utcnow()
    write_audit(
        db,
        entity_type="normative_document",
        entity_id=str(document.id),
        action="attach_file",
        user_id=user.id,
        project_id=project.id,
        payload={"file_name": stored.file_name},
    )
    db.commit()
    db.refresh(document)
    delete_stored_file(previous_path)
    delete_stored_file(previous_extracted_path)
    if previous_path:
        delete_stored_file(extracted_blocks_relative_path(previous_path))
    if not _enqueue_processing(document.id):
        db.refresh(document)
    return NormativeDocumentOut.model_validate(document)


@router.post(
    "/projects/{project_id}/stage2/documents/{document_id}/analyze",
    response_model=DocumentAnalysisRunOut,
    status_code=status.HTTP_202_ACCEPTED,
)
def analyze_document(
    project_id: int,
    document_id: int,
    payload: Stage2AnalysisOptionsIn,
    db: DbSession,
    user: CurrentUser,
) -> DocumentAnalysisRunOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    document = db.get(NormativeDocument, document_id)
    if document is None or document.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Документ корпуса не найден"
        )
    if not document.source_file_path:
        raise _validation_error(["К документу не прикреплён файл"])
    run = _start_analysis_run(
        db, project.id, document, user, payload.model_dump()
    )
    if not _enqueue_analysis(run.id):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Не удалось поставить задачу анализа в очередь. Проверьте доступность брокера сообщений.",
        )
    return _analysis_run_out(run)


@router.get(
    "/projects/{project_id}/stage2/analysis-runs/{run_id}",
    response_model=DocumentAnalysisRunOut,
)
def get_analysis_run(
    project_id: int, run_id: int, db: DbSession, user: CurrentUser
) -> DocumentAnalysisRunOut:
    project, _ = get_project_access(db, project_id, user)
    run = db.get(DocumentAnalysisRun, run_id)
    if run is None or run.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Запуск анализа не найден"
        )
    return _analysis_run_out(run)


@router.get(
    "/projects/{project_id}/stage2/documents/{document_id}/analysis-runs",
    response_model=list[DocumentAnalysisRunOut],
)
def list_document_analysis_runs(
    project_id: int, document_id: int, db: DbSession, user: CurrentUser
) -> list[DocumentAnalysisRunOut]:
    project, _ = get_project_access(db, project_id, user)
    document = db.get(NormativeDocument, document_id)
    if document is None or document.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Документ корпуса не найден"
        )
    runs = (
        db.query(DocumentAnalysisRun)
        .filter(
            DocumentAnalysisRun.project_id == project.id,
            DocumentAnalysisRun.document_id == document.id,
        )
        .order_by(DocumentAnalysisRun.id.desc())
        .all()
    )
    return [_analysis_run_out(run) for run in runs]


@router.get(
    "/projects/{project_id}/stage2/requirements",
    response_model=list[NormativeRequirementOut],
)
def list_requirements(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    category: str | None = Query(default=None),
    requirement_type: str | None = Query(default=None, alias="type"),
    search: str | None = Query(default=None),
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[NormativeRequirementOut]:
    project, _ = get_project_access(db, project_id, user)
    if category is not None and category not in REQUIREMENT_CATEGORIES:
        raise _validation_error(["Категория требования должна быть А, Б, В или Г"])
    if requirement_type is not None and requirement_type not in REQUIREMENT_TYPES:
        raise _validation_error(
            ["Тип требования должен быть condition, function или organization"]
        )
    query = db.query(NormativeRequirement).filter(
        NormativeRequirement.project_id == project.id
    )
    if category is not None:
        query = query.filter(NormativeRequirement.category == category)
    if requirement_type is not None:
        query = query.filter(NormativeRequirement.requirement_type == requirement_type)
    records = query.order_by(NormativeRequirement.code, NormativeRequirement.id).all()
    titles = {
        row[0]: row[1]
        for row in db.query(NormativeDocument.id, NormativeDocument.title)
        .filter(NormativeDocument.project_id == project.id)
        .all()
    }
    result = [_requirement_out(item, titles.get(item.document_id)) for item in records]
    needle = _strip_text(search).lower()
    if needle:
        result = [
            item
            for item in result
            if any(
                needle in value.lower()
                for value in (
                    item.code,
                    item.modality,
                    item.addressee,
                    item.action,
                    item.condition_text,
                    item.source_edition,
                    item.source_point,
                    item.notes,
                    item.category_d_basis or "",
                    " ".join(item.candidate_attributes or []),
                    item.document_title or "",
                    item.category,
                    item.requirement_type,
                )
            )
        ]
    set_total_count(response, len(result))
    page, _ = slice_page(result, limit, offset)
    return page


@router.post(
    "/projects/{project_id}/stage2/requirements",
    response_model=NormativeRequirementOut,
    status_code=status.HTTP_201_CREATED,
)
def create_requirement(
    project_id: int,
    payload: NormativeRequirementCreate,
    db: DbSession,
    user: CurrentUser,
) -> NormativeRequirementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    code = _strip_text(data.get("code"))
    data["code"] = code or next_requirement_code(db, project.id)
    for field in REQUIREMENT_STRING_FIELDS:
        data[field] = _strip_text(data.get(field))
    data["category_d_basis"] = _optional_text(data.get("category_d_basis"))
    data["function_agent"] = _optional_text(data.get("function_agent"))
    data["org_details"] = _normalize_org_details(data.get("org_details"))
    candidates, candidate_errors = normalize_string_list(
        data.get("candidate_attributes"), "Кандидаты в атрибуты"
    )
    data["candidate_attributes"] = candidates
    if data.get("details") is None:
        data["details"] = {}
    if data.get("processing_result") is None:
        data["processing_result"] = "new"
    errors = candidate_errors + validate_requirement(db, project.id, data)
    if errors:
        raise _validation_error(errors)

    requirement = NormativeRequirement(project_id=project.id, **data)
    db.add(requirement)
    db.flush()
    write_audit(
        db,
        entity_type="normative_requirement",
        entity_id=str(requirement.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": requirement.code, "category": requirement.category},
    )
    db.commit()
    db.refresh(requirement)
    return _requirement_out(requirement, _document_title(db, requirement.document_id))


@router.patch("/stage2/requirements/{requirement_id}", response_model=NormativeRequirementOut)
def update_requirement(
    requirement_id: int,
    payload: NormativeRequirementUpdate,
    db: DbSession,
    user: CurrentUser,
) -> NormativeRequirementOut:
    requirement, role = _get_requirement(db, requirement_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data: dict = {field: getattr(requirement, field) for field in REQUIREMENT_FIELDS}
    for field, value in updates.items():
        data[field] = value
    data["code"] = _strip_text(data.get("code"))
    for field in REQUIREMENT_STRING_FIELDS:
        data[field] = _strip_text(data.get(field))
    data["category_d_basis"] = _optional_text(data.get("category_d_basis"))
    data["function_agent"] = _optional_text(data.get("function_agent"))
    data["org_details"] = _normalize_org_details(data.get("org_details"))
    candidates, candidate_errors = normalize_string_list(
        data.get("candidate_attributes"), "Кандидаты в атрибуты"
    )
    data["candidate_attributes"] = candidates
    if data.get("details") is None:
        data["details"] = {}
    if data.get("processing_result") is None:
        data["processing_result"] = "new"
    errors = candidate_errors + validate_requirement(
        db, requirement.project_id, data, requirement_id=requirement.id
    )
    if errors:
        raise _validation_error(errors)

    for field in REQUIREMENT_FIELDS:
        setattr(requirement, field, data[field])
    requirement.updated_at = utcnow()
    write_audit(
        db,
        entity_type="normative_requirement",
        entity_id=str(requirement.id),
        action="update",
        user_id=user.id,
        project_id=requirement.project_id,
        payload={"code": requirement.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(requirement)
    return _requirement_out(requirement, _document_title(db, requirement.document_id))


@router.delete(
    "/stage2/requirements/{requirement_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_requirement(requirement_id: int, db: DbSession, user: CurrentUser) -> None:
    requirement, role = _get_requirement(db, requirement_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    db.query(DoubleCodingEntry).filter(
        DoubleCodingEntry.requirement_id == requirement.id
    ).delete(synchronize_session="fetch")
    db.query(NormativeStatement).filter(
        NormativeStatement.requirement_id == requirement.id
    ).update({NormativeStatement.requirement_id: None}, synchronize_session="fetch")
    db.query(NormativeGap).filter(
        NormativeGap.requirement_id == requirement.id
    ).update({NormativeGap.requirement_id: None}, synchronize_session="fetch")
    write_audit(
        db,
        entity_type="normative_requirement",
        entity_id=str(requirement.id),
        action="delete",
        user_id=user.id,
        project_id=requirement.project_id,
        payload={"code": requirement.code},
    )
    db.delete(requirement)
    db.commit()


@router.post(
    "/projects/{project_id}/stage2/requirements/{requirement_id}/add-parameter",
    response_model=RequirementAddParameterOut,
    status_code=status.HTTP_201_CREATED,
)
def add_parameter_from_requirement(
    project_id: int,
    requirement_id: int,
    payload: RequirementAddParameterIn,
    db: DbSession,
    user: CurrentUser,
) -> RequirementAddParameterOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    requirement = db.get(NormativeRequirement, requirement_id)
    if requirement is None or requirement.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Требование не найдено в проекте",
        )
    classification = (
        db.query(Classification)
        .filter(Classification.project_id == project.id)
        .order_by(Classification.updated_at.desc(), Classification.id.desc())
        .first()
    )
    if classification is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Сначала создайте классификацию параметров в проекте",
        )
    try:
        parameter, feedback = enrich_classification(
            db,
            classification,
            user,
            parameter_data=payload.parameter.model_dump(),
            origin_stage="2",
            origin_ref=requirement.code,
            reason=payload.reason,
            feedback={"to_stage": "1"},
        )
    except ClassificationError as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc

    requirement.processing_result = "parameter_added"
    requirement.updated_at = utcnow()
    write_audit(
        db,
        entity_type="normative_requirement",
        entity_id=str(requirement.id),
        action="add_parameter",
        user_id=user.id,
        project_id=project.id,
        payload={
            "requirement_code": requirement.code,
            "parameter_code": parameter.code,
            "classification_id": classification.id,
        },
    )
    db.commit()
    db.refresh(parameter)
    db.refresh(requirement)
    feedback_out: FeedbackOut | None = None
    if feedback is not None:
        db.refresh(feedback)
        feedback_out = _feedback_out(db, feedback)
    return RequirementAddParameterOut(
        parameter=ParameterOut.model_validate(parameter),
        feedback=feedback_out,
        classification_status=classification.status,
        requirement=_requirement_out(
            requirement, _document_title(db, requirement.document_id)
        ),
    )


@router.get(
    "/projects/{project_id}/stage2/coding", response_model=list[CodingEntryOut]
)
def list_coding_entries(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[CodingEntryOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(DoubleCodingEntry).filter(DoubleCodingEntry.project_id == project.id)
    set_total_count(response, query.count())
    entries = query.order_by(DoubleCodingEntry.id).offset(offset).limit(limit).all()
    requirement_ids = {entry.requirement_id for entry in entries}
    codes = {
        row[0]: row[1]
        for row in db.query(NormativeRequirement.id, NormativeRequirement.code)
        .filter(NormativeRequirement.id.in_(requirement_ids))
        .all()
    } if requirement_ids else {}
    return [_coding_out(entry, codes.get(entry.requirement_id, "")) for entry in entries]


@router.post(
    "/projects/{project_id}/stage2/coding", response_model=CodingEntryOut
)
def save_coding_entry(
    project_id: int,
    payload: CodingEntryCreate,
    db: DbSession,
    user: CurrentUser,
) -> CodingEntryOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    errors: list[str] = []
    coder1 = _strip_text(payload.coder1_category)
    coder2 = _strip_text(payload.coder2_category)
    if coder1 not in REQUIREMENT_CATEGORIES:
        errors.append("Категория кодировщика 1 должна быть А, Б, В или Г")
    if coder2 not in REQUIREMENT_CATEGORIES:
        errors.append("Категория кодировщика 2 должна быть А, Б, В или Г")
    if errors:
        raise _validation_error(errors)
    requirement = db.get(NormativeRequirement, payload.requirement_id)
    if requirement is None or requirement.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Требование не найдено в проекте",
        )
    comment = _optional_text(payload.comment)
    entry = (
        db.query(DoubleCodingEntry)
        .filter(
            DoubleCodingEntry.project_id == project.id,
            DoubleCodingEntry.requirement_id == requirement.id,
        )
        .first()
    )
    action = "update"
    if entry is None:
        entry = DoubleCodingEntry(
            project_id=project.id,
            requirement_id=requirement.id,
            coder1_category=coder1,
            coder2_category=coder2,
            match=coder1 == coder2,
            comment=comment,
        )
        db.add(entry)
        action = "create"
    else:
        entry.coder1_category = coder1
        entry.coder2_category = coder2
        entry.match = coder1 == coder2
        entry.comment = comment
        entry.updated_at = utcnow()
    db.flush()
    write_audit(
        db,
        entity_type="double_coding_entry",
        entity_id=str(entry.id),
        action=action,
        user_id=user.id,
        project_id=project.id,
        payload={
            "requirement_code": requirement.code,
            "coder1_category": coder1,
            "coder2_category": coder2,
        },
    )
    db.commit()
    db.refresh(entry)
    return _coding_out(entry, requirement.code)


@router.delete("/stage2/coding/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_coding_entry(entry_id: int, db: DbSession, user: CurrentUser) -> None:
    entry, role = _get_coding_entry(db, entry_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="double_coding_entry",
        entity_id=str(entry.id),
        action="delete",
        user_id=user.id,
        project_id=entry.project_id,
        payload={"requirement_id": entry.requirement_id},
    )
    db.delete(entry)
    db.commit()


@router.get(
    "/projects/{project_id}/stage2/coding/summary",
    response_model=CodingSummaryOut,
)
def get_coding_summary(
    project_id: int, db: DbSession, user: CurrentUser
) -> CodingSummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return CodingSummaryOut(**coding_summary(db, project.id))


@router.get(
    "/projects/{project_id}/stage2/completeness",
    response_model=CompletenessOut,
)
def get_completeness(
    project_id: int, db: DbSession, user: CurrentUser
) -> CompletenessOut:
    project, _ = get_project_access(db, project_id, user)
    return CompletenessOut(**completeness_metrics(db, project.id))


@router.get(
    "/projects/{project_id}/stage2/statements",
    response_model=list[NormativeStatementOut],
)
def list_statements(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[NormativeStatementOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(NormativeStatement).filter(NormativeStatement.project_id == project.id)
    set_total_count(response, query.count())
    statements = (
        query.order_by(NormativeStatement.code, NormativeStatement.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    codes = _requirement_codes(db, project.id)
    return [_statement_out(item, codes.get(item.requirement_id)) for item in statements]


@router.post(
    "/projects/{project_id}/stage2/statements",
    response_model=NormativeStatementOut,
    status_code=status.HTTP_201_CREATED,
)
def create_statement(
    project_id: int,
    payload: NormativeStatementCreate,
    db: DbSession,
    user: CurrentUser,
) -> NormativeStatementOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    if not _strip_text(data.get("code")):
        data["code"] = next_statement_code(db, project.id)
    normalized, errors = validate_statement(db, project.id, data)
    if errors:
        raise _validation_error(errors)
    statement = NormativeStatement(project_id=project.id, **normalized)
    db.add(statement)
    db.flush()
    requirement = (
        db.get(NormativeRequirement, statement.requirement_id)
        if statement.requirement_id is not None
        else None
    )
    if requirement is not None:
        complete_requirement(db, requirement, "statement_created")
    write_audit(
        db,
        entity_type="normative_statement",
        entity_id=str(statement.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "code": statement.code,
            "requirement_code": requirement.code if requirement is not None else None,
        },
    )
    db.commit()
    db.refresh(statement)
    return _statement_out(
        statement, requirement.code if requirement is not None else None
    )


@router.patch(
    "/stage2/statements/{statement_id}", response_model=NormativeStatementOut
)
def update_statement(
    statement_id: int,
    payload: NormativeStatementUpdate,
    db: DbSession,
    user: CurrentUser,
) -> NormativeStatementOut:
    statement, role = _get_statement(db, statement_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data: dict = {field: getattr(statement, field) for field in STATEMENT_FIELDS}
    for field, value in updates.items():
        data[field] = value
    normalized, errors = validate_statement(
        db, statement.project_id, data, statement_id=statement.id
    )
    if errors:
        raise _validation_error(errors)
    old_requirement_id = statement.requirement_id
    new_requirement_id = normalized["requirement_id"]
    if old_requirement_id != new_requirement_id and old_requirement_id is not None:
        remaining = (
            db.query(NormativeStatement)
            .filter(
                NormativeStatement.requirement_id == old_requirement_id,
                NormativeStatement.id != statement.id,
            )
            .first()
        )
        if remaining is None:
            reset_requirement_result(db, db.get(NormativeRequirement, old_requirement_id))
    for field in STATEMENT_FIELDS:
        setattr(statement, field, normalized[field])
    statement.updated_at = utcnow()
    requirement = (
        db.get(NormativeRequirement, new_requirement_id)
        if new_requirement_id is not None
        else None
    )
    if requirement is not None and new_requirement_id != old_requirement_id:
        complete_requirement(db, requirement, "statement_created")
    write_audit(
        db,
        entity_type="normative_statement",
        entity_id=str(statement.id),
        action="update",
        user_id=user.id,
        project_id=statement.project_id,
        payload={"code": statement.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(statement)
    return _statement_out(statement, requirement.code if requirement is not None else None)


@router.delete(
    "/stage2/statements/{statement_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_statement(statement_id: int, db: DbSession, user: CurrentUser) -> None:
    statement, role = _get_statement(db, statement_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    requirement_id = statement.requirement_id
    project_id = statement.project_id
    code = statement.code
    db.delete(statement)
    db.flush()
    if requirement_id is not None:
        remaining = (
            db.query(NormativeStatement)
            .filter(NormativeStatement.requirement_id == requirement_id)
            .first()
        )
        if remaining is None:
            requirement = db.get(NormativeRequirement, requirement_id)
            if requirement is not None and requirement.processing_result == "statement_created":
                reset_requirement_result(db, requirement)
    write_audit(
        db,
        entity_type="normative_statement",
        entity_id=str(statement_id),
        action="delete",
        user_id=user.id,
        project_id=project_id,
        payload={"code": code},
    )
    db.commit()


@router.get(
    "/projects/{project_id}/stage2/gaps", response_model=list[NormativeGapOut]
)
def list_gaps(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[NormativeGapOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(NormativeGap).filter(NormativeGap.project_id == project.id)
    set_total_count(response, query.count())
    gaps = (
        query.order_by(NormativeGap.code, NormativeGap.id).offset(offset).limit(limit).all()
    )
    codes = _requirement_codes(db, project.id)
    return [_gap_out(item, codes.get(item.requirement_id)) for item in gaps]


@router.post(
    "/projects/{project_id}/stage2/gaps",
    response_model=NormativeGapOut,
    status_code=status.HTTP_201_CREATED,
)
def create_gap(
    project_id: int,
    payload: NormativeGapCreate,
    db: DbSession,
    user: CurrentUser,
) -> NormativeGapOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    data = payload.model_dump()
    if not _strip_text(data.get("code")):
        data["code"] = next_gap_code(db, project.id)
    normalized, errors = validate_gap(db, project.id, data)
    if errors:
        raise _validation_error(errors)
    gap = NormativeGap(project_id=project.id, **normalized)
    db.add(gap)
    db.flush()
    requirement = (
        db.get(NormativeRequirement, gap.requirement_id)
        if gap.requirement_id is not None
        else None
    )
    write_audit(
        db,
        entity_type="normative_gap",
        entity_id=str(gap.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "code": gap.code,
            "decision": gap.decision,
            "requirement_code": requirement.code if requirement is not None else None,
        },
    )
    db.commit()
    db.refresh(gap)
    return _gap_out(gap, requirement.code if requirement is not None else None)


@router.patch("/stage2/gaps/{gap_id}", response_model=NormativeGapOut)
def update_gap(
    gap_id: int,
    payload: NormativeGapUpdate,
    db: DbSession,
    user: CurrentUser,
) -> NormativeGapOut:
    gap, role = _get_gap(db, gap_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data: dict = {field: getattr(gap, field) for field in GAP_FIELDS}
    for field, value in updates.items():
        data[field] = value
    normalized, errors = validate_gap(db, gap.project_id, data, gap_id=gap.id)
    if errors:
        raise _validation_error(errors)
    for field in GAP_FIELDS:
        setattr(gap, field, normalized[field])
    gap.updated_at = utcnow()
    requirement = (
        db.get(NormativeRequirement, gap.requirement_id)
        if gap.requirement_id is not None
        else None
    )
    write_audit(
        db,
        entity_type="normative_gap",
        entity_id=str(gap.id),
        action="update",
        user_id=user.id,
        project_id=gap.project_id,
        payload={"code": gap.code, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(gap)
    return _gap_out(gap, requirement.code if requirement is not None else None)


@router.delete("/stage2/gaps/{gap_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_gap(gap_id: int, db: DbSession, user: CurrentUser) -> None:
    gap, role = _get_gap(db, gap_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="normative_gap",
        entity_id=str(gap.id),
        action="delete",
        user_id=user.id,
        project_id=gap.project_id,
        payload={"code": gap.code},
    )
    db.delete(gap)
    db.commit()


@router.get(
    "/projects/{project_id}/stage2/stakeholders",
    response_model=list[StakeholderOut],
)
def list_stakeholders(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[StakeholderOut]:
    project, _ = get_project_access(db, project_id, user)
    query = db.query(Stakeholder).filter(Stakeholder.project_id == project.id)
    set_total_count(response, query.count())
    stakeholders = (
        query.order_by(Stakeholder.name, Stakeholder.id).offset(offset).limit(limit).all()
    )
    return [_stakeholder_out(item, project.id) for item in stakeholders]


@router.post(
    "/projects/{project_id}/stage2/stakeholders",
    response_model=StakeholderOut,
    status_code=status.HTTP_201_CREATED,
)
def create_stakeholder(
    project_id: int,
    payload: StakeholderCreate,
    db: DbSession,
    user: CurrentUser,
) -> StakeholderOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    normalized, errors = validate_stakeholder(db, project.id, payload.model_dump())
    if errors:
        raise _validation_error(errors)
    stakeholder = Stakeholder(project_id=project.id, **normalized)
    db.add(stakeholder)
    db.flush()
    write_audit(
        db,
        entity_type="stakeholder",
        entity_id=str(stakeholder.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={
            "name": stakeholder.name,
            "stakeholder_class": stakeholder.stakeholder_class,
        },
    )
    db.commit()
    db.refresh(stakeholder)
    return _stakeholder_out(stakeholder, project.id)


@router.patch("/stage2/stakeholders/{stakeholder_id}", response_model=StakeholderOut)
def update_stakeholder(
    stakeholder_id: int,
    payload: StakeholderUpdate,
    db: DbSession,
    user: CurrentUser,
) -> StakeholderOut:
    stakeholder, role = _get_stakeholder(db, stakeholder_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    updates = payload.model_dump(exclude_unset=True)
    data: dict = {field: getattr(stakeholder, field) for field in STAKEHOLDER_FIELDS}
    for field, value in updates.items():
        data[field] = value
    normalized, errors = validate_stakeholder(
        db, stakeholder.project_id, data, stakeholder_id=stakeholder.id
    )
    if errors:
        raise _validation_error(errors)
    for field in STAKEHOLDER_FIELDS:
        setattr(stakeholder, field, normalized[field])
    stakeholder.significance = normalized["significance"]
    stakeholder.stakeholder_class = normalized["stakeholder_class"]
    stakeholder.updated_at = utcnow()
    write_audit(
        db,
        entity_type="stakeholder",
        entity_id=str(stakeholder.id),
        action="update",
        user_id=user.id,
        project_id=stakeholder.project_id,
        payload={"name": stakeholder.name, "fields": sorted(updates)},
    )
    db.commit()
    db.refresh(stakeholder)
    return _stakeholder_out(stakeholder, stakeholder.project_id)


@router.delete(
    "/stage2/stakeholders/{stakeholder_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_stakeholder(
    stakeholder_id: int, db: DbSession, user: CurrentUser
) -> None:
    stakeholder, role = _get_stakeholder(db, stakeholder_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    write_audit(
        db,
        entity_type="stakeholder",
        entity_id=str(stakeholder.id),
        action="delete",
        user_id=user.id,
        project_id=stakeholder.project_id,
        payload={"name": stakeholder.name},
    )
    db.delete(stakeholder)
    db.commit()


@router.get(
    "/projects/{project_id}/stage2/summary", response_model=Stage2SummaryOut
)
def get_stage2_summary(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage2SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return Stage2SummaryOut(**stage2_summary(db, project))


@router.post(
    "/projects/{project_id}/stage2/approve", response_model=Stage2ApproveOut
)
def approve_stage2_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> Stage2ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, MANAGE_MESSAGE)
    try:
        progress = approve_stage2(db, project, user)
    except Stage2Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "2", "version": "1.0.0"},
    )
    db.commit()
    db.refresh(progress)
    stored = progress.criteria if isinstance(progress.criteria, dict) else {}
    return Stage2ApproveOut(
        stage=progress.stage,
        status=progress.status,
        version=stored.get("version"),
        criteria=stored.get("criteria", []),
        snapshot=stored.get("snapshot"),
        approved_by_id=progress.approved_by_id,
        approved_at=progress.approved_at,
        updated_at=progress.updated_at,
    )


@router.get("/projects/{project_id}/stage2/export")
def export_stage2(
    project_id: int, db: DbSession, user: CurrentUser
) -> dict:
    project, _ = get_project_access(db, project_id, user)
    return stage2_export(db, project)


__all__ = ["router"]
