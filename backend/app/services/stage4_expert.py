from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    ExpertRound,
    ExpertScore,
    Function,
    FunctionParameter,
    FunctionParameterSignificance,
    Parameter,
    Project,
)
from app.services.stage1 import effective_settings
from app.services.stage4 import Stage4Error, classification_parameters, clean_text
from app.services.stats import kendall_w


def detail_parameters(db: Session, project_id: int) -> list[Parameter]:
    return [
        parameter
        for parameter in classification_parameters(db, project_id)
        if parameter.level in (1, 2)
    ]


def function_parameter_codes(db: Session, function_id: int) -> list[str]:
    return [
        row[0]
        for row in db.query(FunctionParameter.parameter_code)
        .filter(FunctionParameter.function_id == function_id)
        .order_by(FunctionParameter.parameter_code, FunctionParameter.id)
        .all()
    ]


def function_parameters_view(db: Session, function: Function) -> list[dict[str, Any]]:
    selected = set(function_parameter_codes(db, function.id))
    results = {
        result.parameter_code: result
        for result in db.query(FunctionParameterSignificance)
        .filter(FunctionParameterSignificance.function_id == function.id)
        .all()
    }
    return [
        {
            "code": parameter.code,
            "name": parameter.name,
            "definition": parameter.definition,
            "data_type": parameter.data_type,
            "unit": parameter.unit,
            "level": parameter.level,
            "applicable": parameter.code in selected,
            "mean_score": results[parameter.code].mean_score if parameter.code in results else None,
            "is_significant": (
                results[parameter.code].is_significant if parameter.code in results else False
            ),
        }
        for parameter in detail_parameters(db, function.project_id)
    ]


def replace_function_parameters(
    db: Session, function: Function, parameter_codes: list[str]
) -> list[dict[str, Any]]:
    errors: list[str] = []
    existing_codes = {parameter.code for parameter in detail_parameters(db, function.project_id)}
    normalized: list[str] = []
    for index, raw_code in enumerate(parameter_codes, start=1):
        code = clean_text(raw_code)
        if not code:
            errors.append(f"Параметр {index}: укажите идентификатор")
        elif code not in existing_codes:
            errors.append(f"Параметр «{code}» не найден в активной классификации")
        elif code in normalized:
            errors.append(f"Параметр «{code}» указан повторно")
        else:
            normalized.append(code)
    if errors:
        raise Stage4Error(errors)
    db.query(FunctionParameter).filter(FunctionParameter.function_id == function.id).delete(
        synchronize_session=False
    )
    for code in normalized:
        db.add(FunctionParameter(function_id=function.id, parameter_code=code))
    db.flush()
    return function_parameters_view(db, function)


def round_parameters(db: Session, round_obj: ExpertRound) -> list[Parameter]:
    parameters = (
        db.query(Parameter)
        .filter(
            Parameter.classification_id == round_obj.classification_id,
            Parameter.level.in_((1, 2)),
        )
        .order_by(Parameter.layer_code, Parameter.code, Parameter.id)
        .all()
    )
    if round_obj.parameter_codes is None:
        return parameters if round_obj.function_id is None else []
    codes = set(round_obj.parameter_codes)
    return [parameter for parameter in parameters if parameter.code in codes]


def expert_round_out(round_obj: ExpertRound) -> dict[str, Any]:
    return {
        "id": round_obj.id,
        "classification_id": round_obj.classification_id,
        "function_id": round_obj.function_id,
        "round_number": round_obj.round_number,
        "status": round_obj.status,
        "m": round_obj.m,
        "n": round_obj.n,
        "kendall_w": round_obj.kendall_w,
        "chi_square": round_obj.chi_square,
        "p_value": round_obj.p_value,
        "decision": round_obj.decision,
        "closed_at": round_obj.closed_at.isoformat() if round_obj.closed_at else None,
        "created_by_id": round_obj.created_by_id,
        "created_at": round_obj.created_at.isoformat(),
    }


def create_expert_round(db: Session, function: Function, user_id: int) -> ExpertRound:
    codes = function_parameter_codes(db, function.id)
    if len(codes) < 5:
        raise Stage4Error(
            [f"Для функции {function.code} нужно выбрать не менее 5 применимых параметров"]
        )
    next_number = (
        db.query(func.max(ExpertRound.round_number))
        .filter(ExpertRound.function_id == function.id)
        .scalar()
        or 0
    ) + 1
    classification = classification_parameters(db, function.project_id)
    classification_id = classification[0].classification_id if classification else None
    if classification_id is None:
        raise Stage4Error(["Создайте классификацию параметров"])
    round_obj = ExpertRound(
        classification_id=classification_id,
        function_id=function.id,
        parameter_codes=codes,
        round_number=next_number,
        status="open",
        m=0,
        n=len(codes),
        created_by_id=user_id,
    )
    db.add(round_obj)
    db.flush()
    return round_obj


