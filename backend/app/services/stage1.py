from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    Checklist,
    ChecklistItem,
    Classification,
    ExpertRound,
    ExpertScore,
    HazardousCondition,
    Parameter,
    Project,
    StageProgress,
    User,
)
from app.services.project_settings import merge_settings
from app.services.stats import kendall_w

HAZARDOUS_OPERATORS = ("≥", "≤", "=", "≠", "in", "not_in")
HAZARDOUS_OPERATOR_ALIASES = {
    ">=": "≥",
    "<=": "≤",
    "!=": "≠",
}

CHECKLIST_ANSWERS = ("covered", "not_applicable")


class Stage1Error(ValueError):
    """Ошибка проверки данных этапа 1."""

    def __init__(self, errors: list[str]):
        self.errors = [error for error in errors if error]
        super().__init__("; ".join(self.errors))

    def error_text(self) -> str:
        text = ". ".join(error.rstrip(".") for error in self.errors)
        if text and not text.endswith("."):
            text += "."
        return text


def effective_settings(project: Project) -> dict[str, Any]:
    """Возвращает эффективные параметры процедур проекта."""
    profile = project.transport_profile
    config = profile.config if profile is not None else {}
    return merge_settings(config, project.settings)


def normalize_operator(operator: Any) -> str | None:
    value = operator.strip() if isinstance(operator, str) else ""
    value = HAZARDOUS_OPERATOR_ALIASES.get(value, value)
    if value in HAZARDOUS_OPERATORS:
        return value
    return None


def validate_hazardous_conditions(
    db: Session, classification_id: int, conditions: Any
) -> tuple[list[dict], list[str]]:
    """Проверяет условия опасного сочетания и возвращает нормализованный список."""
    errors: list[str] = []
    if not isinstance(conditions, list) or len(conditions) == 0:
        return [], ["Укажите хотя бы одно условие опасного сочетания"]
    existing_codes = {
        row[0]
        for row in db.query(Parameter.code)
        .filter(Parameter.classification_id == classification_id)
        .all()
    }
    normalized: list[dict] = []
    for index, item in enumerate(conditions, start=1):
        if not isinstance(item, dict):
            errors.append(f"Условие {index} должно быть объектом")
            continue
        code = item.get("parameter_code")
        code = code.strip() if isinstance(code, str) else ""
        if not code:
            errors.append(f"Условие {index}: укажите параметр")
        elif code not in existing_codes:
            errors.append(f"Условие {index}: параметр «{code}» не найден в классификации")
        raw_operator = (
            item.get("operator").strip() if isinstance(item.get("operator"), str) else ""
        )
        operator = normalize_operator(raw_operator)
        if operator is None:
            errors.append(
                f"Условие {index}: оператор должен быть одним из {', '.join(HAZARDOUS_OPERATORS)}"
            )
        if "value" not in item or item.get("value") is None:
            errors.append(f"Условие {index}: укажите значение")
            value = None
        else:
            value = item.get("value")
        if operator in ("in", "not_in"):
            if not isinstance(value, list) or len(value) == 0:
                errors.append(f"Условие {index}: значение для оператора {operator} должно быть массивом")
            elif any(isinstance(element, dict | list) for element in value):
                errors.append(f"Условие {index}: элементы массива должны быть простыми значениями")
        elif operator is not None and isinstance(value, list | dict):
            errors.append(f"Условие {index}: для оператора {operator} укажите одно значение")
        if code and operator is not None and value is not None:
            normalized.append(
                {"parameter_code": code, "operator": raw_operator, "value": value}
            )
    return normalized, errors


def checklist_item_is_accepted(item: ChecklistItem, parameter_codes: set[str]) -> bool:
    """Пункт принят, если есть ответ «учтено» с существующим параметром или обоснованное «неприменимо»."""
    if item.answer == "covered":
        return bool(item.parameter_code) and item.parameter_code in parameter_codes
    if item.answer == "not_applicable":
        return bool(item.justification and item.justification.strip())
    return False


