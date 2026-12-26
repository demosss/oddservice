import json

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, DbSession, ensure_role, get_project_access
from app.api.pagination import (
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    set_total_count,
    slice_page,
)
from app.core.roles import CONTRIBUTE_ROLES, EDIT_ROLES, MANAGE_ROLES
from app.db.models import (
    ArgumentNode,
    ChangeRecord,
    EvidenceItem,
    GapJustification,
    NestingCheck,
    Project,
    SafetyCaseDocument,
    StageExpertReview,
    StatControlPeriod,
    SupervisionAction,
)
from app.schemas.stage10 import (
    ArgumentChecksOut,
    ArgumentConfidenceOut,
    ArgumentNodeCreate,
    ArgumentNodeOut,
    ArgumentNodeUpdate,
    ArgumentSensitivityOut,
    ChangeRecordCreate,
    ChangeRecordOut,
    ChangeRecordUpdate,
    EvidenceItemCreate,
    EvidenceItemOut,
    EvidenceItemUpdate,
    EvidenceMatrixOut,
    EvidenceMatrixRow,
    GapJustificationCreate,
    GapJustificationOut,
    GapJustificationUpdate,
    NestingCheckCreate,
    NestingCheckOut,
    NestingCheckUpdate,
    NestingEvaluateIn,
    NestingEvaluateOut,
    ReviewCreate,
    ReviewOut,
    ReviewUpdate,
    SafetyCaseDocumentCreate,
    SafetyCaseDocumentOut,
    SafetyCaseDocumentUpdate,
    Stage10ApproveIn,
    Stage10ApproveOut,
    Stage10SummaryOut,
    StatControlComputeIn,
    StatControlComputeOut,
    StatControlCreate,
    StatControlOut,
    StatControlUpdate,
    SupervisionActionCreate,
    SupervisionActionOut,
    SupervisionActionUpdate,
    TraceabilityOut,
)
from app.services.audit import write_audit
from app.services.stage10 import (
    DEFAULT_C_TARGET,
    EVIDENCE_CLASS_LABELS,
    Stage10Error,
    aggregate_confidence,
    approve_stage10,
    argument_node_to_dict,
    change_record_to_dict,
    check_gsn_rules,
    compute_stat_control,
    compute_traceability,
    create_argument_node,
    create_change_record,
    create_evidence_item,
    create_gap_justification,
    create_nesting_check,
    create_review,
    create_safety_case_document,
    create_stat_control,
    create_supervision_action,
    evaluate_nesting,
    evidence_item_to_dict,
    gap_justification_to_dict,
    generate_safety_case_documents,
    list_argument_nodes,
    list_change_records,
    list_evidence_items,
    list_gap_justifications,
    list_nesting_checks,
    list_reviews,
    list_safety_case_documents,
    list_stat_control,
    list_supervision_actions,
    nesting_check_to_dict,
    review_to_dict,
    safety_case_document_to_dict,
    sensitivity_analysis,
    stage10_approve_result,
    stage10_approved,
    stage10_summary,
    stat_control_to_dict,
    supervision_action_to_dict,
    update_argument_node,
    update_change_record,
    update_evidence_item,
    update_gap_justification,
    update_nesting_check,
    update_review,
    update_safety_case_document,
    update_stat_control,
    update_supervision_action,
)

router = APIRouter(tags=["stage10"])

EDIT_MESSAGE = "Изменять данные этапа 10 могут владелец, руководитель и аналитик"
REVIEW_MESSAGE = "Оставлять и закрывать замечания могут владелец, руководитель, аналитик, эксперт и рецензент"
APPROVE_MESSAGE = "Утверждать этап 10 могут владелец и руководитель проекта"
BASE = "/projects/{project_id}/stage10"


def _validation_error(errors: list[str]) -> HTTPException:
    text = ". ".join(error.rstrip(".") for error in errors if error)
    if text and not text.endswith("."):
        text += "."
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=text)