def expert_round_detail(db: Session, round_obj: ExpertRound) -> dict[str, Any]:
    parameters = round_parameters(db, round_obj)
    parameter_order = {parameter.code: index for index, parameter in enumerate(parameters)}
    scores = (
        db.query(ExpertScore)
        .filter(ExpertScore.round_id == round_obj.id)
        .order_by(ExpertScore.expert_name, ExpertScore.parameter_code)
        .all()
    )
    grouped: dict[str, list[ExpertScore]] = {}
    for score in scores:
        grouped.setdefault(score.expert_name, []).append(score)
    parameter_codes = set(parameter_order)
    experts: list[dict[str, Any]] = []
    for expert_name in sorted(grouped):
        expert_scores = sorted(
            grouped[expert_name],
            key=lambda item: parameter_order.get(item.parameter_code, 10**6),
        )
        experts.append(
            {
                "expert_name": expert_name,
                "scores": expert_scores,
                "completed": parameter_codes.issubset(
                    {item.parameter_code for item in expert_scores}
                ),
            }
        )
    project = db.get(Project, round_obj.function.project_id) if hasattr(round_obj, "function") else None
    if project is None:
        function = db.get(Function, round_obj.function_id)
        project = db.get(Project, function.project_id) if function is not None else None
    settings = effective_settings(project) if project is not None else {}
    return {
        **expert_round_out(round_obj),
        "parameters": [
            {
                "code": parameter.code,
                "name": parameter.name,
                "definition": parameter.definition,
                "data_type": parameter.data_type,
                "unit": parameter.unit,
            }
            for parameter in parameters
        ],
        "experts": experts,
        "progress": {
            "experts_total": len(experts),
            "experts_completed": sum(1 for item in experts if item["completed"]),
            "experts_min": int(settings.get("experts_min", 5)),
            "parameters_total": len(parameters),
        },
    }


def close_expert_round(db: Session, round_obj: ExpertRound) -> dict[str, Any]:
    if round_obj.function_id is None:
        raise Stage4Error(["Исторический тур не привязан к функции"])
    function = db.get(Function, round_obj.function_id)
    if function is None:
        raise Stage4Error(["Функция не найдена"])
    project = db.get(Project, function.project_id)
    if project is None:
        raise Stage4Error(["Проект не найден"])
    settings = effective_settings(project)
    parameters = round_parameters(db, round_obj)
    n = len(parameters)
    if n < 5:
        raise Stage4Error(["Для экспертной оценки нужно не менее 5 применимых параметров"])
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
        raise Stage4Error(
            [
                f"Для закрытия тура нужно не менее {experts_min} экспертов с заполненными анкетами. "
                f"Заполнено анкет: {m}"
            ]
        )
    w_value, chi_square, p_value = kendall_w(complete_experts)
    w_min = float(settings.get("kendall_w_min", 0.5))
    p_max = float(settings.get("p_value_max", 0.05))
    threshold = float(settings.get("expert_significance_threshold", 3.5))
    decision = "accepted" if w_value >= w_min and p_value < p_max else "repeat"
    now = utcnow()
    round_obj.m = m
    round_obj.n = n
    round_obj.kendall_w = w_value
    round_obj.chi_square = chi_square
    round_obj.p_value = p_value
    round_obj.decision = decision
    round_obj.status = "closed"
    round_obj.closed_at = now

    results: list[dict[str, Any]] = []
    if decision == "accepted":
        db.query(FunctionParameterSignificance).filter(
            FunctionParameterSignificance.function_id == function.id
        ).delete(synchronize_session=False)
    for index, parameter in enumerate(parameters):
        mean_score = sum(values[index] for values in complete_experts.values()) / m
        is_significant = mean_score >= threshold
        if decision == "accepted":
            db.add(
                FunctionParameterSignificance(
                    function_id=function.id,
                    parameter_code=parameter.code,
                    mean_score=round(mean_score, 4),
                    is_significant=is_significant,
                    expert_round_id=round_obj.id,
                    updated_at=now,
                )
            )
        results.append(
            {
                "code": parameter.code,
                "name": parameter.name,
                "mean_score": round(mean_score, 4),
                "is_significant": is_significant if decision == "accepted" else False,
            }
        )
    db.flush()
    return {
        "kendall_w": w_value,
        "chi_square": chi_square,
        "p_value": p_value,
        "decision": decision,
        "m": m,
        "n": n,
        "parameters": results,
        "protocol": {
            "form": "4.12",
            "function_id": function.id,
            "function_code": function.code,
            "round": round_obj.round_number,
            "date": now.isoformat(),
            "m": m,
            "n": n,
            "w": w_value,
            "chi_square": chi_square,
            "p_value": p_value,
            "decision": decision,
            "decision_label": "Принято" if decision == "accepted" else "Повторный тур",
        },
    }