def validate_item_answer(
    answer: str | None,
    parameter_code: str | None,
    justification: str | None,
    parameter_codes: set[str],
) -> list[str]:
    """Проверяет корректность ответа на пункт контрольного списка."""
    errors: list[str] = []
    if answer is None:
        return errors
    if answer not in CHECKLIST_ANSWERS:
        return ["Ответ должен быть covered или not_applicable"]
    if answer == "covered":
        if not parameter_code:
            errors.append("Для ответа «учтено» укажите идентификатор параметра")
        elif parameter_code not in parameter_codes:
            errors.append(f"Параметр «{parameter_code}» не найден в классификации")
    if answer == "not_applicable":
        if not justification or not justification.strip():
            errors.append("Для ответа «неприменимо» укажите обоснование")
    return errors


CHECKLIST_EXPORT_FORMAT = "oep.checklist"
CHECKLIST_EXPORT_FORMAT_VERSION = 1


def export_checklist(db: Session, checklist: Checklist) -> dict:
    """Формирует переносимое представление контрольного списка без внутренних идентификаторов."""
    items = (
        db.query(ChecklistItem)
        .filter(ChecklistItem.checklist_id == checklist.id)
        .order_by(ChecklistItem.number, ChecklistItem.id)
        .all()
    )
    return {
        "format": CHECKLIST_EXPORT_FORMAT,
        "format_version": CHECKLIST_EXPORT_FORMAT_VERSION,
        "exported_at": utcnow().isoformat(),
        "checklist": {
            "title": checklist.title,
            "source": checklist.source,
        },
        "items": [
            {
                "number": item.number,
                "text": item.text,
                "answer": item.answer,
                "parameter_code": item.parameter_code,
                "justification": item.justification,
                "expert": item.expert,
            }
            for item in items
        ],
    }


def parse_checklist_import(payload: Any, parameter_codes: set[str]) -> tuple[dict, list[str]]:
    """Проверяет JSON контрольного списка и подготавливает данные для создания."""
    if not isinstance(payload, dict):
        return {}, ["Файл импорта должен содержать объект JSON"]

    errors: list[str] = []
    if payload.get("format") != CHECKLIST_EXPORT_FORMAT:
        errors.append("Неверный формат файла: ожидается oep.checklist")
    if payload.get("format_version") != CHECKLIST_EXPORT_FORMAT_VERSION:
        errors.append("Неподдерживаемая версия формата: ожидается 1")

    metadata = payload.get("checklist")
    if not isinstance(metadata, dict):
        errors.append("В файле импорта отсутствует описание контрольного списка")
        metadata = {}
    title = metadata.get("title", "")
    if not isinstance(title, str) or not title.strip():
        errors.append("Укажите название контрольного списка")
        title = title if isinstance(title, str) else ""
    elif len(title.strip()) > 255:
        errors.append("Название контрольного списка не должно превышать 255 символов")
    source = metadata.get("source", "")
    if not isinstance(source, str):
        errors.append("Происхождение контрольного списка должно быть строкой")
        source = ""

    raw_items = payload.get("items")
    if not isinstance(raw_items, list):
        errors.append("В файле импорта отсутствует список пунктов")
        raw_items = []
    elif not raw_items:
        errors.append("Список пунктов в файле импорта пуст")

    items: list[dict] = []
    used_numbers: set[int] = set()
    for index, raw_item in enumerate(raw_items, start=1):
        if not isinstance(raw_item, dict):
            errors.append(f"Пункт {index} должен быть объектом JSON")
            continue

        number = raw_item.get("number")
        if number is not None:
            if isinstance(number, bool) or not isinstance(number, int) or number <= 0:
                errors.append(f"Пункт {index}: номер должен быть положительным целым числом")
                number = None
            elif number in used_numbers:
                errors.append(f"Пункт {index}: номер {number} повторяется")
            else:
                used_numbers.add(number)

        text = raw_item.get("text", "")
        if not isinstance(text, str) or not text.strip():
            errors.append(f"Пункт {index}: укажите текст пункта")
            text = text if isinstance(text, str) else ""

        raw_answer = raw_item.get("answer")
        answer = raw_answer.strip() if isinstance(raw_answer, str) else None
        if raw_answer is not None and not isinstance(raw_answer, str):
            errors.append(f"Пункт {index}: ответ должен быть строкой или null")
        answer = answer or None

        raw_code = raw_item.get("parameter_code")
        parameter_code = raw_code.strip() if isinstance(raw_code, str) else None
        if raw_code is not None and not isinstance(raw_code, str):
            errors.append(f"Пункт {index}: идентификатор параметра должен быть строкой или null")
        parameter_code = parameter_code or None

        raw_justification = raw_item.get("justification")
        justification = raw_justification.strip() if isinstance(raw_justification, str) else None
        if raw_justification is not None and not isinstance(raw_justification, str):
            errors.append(f"Пункт {index}: обоснование должно быть строкой или null")
        justification = justification or None

        raw_expert = raw_item.get("expert")
        expert = raw_expert.strip() if isinstance(raw_expert, str) else None
        if raw_expert is not None and not isinstance(raw_expert, str):
            errors.append(f"Пункт {index}: эксперт должен быть строкой или null")
        elif expert and len(expert) > 255:
            errors.append(f"Пункт {index}: имя эксперта не должно превышать 255 символов")
        expert = expert or None

        if answer is not None:
            answer_errors = validate_item_answer(answer, parameter_code, justification, parameter_codes)
            errors.extend(f"Пункт {index}: {message}" for message in answer_errors)

        items.append(
            {
                "number": number,
                "text": text.strip(),
                "answer": answer,
                "parameter_code": parameter_code if answer == "covered" else None,
                "justification": justification if answer == "not_applicable" else None,
                "expert": expert,
            }
        )

    return {"title": title.strip(), "source": source.strip(), "items": items}, errors