def _c_target(project: Project) -> float:
    settings = project.settings if isinstance(project.settings, dict) else {}
    stage10 = settings.get("stage10") if isinstance(settings.get("stage10"), dict) else {}
    value = stage10.get("c_target")
    try:
        number = float(value)
    except (TypeError, ValueError):
        return DEFAULT_C_TARGET
    return number if 0.0 < number <= 1.0 else DEFAULT_C_TARGET


def _require_node(db: Session, node_id: int, project: Project) -> ArgumentNode:
    record = db.get(ArgumentNode, node_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Вершина аргумента не найдена")
    return record


def _require_evidence(db: Session, item_id: int, project: Project) -> EvidenceItem:
    record = db.get(EvidenceItem, item_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Свидетельство не найдено")
    return record


def _require_gap_justification(db: Session, record_id: int, project: Project) -> GapJustification:
    record = db.get(GapJustification, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Обоснование пробела не найдено")
    return record


def _require_document(db: Session, document_id: int, project: Project) -> SafetyCaseDocument:
    record = db.get(SafetyCaseDocument, document_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Документ комплекта не найден")
    return record


def _require_nesting(db: Session, record_id: int, project: Project) -> NestingCheck:
    record = db.get(NestingCheck, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Проверка вложенности не найдена")
    return record


def _require_supervision(db: Session, record_id: int, project: Project) -> SupervisionAction:
    record = db.get(SupervisionAction, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Действие модели надзора не найдено")
    return record


def _require_stat_control(db: Session, record_id: int, project: Project) -> StatControlPeriod:
    record = db.get(StatControlPeriod, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Период статистического контроля не найден")
    return record


def _require_change(db: Session, record_id: int, project: Project) -> ChangeRecord:
    record = db.get(ChangeRecord, record_id)
    if record is None or record.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Запись изменения не найдена")
    return record


def _require_review(db: Session, review_id: int, project: Project) -> StageExpertReview:
    record = db.get(StageExpertReview, review_id)
    if record is None or record.project_id != project.id or record.stage != "10":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Замечание рецензирования не найдено")
    return record


# ---------------------------------------------------------------------------
# Аргумент безопасности (шаг 10.1, форма 10.1)
# ---------------------------------------------------------------------------


@router.get(BASE + "/argument-nodes", response_model=list[ArgumentNodeOut])
def get_argument_nodes(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[ArgumentNodeOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        ArgumentNodeOut(**argument_node_to_dict(item))
        for item in list_argument_nodes(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/argument-nodes", response_model=ArgumentNodeOut, status_code=status.HTTP_201_CREATED)
def create_argument_node_route(
    project_id: int, payload: ArgumentNodeCreate, db: DbSession, user: CurrentUser
) -> ArgumentNodeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        node = create_argument_node(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="argument_node",
        entity_id=str(node.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": node.code, "node_type": node.node_type},
    )
    db.commit()
    db.refresh(node)
    return ArgumentNodeOut(**argument_node_to_dict(node))


@router.patch(BASE + "/argument-nodes/{node_id}", response_model=ArgumentNodeOut)
def update_argument_node_route(
    project_id: int,
    node_id: int,
    payload: ArgumentNodeUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ArgumentNodeOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    node = _require_node(db, node_id, project)
    try:
        node = update_argument_node(db, project, node, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="argument_node",
        entity_id=str(node.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"code": node.code, "fields": sorted(payload.model_dump(exclude_unset=True))},
    )
    db.commit()
    db.refresh(node)
    return ArgumentNodeOut(**argument_node_to_dict(node))


@router.delete(BASE + "/argument-nodes/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_argument_node_route(
    project_id: int, node_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    node = _require_node(db, node_id, project)
    write_audit(
        db,
        entity_type="argument_node",
        entity_id=str(node.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"code": node.code},
    )
    db.delete(node)
    db.commit()


@router.get(BASE + "/argument/checks", response_model=ArgumentChecksOut)
def get_argument_checks(
    project_id: int, db: DbSession, user: CurrentUser
) -> ArgumentChecksOut:
    project, _ = get_project_access(db, project_id, user)
    violations = check_gsn_rules(list_argument_nodes(db, project.id))
    return ArgumentChecksOut(passed=not violations, violations=violations)


@router.get(BASE + "/argument/confidence", response_model=ArgumentConfidenceOut)
def get_argument_confidence(
    project_id: int, db: DbSession, user: CurrentUser
) -> ArgumentConfidenceOut:
    project, _ = get_project_access(db, project_id, user)
    try:
        result = aggregate_confidence(
            list_argument_nodes(db, project.id), list_evidence_items(db, project.id), _c_target(project)
        )
    except Stage10Error as exc:
        raise _validation_error(exc.errors) from exc
    return ArgumentConfidenceOut(**result)


@router.get(BASE + "/argument/sensitivity", response_model=ArgumentSensitivityOut)
def get_argument_sensitivity(
    project_id: int, db: DbSession, user: CurrentUser
) -> ArgumentSensitivityOut:
    project, _ = get_project_access(db, project_id, user)
    try:
        result = sensitivity_analysis(
            list_argument_nodes(db, project.id), list_evidence_items(db, project.id), _c_target(project)
        )
    except Stage10Error as exc:
        raise _validation_error(exc.errors) from exc
    return ArgumentSensitivityOut(**result)


# ---------------------------------------------------------------------------
# Свидетельства (шаг 10.2, форма 10.2)
# ---------------------------------------------------------------------------


@router.get(BASE + "/evidence", response_model=list[EvidenceItemOut])
def get_evidence_items(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[EvidenceItemOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        EvidenceItemOut(**evidence_item_to_dict(item))
        for item in list_evidence_items(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/evidence", response_model=EvidenceItemOut, status_code=status.HTTP_201_CREATED)
def create_evidence_item_route(
    project_id: int, payload: EvidenceItemCreate, db: DbSession, user: CurrentUser
) -> EvidenceItemOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        item = create_evidence_item(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="evidence_item",
        entity_id=str(item.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"code": item.code, "evidence_class": item.evidence_class},
    )
    db.commit()
    db.refresh(item)
    return EvidenceItemOut(**evidence_item_to_dict(item))


@router.patch(BASE + "/evidence/{item_id}", response_model=EvidenceItemOut)
def update_evidence_item_route(
    project_id: int,
    item_id: int,
    payload: EvidenceItemUpdate,
    db: DbSession,
    user: CurrentUser,
) -> EvidenceItemOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    item = _require_evidence(db, item_id, project)
    try:
        item = update_evidence_item(db, project, item, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="evidence_item",
        entity_id=str(item.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"code": item.code, "fields": sorted(payload.model_dump(exclude_unset=True))},
    )
    db.commit()
    db.refresh(item)
    return EvidenceItemOut(**evidence_item_to_dict(item))


@router.delete(BASE + "/evidence/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_evidence_item_route(
    project_id: int, item_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    item = _require_evidence(db, item_id, project)
    write_audit(
        db,
        entity_type="evidence_item",
        entity_id=str(item.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"code": item.code},
    )
    db.delete(item)
    db.commit()


@router.get(BASE + "/evidence/matrix", response_model=EvidenceMatrixOut)
def get_evidence_matrix(
    project_id: int, db: DbSession, user: CurrentUser
) -> EvidenceMatrixOut:
    project, _ = get_project_access(db, project_id, user)
    nodes = list_argument_nodes(db, project.id)
    items = list_evidence_items(db, project.id)
    nodes_by_code = {node.code: node for node in nodes}

    def reachable(code: str, visiting: set[str] | None = None) -> set[str]:
        visiting = visiting or set()
        node = nodes_by_code.get(code)
        if node is None or code in visiting:
            return set()
        visiting.add(code)
        result: set[str] = set()
        if node.node_type == "evidence":
            result.add(code)
        for child in node.supported_by or []:
            result |= reachable(child, visiting)
        visiting.discard(code)
        return result

    goals = [node for node in nodes if node.node_type == "goal"]
    goal_reach = {goal.code: reachable(goal.code) for goal in goals}
    evidence_nodes = {
        node.code: node for node in nodes if node.node_type == "evidence"
    }

    def ref_has(node: ArgumentNode, needle: str) -> bool:
        try:
            text = json.dumps(node.evidence_ref, ensure_ascii=False, default=str) if node.evidence_ref is not None else ""
        except (TypeError, ValueError):
            text = str(node.evidence_ref)
        return needle in text

    rows: list[EvidenceMatrixRow] = []
    linked_goals: set[str] = set()
    for item in items:
        linked = [
            goal.code
            for goal in goals
            if any(
                code == item.code or ref_has(evidence_nodes[code], item.code)
                for code in goal_reach[goal.code]
                if code in evidence_nodes
            )
        ]
        labels = []
        for goal_code in linked:
            linked_goals.add(goal_code)
            goal = nodes_by_code[goal_code]
            labels.append(
                EvidenceMatrixRow(
                    goal_code=goal.code,
                    goal_statement=goal.statement,
                    evidence_code=item.code,
                    title=item.title,
                    evidence_class=item.evidence_class,
                    evidence_class_label=EVIDENCE_CLASS_LABELS.get(item.evidence_class, item.evidence_class),
                    source_stage=item.source_stage,
                    source_form=item.source_form,
                    confidence=item.confidence,
                    confidence_justification=item.confidence_justification,
                    depends_on=item.depends_on or [],
                )
            )
        if labels:
            rows.extend(labels)
        else:
            rows.append(
                EvidenceMatrixRow(
                    goal_code=None,
                    goal_statement="",
                    evidence_code=item.code,
                    title=item.title,
                    evidence_class=item.evidence_class,
                    evidence_class_label=EVIDENCE_CLASS_LABELS.get(item.evidence_class, item.evidence_class),
                    source_stage=item.source_stage,
                    source_form=item.source_form,
                    confidence=item.confidence,
                    confidence_justification=item.confidence_justification,
                    depends_on=item.depends_on or [],
                )
            )
    item_codes = {item.code for item in items}
    standalone_nodes: list[tuple[str, ArgumentNode]] = []
    for code, node in evidence_nodes.items():
        if code in item_codes:
            continue
        if any(ref_has(node, item_code) for item_code in item_codes):
            continue
        standalone_nodes.append((code, node))
    for code, node in standalone_nodes:
        linked = [goal.code for goal in goals if code in goal_reach[goal.code]]
        for goal_code in linked or [None]:
            if goal_code:
                linked_goals.add(goal_code)
            rows.append(
                EvidenceMatrixRow(
                    goal_code=goal_code,
                    goal_statement=nodes_by_code[goal_code].statement if goal_code else "",
                    evidence_code=code,
                    title=node.statement,
                    evidence_class=node.evidence_class or "",
                    evidence_class_label=EVIDENCE_CLASS_LABELS.get(node.evidence_class or "", ""),
                    confidence=node.confidence,
                    confidence_justification=node.confidence_justification,
                )
            )
    goals_without = [
        goal.code
        for goal in goals
        if goal.code not in linked_goals and not any(code in evidence_nodes for code in goal_reach[goal.code])
    ]
    return EvidenceMatrixOut(
        rows=rows,
        evidence_count=len(items) + len(standalone_nodes),
        goals_without_evidence=goals_without,
    )


# ---------------------------------------------------------------------------
# Трассировка (шаг 10.3)
# ---------------------------------------------------------------------------


@router.get(BASE + "/traceability", response_model=TraceabilityOut)
def get_traceability(project_id: int, db: DbSession, user: CurrentUser) -> TraceabilityOut:
    project, _ = get_project_access(db, project_id, user)
    return TraceabilityOut(**compute_traceability(db, project))


# ---------------------------------------------------------------------------
# МО и эквивалентный уровень (шаг 10.4, форма 10.4)
# ---------------------------------------------------------------------------


@router.get(BASE + "/gap-justifications", response_model=list[GapJustificationOut])
def get_gap_justifications(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[GapJustificationOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        GapJustificationOut(**gap_justification_to_dict(item))
        for item in list_gap_justifications(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(
    BASE + "/gap-justifications",
    response_model=GapJustificationOut,
    status_code=status.HTTP_201_CREATED,
)
def create_gap_justification_route(
    project_id: int, payload: GapJustificationCreate, db: DbSession, user: CurrentUser
) -> GapJustificationOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record = create_gap_justification(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="gap_justification",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"gap_id": record.gap_id, "ml_function_code": record.ml_function_code, "decision": record.decision},
    )
    db.commit()
    db.refresh(record)
    return GapJustificationOut(**gap_justification_to_dict(record))


@router.patch(BASE + "/gap-justifications/{record_id}", response_model=GapJustificationOut)
def update_gap_justification_route(
    project_id: int,
    record_id: int,
    payload: GapJustificationUpdate,
    db: DbSession,
    user: CurrentUser,
) -> GapJustificationOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_gap_justification(db, record_id, project)
    try:
        record = update_gap_justification(db, project, record, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="gap_justification",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"decision": record.decision, "regulator_agreed": record.regulator_agreed},
    )
    db.commit()
    db.refresh(record)
    return GapJustificationOut(**gap_justification_to_dict(record))


@router.delete(BASE + "/gap-justifications/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_gap_justification_route(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_gap_justification(db, record_id, project)
    write_audit(
        db,
        entity_type="gap_justification",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"gap_id": record.gap_id, "ml_function_code": record.ml_function_code},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Комплект документов (шаг 10.5, форма 10.5)
# ---------------------------------------------------------------------------


@router.get(BASE + "/safety-case-documents", response_model=list[SafetyCaseDocumentOut])
def get_safety_case_documents(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[SafetyCaseDocumentOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        SafetyCaseDocumentOut(**safety_case_document_to_dict(item))
        for item in list_safety_case_documents(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(
    BASE + "/safety-case-documents",
    response_model=SafetyCaseDocumentOut,
    status_code=status.HTTP_201_CREATED,
)
def create_safety_case_document_route(
    project_id: int, payload: SafetyCaseDocumentCreate, db: DbSession, user: CurrentUser
) -> SafetyCaseDocumentOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record = create_safety_case_document(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="safety_case_document",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number, "version": record.version},
    )
    db.commit()
    db.refresh(record)
    return SafetyCaseDocumentOut(**safety_case_document_to_dict(record))


@router.post(BASE + "/safety-case-documents/generate", response_model=list[SafetyCaseDocumentOut])
def generate_safety_case_documents_route(
    project_id: int, db: DbSession, user: CurrentUser
) -> list[SafetyCaseDocumentOut]:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    records = generate_safety_case_documents(db, project)
    write_audit(
        db,
        entity_type="safety_case_document",
        entity_id=str(project.id),
        action="generate",
        user_id=user.id,
        project_id=project.id,
        payload={"count": len(records)},
    )
    db.commit()
    return [SafetyCaseDocumentOut(**safety_case_document_to_dict(item)) for item in records]


@router.patch(BASE + "/safety-case-documents/{document_id}", response_model=SafetyCaseDocumentOut)
def update_safety_case_document_route(
    project_id: int,
    document_id: int,
    payload: SafetyCaseDocumentUpdate,
    db: DbSession,
    user: CurrentUser,
) -> SafetyCaseDocumentOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_document(db, document_id, project)
    try:
        record = update_safety_case_document(db, project, record, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="safety_case_document",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number, "responsible_role": record.responsible_role},
    )
    db.commit()
    db.refresh(record)
    return SafetyCaseDocumentOut(**safety_case_document_to_dict(record))


@router.delete(BASE + "/safety-case-documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_safety_case_document_route(
    project_id: int, document_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_document(db, document_id, project)
    write_audit(
        db,
        entity_type="safety_case_document",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Повторное одобрение по вложенности (шаг 10.6, форма 10.6)
# ---------------------------------------------------------------------------


@router.get(BASE + "/nesting-checks", response_model=list[NestingCheckOut])
def get_nesting_checks(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[NestingCheckOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        NestingCheckOut(**nesting_check_to_dict(item))
        for item in list_nesting_checks(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/nesting-checks", response_model=NestingCheckOut, status_code=status.HTTP_201_CREATED)
def create_nesting_check_route(
    project_id: int, payload: NestingCheckCreate, db: DbSession, user: CurrentUser
) -> NestingCheckOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record = create_nesting_check(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="nesting_check",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"element_code": record.element_code, "nested": record.nested},
    )
    db.commit()
    db.refresh(record)
    return NestingCheckOut(**nesting_check_to_dict(record))


@router.post(BASE + "/nesting-checks/evaluate", response_model=NestingEvaluateOut)
def evaluate_nesting_route(
    project_id: int, payload: NestingEvaluateIn, db: DbSession, user: CurrentUser
) -> NestingEvaluateOut:
    get_project_access(db, project_id, user)
    return NestingEvaluateOut(**evaluate_nesting(payload.key_attributes, payload.approved_parameters))


@router.patch(BASE + "/nesting-checks/{record_id}", response_model=NestingCheckOut)
def update_nesting_check_route(
    project_id: int,
    record_id: int,
    payload: NestingCheckUpdate,
    db: DbSession,
    user: CurrentUser,
) -> NestingCheckOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_nesting(db, record_id, project)
    try:
        record = update_nesting_check(db, project, record, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="nesting_check",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"element_code": record.element_code, "nested": record.nested},
    )
    db.commit()
    db.refresh(record)
    return NestingCheckOut(**nesting_check_to_dict(record))


@router.delete(BASE + "/nesting-checks/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_nesting_check_route(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_nesting(db, record_id, project)
    write_audit(
        db,
        entity_type="nesting_check",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"element_code": record.element_code},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Надзор и статистический контроль (шаг 10.7, форма 10.7)
# ---------------------------------------------------------------------------


@router.get(BASE + "/supervision-actions", response_model=list[SupervisionActionOut])
def get_supervision_actions(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[SupervisionActionOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        SupervisionActionOut(**supervision_action_to_dict(item))
        for item in list_supervision_actions(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(
    BASE + "/supervision-actions",
    response_model=SupervisionActionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_supervision_action_route(
    project_id: int, payload: SupervisionActionCreate, db: DbSession, user: CurrentUser
) -> SupervisionActionOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record = create_supervision_action(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="supervision_action",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"action": record.action},
    )
    db.commit()
    db.refresh(record)
    return SupervisionActionOut(**supervision_action_to_dict(record))


@router.patch(BASE + "/supervision-actions/{record_id}", response_model=SupervisionActionOut)
def update_supervision_action_route(
    project_id: int,
    record_id: int,
    payload: SupervisionActionUpdate,
    db: DbSession,
    user: CurrentUser,
) -> SupervisionActionOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_supervision(db, record_id, project)
    try:
        record = update_supervision_action(db, project, record, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="supervision_action",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"action": record.action},
    )
    db.commit()
    db.refresh(record)
    return SupervisionActionOut(**supervision_action_to_dict(record))


@router.delete(BASE + "/supervision-actions/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_supervision_action_route(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_supervision(db, record_id, project)
    write_audit(
        db,
        entity_type="supervision_action",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"action": record.action},
    )
    db.delete(record)
    db.commit()


@router.get(BASE + "/stat-control", response_model=list[StatControlOut])
def get_stat_control(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[StatControlOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        StatControlOut(**stat_control_to_dict(item)) for item in list_stat_control(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/stat-control", response_model=StatControlOut, status_code=status.HTTP_201_CREATED)
def create_stat_control_route(
    project_id: int, payload: StatControlCreate, db: DbSession, user: CurrentUser
) -> StatControlOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record = create_stat_control(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stat_control_period",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"period_label": record.period_label, "signal": record.signal},
    )
    db.commit()
    db.refresh(record)
    return StatControlOut(**stat_control_to_dict(record))


@router.post(BASE + "/stat-control/compute", response_model=StatControlComputeOut)
def compute_stat_control_route(
    project_id: int, payload: StatControlComputeIn, db: DbSession, user: CurrentUser
) -> StatControlComputeOut:
    get_project_access(db, project_id, user)
    if payload.lambda0 < 0:
        raise _validation_error(["Расчётная частота λ0 не может быть отрицательной"])
    if payload.t_period <= 0:
        raise _validation_error(["Наработка периода T должна быть положительной"])
    if payload.x_actual < 0:
        raise _validation_error(["Фактическое число событий x не может быть отрицательным"])
    return StatControlComputeOut(
        **compute_stat_control(
            payload.lambda0,
            payload.t_period,
            payload.x_actual,
            payload.k_value,
            payload.h_value,
            payload.previous_c,
        )
    )


@router.patch(BASE + "/stat-control/{record_id}", response_model=StatControlOut)
def update_stat_control_route(
    project_id: int,
    record_id: int,
    payload: StatControlUpdate,
    db: DbSession,
    user: CurrentUser,
) -> StatControlOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_stat_control(db, record_id, project)
    try:
        record = update_stat_control(db, project, record, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stat_control_period",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"period_label": record.period_label, "signal": record.signal},
    )
    db.commit()
    db.refresh(record)
    return StatControlOut(**stat_control_to_dict(record))


@router.delete(BASE + "/stat-control/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_stat_control_route(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_stat_control(db, record_id, project)
    write_audit(
        db,
        entity_type="stat_control_period",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"period_label": record.period_label},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Управление изменениями (шаг 10.8, форма 10.8)
# ---------------------------------------------------------------------------


@router.get(BASE + "/change-records", response_model=list[ChangeRecordOut])
def get_change_records(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[ChangeRecordOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [
        ChangeRecordOut(**change_record_to_dict(item))
        for item in list_change_records(db, project.id)
    ]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/change-records", response_model=ChangeRecordOut, status_code=status.HTTP_201_CREATED)
def create_change_record_route(
    project_id: int, payload: ChangeRecordCreate, db: DbSession, user: CurrentUser
) -> ChangeRecordOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    try:
        record = create_change_record(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="change_record",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number, "change_class": record.change_class},
    )
    db.commit()
    db.refresh(record)
    return ChangeRecordOut(**change_record_to_dict(record))


@router.patch(BASE + "/change-records/{record_id}", response_model=ChangeRecordOut)
def update_change_record_route(
    project_id: int,
    record_id: int,
    payload: ChangeRecordUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ChangeRecordOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_change(db, record_id, project)
    try:
        record = update_change_record(db, project, record, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="change_record",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number, "change_class": record.change_class},
    )
    db.commit()
    db.refresh(record)
    return ChangeRecordOut(**change_record_to_dict(record))


@router.delete(BASE + "/change-records/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_change_record_route(
    project_id: int, record_id: int, db: DbSession, user: CurrentUser
) -> None:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, EDIT_ROLES, EDIT_MESSAGE)
    record = _require_change(db, record_id, project)
    write_audit(
        db,
        entity_type="change_record",
        entity_id=str(record.id),
        action="delete",
        user_id=user.id,
        project_id=project.id,
        payload={"number": record.number},
    )
    db.delete(record)
    db.commit()


# ---------------------------------------------------------------------------
# Рецензирование (шаг 10.9, форма 10.9)
# ---------------------------------------------------------------------------


@router.get(BASE + "/reviews", response_model=list[ReviewOut])
def get_reviews(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    response: Response,
    limit: int = Query(default=DEFAULT_PAGE_LIMIT, ge=1, le=MAX_PAGE_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[ReviewOut]:
    project, _ = get_project_access(db, project_id, user)
    items = [ReviewOut(**review_to_dict(item)) for item in list_reviews(db, project.id)]
    page, total = slice_page(items, limit, offset)
    set_total_count(response, total)
    return page


@router.post(BASE + "/reviews", response_model=ReviewOut, status_code=status.HTTP_201_CREATED)
def create_review_route(
    project_id: int, payload: ReviewCreate, db: DbSession, user: CurrentUser
) -> ReviewOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, REVIEW_MESSAGE)
    try:
        record = create_review(db, project, payload.model_dump())
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_expert_review",
        entity_id=str(record.id),
        action="create",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "10", "remark_type": record.remark_type},
    )
    db.commit()
    db.refresh(record)
    return ReviewOut(**review_to_dict(record))


@router.patch(BASE + "/reviews/{review_id}", response_model=ReviewOut)
def update_review_route(
    project_id: int,
    review_id: int,
    payload: ReviewUpdate,
    db: DbSession,
    user: CurrentUser,
) -> ReviewOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, CONTRIBUTE_ROLES, REVIEW_MESSAGE)
    record = _require_review(db, review_id, project)
    try:
        record = update_review(db, project, record, payload.model_dump(exclude_unset=True))
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    write_audit(
        db,
        entity_type="stage_expert_review",
        entity_id=str(record.id),
        action="update",
        user_id=user.id,
        project_id=project.id,
        payload={"stage": "10", "status": record.status},
    )
    db.commit()
    db.refresh(record)
    return ReviewOut(**review_to_dict(record))


# ---------------------------------------------------------------------------
# Сводка и утверждение этапа 10
# ---------------------------------------------------------------------------


@router.get(BASE + "/summary", response_model=Stage10SummaryOut)
def get_summary(project_id: int, db: DbSession, user: CurrentUser) -> Stage10SummaryOut:
    project, _ = get_project_access(db, project_id, user)
    return Stage10SummaryOut(**stage10_summary(db, project))


@router.post(BASE + "/approve", response_model=Stage10ApproveOut)
def approve_stage10_route(
    project_id: int,
    db: DbSession,
    user: CurrentUser,
    payload: Stage10ApproveIn | None = None,
) -> Stage10ApproveOut:
    project, role = get_project_access(db, project_id, user)
    ensure_role(role, MANAGE_ROLES, APPROVE_MESSAGE)
    if stage10_approved(db, project.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Этап 10 уже утверждён версией 1.0.0",
        )
    approved_version = payload.approved_spec_version if payload is not None else None
    try:
        progress = approve_stage10(db, project, user, approved_version)
    except Stage10Error as exc:
        db.rollback()
        raise _validation_error(exc.errors) from exc
    stored = progress.criteria if isinstance(progress.criteria, dict) else {}
    write_audit(
        db,
        entity_type="stage_progress",
        entity_id=str(progress.id),
        action="approve",
        user_id=user.id,
        project_id=project.id,
        payload={
            "stage": "10",
            "version": "1.0.0",
            "approved_spec_version": stored.get("approved_spec_version"),
        },
    )
    db.commit()
    db.refresh(progress)
    return Stage10ApproveOut(**stage10_approve_result(progress))