def significant_parameter_codes(db: Session, project_id: int) -> set[str]:
    parameters = detail_parameters(db, project_id)
    valid_codes = {parameter.code for parameter in parameters}
    applicable = {
        (function.id, row[0])
        for function in db.query(Function).filter(Function.project_id == project_id).all()
        for row in db.query(FunctionParameter.parameter_code)
        .filter(FunctionParameter.function_id == function.id)
        .all()
    }
    return {
        result.parameter_code
        for result in db.query(FunctionParameterSignificance)
        .join(Function, FunctionParameterSignificance.function_id == Function.id)
        .filter(
            Function.project_id == project_id,
            FunctionParameterSignificance.is_significant.is_(True),
        )
        .all()
        if (result.function_id, result.parameter_code) in applicable
        and result.parameter_code in valid_codes
    }


def function_significant_parameter_codes(db: Session, function: Function) -> set[str]:
    selected = set(function_parameter_codes(db, function.id))
    return {
        result.parameter_code
        for result in db.query(FunctionParameterSignificance)
        .filter(
            FunctionParameterSignificance.function_id == function.id,
            FunctionParameterSignificance.is_significant.is_(True),
        )
        .all()
        if result.parameter_code in selected
    }


def expert_assessment_problems(db: Session, project: Project) -> list[str]:
    functions = (
        db.query(Function)
        .filter(Function.project_id == project.id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    if not functions:
        return ["Невозможно провести оценку: функции не заданы"]
    settings = effective_settings(project)
    experts_min = int(settings.get("experts_min", 5))
    w_min = float(settings.get("kendall_w_min", 0.5))
    p_max = float(settings.get("p_value_max", 0.05))
    problems: list[str] = []
    for function in functions:
        codes = function_parameter_codes(db, function.id)
        if len(codes) < 5:
            problems.append(
                f"Функция {function.code}: выбрано {len(codes)} применимых параметров, требуется не менее 5"
            )
            continue
        rounds = (
            db.query(ExpertRound)
            .filter(
                ExpertRound.function_id == function.id,
                ExpertRound.status == "closed",
                ExpertRound.decision == "accepted",
            )
            .order_by(ExpertRound.round_number.desc(), ExpertRound.id.desc())
            .all()
        )
        accepted = next(
            (
                round_obj
                for round_obj in rounds
                if len(round_obj.parameter_codes or []) == len(codes)
                and set(round_obj.parameter_codes or []) == set(codes)
            ),
            None,
        )
        if accepted is None:
            if rounds:
                problems.append(
                    f"Функция {function.code}: перечень применимых параметров изменился, требуется новый принятый тур"
                )
            else:
                problems.append(f"Функция {function.code}: нет принятого тура экспертной оценки")
            continue
        if accepted.m < experts_min or accepted.m < 5:
            problems.append(
                f"Функция {function.code}: в принятом туре недостаточно экспертов ({accepted.m})"
            )
        if accepted.kendall_w is None or accepted.kendall_w < w_min:
            problems.append(f"Функция {function.code}: коэффициент W ниже порога")
        if accepted.p_value is None or not accepted.p_value < p_max:
            problems.append(f"Функция {function.code}: значение p не ниже порога")
        results = {
            result.parameter_code
            for result in db.query(FunctionParameterSignificance)
            .filter(
                FunctionParameterSignificance.function_id == function.id,
                FunctionParameterSignificance.expert_round_id == accepted.id,
            )
            .all()
        }
        missing = sorted(set(codes) - results)
        if missing:
            problems.append(
                f"Функция {function.code}: не рассчитаны оценки параметров {', '.join(missing)}"
            )
    return problems


def expertise_snapshot(db: Session, project: Project) -> dict[str, Any]:
    functions = (
        db.query(Function)
        .filter(Function.project_id == project.id)
        .order_by(Function.sort_order, Function.code, Function.id)
        .all()
    )
    return {
        "functions": [
            {
                "function_id": function.id,
                "function_code": function.code,
                "parameter_codes": function_parameter_codes(db, function.id),
                "significant_parameter_codes": sorted(
                    function_significant_parameter_codes(db, function)
                ),
                "rounds": [
                    expert_round_out(round_obj)
                    for round_obj in db.query(ExpertRound)
                    .filter(ExpertRound.function_id == function.id)
                    .order_by(ExpertRound.round_number, ExpertRound.id)
                    .all()
                ],
            }
            for function in functions
        ]
    }


__all__ = [
    "close_expert_round",
    "create_expert_round",
    "detail_parameters",
    "expert_assessment_problems",
    "expert_round_detail",
    "expert_round_out",
    "expertise_snapshot",
    "function_parameter_codes",
    "function_parameters_view",
    "function_significant_parameter_codes",
    "replace_function_parameters",
    "round_parameters",
    "significant_parameter_codes",
]