def checklist_kappa(db: Session, classification_id: int) -> dict:
    """Рассчитывает показатель полноты κ по независимым контрольным спискам."""
    classification = db.get(Classification, classification_id)
    if classification is None:
        return {
            "checklists": 0,
            "checklists_min": 0,
            "items": 0,
            "total": 0,
            "accepted": 0,
            "kappa": 0.0,
            "complete": False,
        }
    project = classification.project
    settings = effective_settings(project)
    checklists_min = int(settings.get("checklists_min", 2))
    checklists = (
        db.query(Checklist)
        .filter(Checklist.classification_id == classification_id)
        .order_by(Checklist.sort_order, Checklist.id)
        .all()
    )
    checklist_ids = [item.id for item in checklists]
    items: list[ChecklistItem] = []
    if checklist_ids:
        items = (
            db.query(ChecklistItem)
            .filter(ChecklistItem.checklist_id.in_(checklist_ids))
            .order_by(ChecklistItem.checklist_id, ChecklistItem.number)
            .all()
        )
    parameter_codes = {
        row[0]
        for row in db.query(Parameter.code)
        .filter(Parameter.classification_id == classification_id)
        .all()
    }
    total = len(items)
    accepted = sum(
        1 for item in items if checklist_item_is_accepted(item, parameter_codes)
    )
    kappa = (accepted / total) if total > 0 else 0.0
    complete = (
        len(checklists) >= checklists_min and total > 0 and accepted == total
    )
    return {
        "checklists": len(checklists),
        "checklists_min": checklists_min,
        "items": total,
        "total": total,
        "accepted": accepted,
        "kappa": kappa,
        "complete": complete,
    }


def _round_dict(round_obj: ExpertRound) -> dict:
    return {
        "id": round_obj.id,
        "classification_id": round_obj.classification_id,
        "round_number": round_obj.round_number,
        "status": round_obj.status,
        "m": round_obj.m,
        "n": round_obj.n,
        "kendall_w": round_obj.kendall_w,
        "chi_square": round_obj.chi_square,
        "p_value": round_obj.p_value,
        "decision": round_obj.decision,
        "closed_at": round_obj.closed_at,
        "created_by_id": round_obj.created_by_id,
        "created_at": round_obj.created_at,
    }


def round_parameters(db: Session, classification_id: int) -> list[Parameter]:
    return (
        db.query(Parameter)
        .filter(
            Parameter.classification_id == classification_id,
            Parameter.level.in_((1, 2)),
        )
        .order_by(Parameter.layer_code, Parameter.code)
        .all()
    )


def close_expert_round(
    db: Session, round_obj: ExpertRound, settings: dict[str, Any]
) -> dict:
    """Закрывает тур экспертной оценки, рассчитывает W, χ², p и обновляет значимость параметров."""
    parameters = round_parameters(db, round_obj.classification_id)
    n = len(parameters)
    if n < 5:
        raise Stage1Error(
            ["Для экспертной оценки нужно не менее 5 параметров уровня УД 1 и УД 2"]
        )
    parameter_codes = [parameter.code for parameter in parameters]
    scores = (
        db.query(ExpertScore)
        .filter(ExpertScore.round_id == round_obj.id)
        .order_by(ExpertScore.expert_name, ExpertScore.parameter_code)
        .all()
    )
    by_expert: dict[str, dict[str, int]] = {}
    for score in scores:
        by_expert.setdefault(score.expert_name, {})[score.parameter_code] = score.score

    complete_experts: dict[str, list[int]] = {}
    for expert_name, expert_scores in by_expert.items():
        if all(code in expert_scores for code in parameter_codes):
            complete_experts[expert_name] = [expert_scores[code] for code in parameter_codes]
    m = len(complete_experts)
    experts_min = int(settings.get("experts_min", 5))
    if m < experts_min:
        raise Stage1Error(
            [
                f"Для закрытия тура нужно не менее {experts_min} экспертов с заполненными анкетами. "
                f"Заполнено анкет: {m}"
            ]
        )

    w_value, chi_square, p_value = kendall_w(complete_experts)
    w_min = float(settings.get("kendall_w_min", 0.5))
    p_max = float(settings.get("p_value_max", 0.05))
    threshold = float(settings.get("expert_significance_threshold", 3.5))
    decision = "accepted" if (w_value >= w_min and p_value < p_max) else "repeat"

    now = utcnow()
    round_obj.m = m
    round_obj.n = n
    round_obj.kendall_w = w_value
    round_obj.chi_square = chi_square
    round_obj.p_value = p_value
    round_obj.decision = decision
    round_obj.status = "closed"
    round_obj.closed_at = now

    round_parameters_out: list[dict] = []
    for index, parameter in enumerate(parameters):
        mean_score = sum(values[index] for values in complete_experts.values()) / m
        if decision == "accepted":
            parameter.significance_score = round(mean_score, 4)
            parameter.is_significant = mean_score >= threshold
        round_parameters_out.append(
            {
                "code": parameter.code,
                "name": parameter.name,
                "mean_score": round(mean_score, 4),
                "is_significant": bool(parameter.is_significant),
            }
        )

    protocol = {
        "form": "1.7",
        "round": round_obj.round_number,
        "date": now.isoformat(),
        "m": m,
        "n": n,
        "w": w_value,
        "chi_square": chi_square,
        "p_value": p_value,
        "decision": decision,
        "decision_label": "Принято" if decision == "accepted" else "Повторный тур",
    }
    db.flush()
    return {
        "kendall_w": w_value,
        "chi_square": chi_square,
        "p_value": p_value,
        "decision": decision,
        "m": m,
        "n": n,
        "parameters": round_parameters_out,
        "protocol": protocol,
    }


def _short_codes(codes: list[str], limit: int = 10) -> str:
    unique = sorted(dict.fromkeys(code for code in codes if code))
    if len(unique) <= limit:
        return ", ".join(unique)
    return ", ".join(unique[:limit]) + f" и ещё {len(unique) - limit}"


def _criterion(code: str, title: str, problems: list[str], success: str) -> dict:
    passed = len(problems) == 0
    return {
        "code": code,
        "title": title,
        "passed": passed,
        "message": success if passed else ". ".join(problems),
    }


def evaluate_stage1(
    db: Session, project: Project, classification: Classification
) -> list[dict]:
    """Проверяет критерии завершения К1–К7 этапа 1."""
    settings = effective_settings(project)
    parameters = (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification.id)
        .order_by(Parameter.layer_code, Parameter.code)
        .all()
    )
    layers = [item for item in parameters if item.level == 0]
    detail_parameters = [item for item in parameters if item.level in (1, 2)]
    layer_codes = {item.code for item in layers}

    # К1. Слои условий.
    problems_k1: list[str] = []
    if not layers:
        problems_k1.append("В классификации нет слоёв условий")
    bad_layer_parameters = [
        item.code
        for item in detail_parameters
        if not item.layer_code or item.layer_code not in layer_codes
    ]
    if bad_layer_parameters:
        problems_k1.append(
            f"Некорректный слой у параметров: {_short_codes(bad_layer_parameters)}"
        )
    bad_layer_self = [item.code for item in layers if item.layer_code != item.code]
    if bad_layer_self:
        problems_k1.append(
            f"Код слоя не совпадает с идентификатором у слоёв: {_short_codes(bad_layer_self)}"
        )

    # К2. Уникальность кодов, глубина, привязка к функциям.
    problems_k2: list[str] = []
    code_counts: dict[str, int] = {}
    for item in parameters:
        code_counts[item.code] = code_counts.get(item.code, 0) + 1
    duplicates = [code for code, count in code_counts.items() if count > 1]
    if duplicates:
        problems_k2.append(f"Повторяются идентификаторы параметров: {_short_codes(duplicates)}")
    if any(item.level not in (0, 1, 2) for item in parameters):
        problems_k2.append("Глубина дерева превышает УД 2")
    without_functions = [
        item.code
        for item in detail_parameters
        if not (item.typical_functions and item.typical_functions.strip())
        and not (item.influence_functions and item.influence_functions.strip())
    ]
    if without_functions:
        problems_k2.append(
            "Не заполнены «Типовые функции» или «Влияние на функции» у параметров: "
            f"{_short_codes(without_functions)}"
        )

    # К3. Тип, единицы, область значений, способ задания.
    problems_k3: list[str] = []
    for item in detail_parameters:
        item_problem = False
        if item.data_type not in ("bool", "cat", "ord", "num"):
            item_problem = True
        domain = item.value_domain or {}
        if item.data_type == "num":
            if not item.unit or not item.unit.strip():
                item_problem = True
            minimum = domain.get("min")
            maximum = domain.get("max")
            if (
                not isinstance(minimum, int | float)
                or isinstance(minimum, bool)
                or not isinstance(maximum, int | float)
                or isinstance(maximum, bool)
                or minimum >= maximum
            ):
                item_problem = True
        elif item.data_type in ("cat", "ord"):
            options = domain.get("options")
            if (
                not isinstance(options, list)
                or len(options) == 0
                or any(not isinstance(option, str) or not option.strip() for option in options)
            ):
                item_problem = True
        if item.assignment_method not in ("restrictive", "permissive"):
            item_problem = True
        if item_problem:
            problems_k3.append(item.code)
    if problems_k3:
        problems_k3 = [
            "Не заполнены тип, единицы, область значений или способ задания у параметров: "
            f"{_short_codes(problems_k3)}"
        ]

    # К4. Паспорт и расчётные модели.
    problems_k4: list[str] = []
    for item in detail_parameters:
        if not (item.definition and item.definition.strip()):
            problems_k4.append(item.code)
            continue
        if item.is_calculated:
            if not (item.calc_formula and item.calc_formula.strip()):
                problems_k4.append(item.code)
            elif not item.calc_inputs:
                problems_k4.append(item.code)
            elif item.relative_error is None:
                problems_k4.append(item.code)
    if problems_k4:
        problems_k4 = [
            "Не заполнены определение или расчётная модель у параметров: "
            f"{_short_codes(problems_k4)}"
        ]

    # К5. Контрольные списки.
    kappa_info = checklist_kappa(db, classification.id)
    problems_k5: list[str] = []
    if kappa_info["checklists"] < kappa_info["checklists_min"]:
        problems_k5.append(
            f"Нужно не менее {kappa_info['checklists_min']} контрольных списков, "
            f"создано {kappa_info['checklists']}"
        )
    if kappa_info["total"] == 0:
        problems_k5.append("Добавьте пункты контрольных списков")
    elif kappa_info["accepted"] < kappa_info["total"]:
        problems_k5.append(
            f"Принято {kappa_info['accepted']} из {kappa_info['total']} пунктов, "
            f"κ = {kappa_info['kappa']:.3f}. Требуется κ = 1"
        )

    # К6. Экспертная оценка.
    problems_k6: list[str] = []
    accepted_round = (
        db.query(ExpertRound)
        .filter(
            ExpertRound.classification_id == classification.id,
            ExpertRound.status == "closed",
            ExpertRound.decision == "accepted",
        )
        .order_by(ExpertRound.round_number.desc(), ExpertRound.id.desc())
        .first()
    )
    experts_min = int(settings.get("experts_min", 5))
    w_min = float(settings.get("kendall_w_min", 0.5))
    p_max = float(settings.get("p_value_max", 0.05))
    if accepted_round is None:
        problems_k6.append("Нет принятого тура экспертной оценки")
    else:
        if accepted_round.m < experts_min or accepted_round.m < 5:
            problems_k6.append(
                f"В принятом туре недостаточно экспертов: {accepted_round.m}, требуется не менее {max(experts_min, 5)}"
            )
        if accepted_round.n < 5:
            problems_k6.append("В принятом туре оценено менее 5 параметров")
        if accepted_round.kendall_w is None or accepted_round.kendall_w < w_min:
            problems_k6.append("Коэффициент конкордации W ниже порога")
        if accepted_round.p_value is None or not accepted_round.p_value < p_max:
            problems_k6.append("Значение p не ниже порога значимости")
        without_scores = [
            item.code for item in detail_parameters if item.significance_score is None
        ]
        if without_scores:
            problems_k6.append(
                "Не рассчитаны средние оценки для параметров: "
                f"{_short_codes(without_scores)}"
            )

    # К7. Публикация и правило расширения.
    problems_k7: list[str] = []
    if classification.status != "published":
        problems_k7.append("Классификация не опубликована")
    if not (classification.extension_rule and classification.extension_rule.strip()):
        problems_k7.append("Не заполнено правило расширения классификации")

    return [
        _criterion(
            "К1",
            "Слои условий и корректный слой у каждого параметра",
            problems_k1,
            "Слои условий представлены, у каждого параметра указан корректный слой",
        ),
        _criterion(
            "К2",
            "Уникальные коды, глубина не более УД 2, привязка к функциям",
            problems_k2,
            "Коды уникальны, глубина не более УД 2, функции указаны",
        ),
        _criterion(
            "К3",
            "Тип, единицы, область значений и способ задания",
            problems_k3,
            "У всех параметров заполнены тип, единицы, область значений и способ задания",
        ),
        _criterion(
            "К4",
            "Паспорт параметра и расчётные модели",
            problems_k4,
            "Определения заполнены, расчётные модели описаны",
        ),
        _criterion(
            "К5",
            "Контрольные списки пройдены, κ = 1",
            problems_k5,
            (
                f"Контрольных списков: {kappa_info['checklists']}, "
                f"принято пунктов: {kappa_info['accepted']} из {kappa_info['total']}, κ = 1"
            ),
        ),
        _criterion(
            "К6",
            "Принятый тур экспертной оценки",
            problems_k6,
            "Принятый тур экспертной оценки выполнен, значимые параметры рассчитаны",
        ),
        _criterion(
            "К7",
            "Классификация опубликована, правило расширения заполнено",
            problems_k7,
            "Классификация опубликована, правило расширения заполнено",
        ),
    ]


def approve_stage1(
    db: Session, project: Project, classification: Classification, user: User
) -> StageProgress:
    """Утверждает этап 1 при выполнении всех критериев К1–К7."""
    criteria = evaluate_stage1(db, project, classification)
    failed = [item for item in criteria if not item["passed"]]
    if failed:
        details = "; ".join(f"{item['code']}: {item['message']}" for item in failed)
        raise Stage1Error([f"Не выполнены критерии этапа 1. {details}"])
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "1")
        .first()
    )
    now = utcnow()
    if progress is None:
        progress = StageProgress(project_id=project.id, stage="1")
        db.add(progress)
    progress.status = "approved"
    progress.criteria = criteria
    progress.approved_by_id = user.id
    progress.approved_at = now
    progress.updated_at = now
    db.flush()
    return progress


def stage1_overview(
    db: Session, project: Project, classification: Classification | None
) -> dict:
    """Собирает данные обзора этапа 1 для проекта."""
    progress = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id, StageProgress.stage == "1")
        .first()
    )
    if classification is None:
        criteria = [
            {
                "code": code,
                "title": title,
                "passed": False,
                "message": "Создайте классификацию",
            }
            for code, title in (
                ("К1", "Слои условий и корректный слой у каждого параметра"),
                ("К2", "Уникальные коды, глубина не более УД 2, привязка к функциям"),
                ("К3", "Тип, единицы, область значений и способ задания"),
                ("К4", "Паспорт параметра и расчётные модели"),
                ("К5", "Контрольные списки пройдены, κ = 1"),
                ("К6", "Принятый тур экспертной оценки"),
                ("К7", "Классификация опубликована, правило расширения заполнено"),
            )
        ]
        progress_payload = {
            "stage": "1",
            "status": progress.status if progress is not None else "draft",
            "approved_by_id": progress.approved_by_id if progress is not None else None,
            "approved_at": progress.approved_at if progress is not None else None,
            "updated_at": progress.updated_at if progress is not None else None,
        }
        return {
            "classification_missing": True,
            "classification_id": None,
            "classification_version": None,
            "classification_status": None,
            "extension_rule": None,
            "progress": progress_payload,
            "criteria": criteria,
            "kappa": {
                "checklists": 0,
                "checklists_min": int(effective_settings(project).get("checklists_min", 2)),
                "items": 0,
                "total": 0,
                "accepted": 0,
                "kappa": 0.0,
                "complete": False,
            },
            "checklists_count": 0,
            "hazardous_count": 0,
            "rounds": [],
        }

    criteria = evaluate_stage1(db, project, classification)
    kappa_info = checklist_kappa(db, classification.id)
    checklists_count = (
        db.query(func.count(Checklist.id))
        .filter(Checklist.classification_id == classification.id)
        .scalar()
        or 0
    )
    hazardous_count = (
        db.query(func.count(HazardousCondition.id))
        .filter(HazardousCondition.classification_id == classification.id)
        .scalar()
        or 0
    )
    rounds = (
        db.query(ExpertRound)
        .filter(ExpertRound.classification_id == classification.id)
        .order_by(ExpertRound.round_number.desc(), ExpertRound.id.desc())
        .all()
    )
    if progress is not None and progress.status == "approved":
        status = "approved"
    elif checklists_count or hazardous_count or rounds:
        status = "in_progress"
    else:
        status = "draft"
    progress_payload = {
        "stage": "1",
        "status": status,
        "approved_by_id": progress.approved_by_id if progress is not None else None,
        "approved_at": progress.approved_at if progress is not None else None,
        "updated_at": progress.updated_at if progress is not None else None,
    }
    return {
        "classification_missing": False,
        "classification_id": classification.id,
        "classification_version": classification.version,
        "classification_status": classification.status,
        "extension_rule": classification.extension_rule,
        "progress": progress_payload,
        "criteria": criteria,
        "kappa": kappa_info,
        "checklists_count": checklists_count,
        "hazardous_count": hazardous_count,
        "rounds": [_round_dict(item) for item in rounds],
    }


__all__ = [
    "CHECKLIST_ANSWERS",
    "HAZARDOUS_OPERATORS",
    "Stage1Error",
    "approve_stage1",
    "checklist_item_is_accepted",
    "checklist_kappa",
    "close_expert_round",
    "effective_settings",
    "evaluate_stage1",
    "export_checklist",
    "normalize_operator",
    "parse_checklist_import",
    "round_parameters",
    "stage1_overview",
    "validate_hazardous_conditions",
    "validate_item_answer",
]
