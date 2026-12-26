import csv
import io
import json
import re
from collections.abc import Callable
from datetime import date, datetime
from typing import Any

import markdown
from openpyxl import Workbook
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import (
    ArgumentNode,
    AutomatonTransition,
    BoundaryAttribute,
    BoundaryCheckPoint,
    BoundaryPair,
    BoundaryRegisterEntry,
    Classification,
    ClassificationVersion,
    DegradationEvent,
    EvidenceItem,
    FallbackState,
    Function,
    FunctionalMappingCell,
    GeneratedView,
    MetricRecord,
    MonitorConfig,
    NormativeDocument,
    NormativeGap,
    NormativeRequirement,
    NormativeStatement,
    OddMapCell,
    Parameter,
    Project,
    RouteSection,
    ScenarioFamily,
    Specification,
    SpecStatement,
    StageFeedback,
    StageProgress,
    Stakeholder,
    TestProtocol,
    TripPhase,
    User,
)
from app.services.classification import snapshot_parameters

EXPORT_FORMAT = "oep.project"
EXPORT_FORMAT_VERSION = 1
DATE_FORMAT = "%d.%m.%Y"

Getter = Callable[[Any], Any]


class ExportError(ValueError):
    pass


def _active_classification(db: Session, project_id: int) -> Classification | None:
    return (
        db.query(Classification)
        .filter(Classification.project_id == project_id)
        .order_by(Classification.updated_at.desc(), Classification.id.desc())
        .first()
    )


def _query_project_model(model: type, order_column: str = "id") -> Callable[[Session, int], list]:
    def query(db: Session, project_id: int) -> list:
        column = getattr(model, order_column)
        return (
            db.query(model)
            .filter(model.project_id == project_id)
            .order_by(column, model.id)
            .all()
        )

    return query


def _query_parameters(db: Session, project_id: int) -> list[Parameter]:
    classification = _active_classification(db, project_id)
    if classification is None:
        return []
    return (
        db.query(Parameter)
        .filter(Parameter.classification_id == classification.id)
        .order_by(Parameter.code, Parameter.id)
        .all()
    )


def _query_classification_versions(db: Session, project_id: int) -> list[ClassificationVersion]:
    return (
        db.query(ClassificationVersion)
        .join(Classification, ClassificationVersion.classification_id == Classification.id)
        .filter(Classification.project_id == project_id)
        .order_by(ClassificationVersion.id)
        .all()
    )


def _query_boundary_attributes(db: Session, project_id: int) -> list[BoundaryAttribute]:
    return (
        db.query(BoundaryAttribute)
        .join(BoundaryPair, BoundaryAttribute.pair_id == BoundaryPair.id)
        .filter(BoundaryPair.project_id == project_id)
        .order_by(BoundaryAttribute.id)
        .all()
    )


def _query_boundary_register(db: Session, project_id: int) -> list[BoundaryRegisterEntry]:
    return (
        db.query(BoundaryRegisterEntry)
        .join(BoundaryPair, BoundaryRegisterEntry.pair_id == BoundaryPair.id)
        .filter(BoundaryPair.project_id == project_id)
        .order_by(BoundaryRegisterEntry.id)
        .all()
    )


def _query_spec_statements(db: Session, project_id: int) -> list[SpecStatement]:
    return (
        db.query(SpecStatement)
        .join(Specification, SpecStatement.specification_id == Specification.id)
        .filter(Specification.project_id == project_id)
        .order_by(SpecStatement.id)
        .all()
    )


REGISTRIES: dict[str, dict[str, Any]] = {
    "parameters": {
        "title": "Параметры классификации",
        "model": Parameter,
        "query": _query_parameters,
        "columns": [
            ("Код", lambda r: r.code),
            ("Слой", lambda r: r.layer_code),
            ("Уровень", lambda r: r.level),
            ("Название", lambda r: r.name),
            ("Тип", lambda r: r.data_type),
            ("Единица", lambda r: r.unit),
            ("Область значений", lambda r: r.value_domain),
            ("Способ задания", lambda r: r.assignment_method),
            ("Определение", lambda r: r.definition),
            ("Значимый", lambda r: r.is_significant),
            ("Расчётный", lambda r: r.is_calculated),
            ("Формула", lambda r: r.calc_formula),
        ],
    },
    "classification_versions": {
        "title": "Версии классификации",
        "model": ClassificationVersion,
        "query": _query_classification_versions,
        "columns": [
            ("Классификация", lambda r: r.classification.name if r.classification else r.classification_id),
            ("Версия", lambda r: r.version),
            ("Изменение", lambda r: r.change_note),
            ("Причина", lambda r: r.change_reason),
            ("Основание", lambda r: r.basis),
            ("Дата", lambda r: r.created_at),
            ("Снимок", lambda r: r.snapshot),
        ],
    },
    "normative_documents": {
        "title": "Нормативные документы",
        "model": NormativeDocument,
        "query": _query_project_model(NormativeDocument),
        "columns": [
            ("Номер", lambda r: r.number),
            ("Название", lambda r: r.title),
            ("Уровень", lambda r: r.hierarchy_level),
            ("Издатель", lambda r: r.publisher),
            ("Редакция", lambda r: r.edition),
            ("Дата введения", lambda r: r.effective_date),
            ("Включён", lambda r: r.included),
            ("Статус анализа", lambda r: r.analysis_status),
            ("Файл", lambda r: r.source_file_name),
        ],
    },
    "normative_requirements": {
        "title": "Нормативные требования",
        "model": NormativeRequirement,
        "query": _query_project_model(NormativeRequirement, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Документ", lambda r: r.document_id),
            ("Пункт", lambda r: r.source_point),
            ("Модальность", lambda r: r.modality),
            ("Адресат", lambda r: r.addressee),
            ("Действие", lambda r: r.action),
            ("Условие", lambda r: r.condition_text),
            ("Категория", lambda r: r.category),
            ("Тип требования", lambda r: r.requirement_type),
            ("Результат обработки", lambda r: r.processing_result),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "normative_statements": {
        "title": "Нормативные утверждения",
        "model": NormativeStatement,
        "query": _query_project_model(NormativeStatement, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Требование", lambda r: r.requirement_id),
            ("Выражение", lambda r: r.expression),
            ("Режимы", lambda r: r.modes),
            ("Функции", lambda r: r.scope_functions),
            ("Фазы", lambda r: r.scope_phases),
            ("Класс границы", lambda r: r.boundary_class),
            ("Вид утверждения", lambda r: r.statement_kind),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "normative_gaps": {
        "title": "Нормативные пробелы",
        "model": NormativeGap,
        "query": _query_project_model(NormativeGap, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Требование", lambda r: r.requirement_id),
            ("Препятствие", lambda r: r.obstacle),
            ("Допущение", lambda r: r.assumption),
            ("Допущение согласовано", lambda r: r.assumption_agreed),
            ("Влияние", lambda r: r.impact),
            ("Решение", lambda r: r.decision),
            ("Предложение", lambda r: r.proposal),
            ("Статус", lambda r: r.status),
        ],
    },
    "stakeholders": {
        "title": "Заинтересованные стороны",
        "model": Stakeholder,
        "query": _query_project_model(Stakeholder, "name"),
        "columns": [
            ("Название", lambda r: r.name),
            ("Источник", lambda r: r.source),
            ("Власть", lambda r: r.power),
            ("Легитимность", lambda r: r.legitimacy),
            ("Срочность", lambda r: r.urgency),
            ("Значимость", lambda r: r.significance),
            ("Класс", lambda r: r.stakeholder_class),
            ("Требуемые представления", lambda r: r.required_views),
            ("Вопросы", lambda r: r.questions),
        ],
    },
    "phases": {
        "title": "Фазы",
        "model": TripPhase,
        "query": _query_project_model(TripPhase, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Название", lambda r: r.name),
            ("Порядок", lambda r: r.phase_order),
            ("Новый атрибут", lambda r: r.is_new_attribute),
            ("Задачи", lambda r: r.tasks),
            ("Типы участков", lambda r: r.allowed_section_types),
            ("Типы узлов", lambda r: r.allowed_node_types),
            ("Диапазоны параметров", lambda r: r.parameter_ranges),
            ("Модификаторы", lambda r: r.modifiers),
            ("Нормативные условия", lambda r: r.normative_conditions),
            ("Исходная группа", lambda r: r.source_group),
        ],
    },
    "route_sections": {
        "title": "Участки маршрута",
        "model": RouteSection,
        "query": _query_project_model(RouteSection, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Порядок", lambda r: r.section_order),
            ("Первая ячейка", lambda r: r.first_cell),
            ("Последняя ячейка", lambda r: r.last_cell),
            ("Длина", lambda r: r.length),
            ("Атрибуты", lambda r: r.attributes),
            ("Обязательные границы", lambda r: r.mandatory_boundary_points),
            ("Проектный коэффициент", lambda r: r.design_factor),
            ("Однородный", lambda r: r.homogeneous),
        ],
    },
    "functions": {
        "title": "Функции",
        "model": Function,
        "query": _query_project_model(Function, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Название", lambda r: r.name),
            ("Задачи", lambda r: r.tasks),
            ("Нормативное требование", lambda r: r.norm_requirement_code),
            ("Критичная", lambda r: r.is_critical),
            ("Фазы", lambda r: r.phase_codes),
            ("Этапы реализации", lambda r: r.implementation_stages),
            ("Надзор", lambda r: r.supervision),
            ("Режим", lambda r: r.mode),
            ("Зависимости", lambda r: r.depends_on),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "functional_mapping_cells": {
        "title": "Матрица ФО₀",
        "model": FunctionalMappingCell,
        "query": _query_project_model(FunctionalMappingCell),
        "columns": [
            ("Функция", lambda r: r.function_code),
            ("Фаза", lambda r: r.phase_code),
            ("Агент", lambda r: r.agent),
            ("Режим", lambda r: r.mode),
            ("Резервный агент", lambda r: r.backup_agent),
            ("Максимальный нормальный режим", lambda r: r.max_norm_mode),
            ("Нарушение", lambda r: r.violation_code),
            ("Коррекция", lambda r: r.correction),
            ("ЛНРН", lambda r: r.lnrn),
            ("ДА", lambda r: r.da),
            ("Устарело", lambda r: r.is_stale),
        ],
    },
    "boundary_pairs": {
        "title": "Пары границ",
        "model": BoundaryPair,
        "query": _query_project_model(BoundaryPair, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Функция", lambda r: r.function_code),
            ("Фаза", lambda r: r.phase_code),
            ("Режим ФО", lambda r: r.fo_mode),
            ("Код коррекции", lambda r: r.correction_code),
            ("Критическая", lambda r: r.is_critical),
            ("Приоритет", lambda r: r.priority),
            ("Значимые атрибуты", lambda r: r.significant_attributes),
            ("Нормативные условия", lambda r: r.normative_condition_codes),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "boundary_attributes": {
        "title": "Атрибуты границ",
        "model": BoundaryAttribute,
        "query": _query_boundary_attributes,
        "columns": [
            ("Пара", lambda r: r.pair.code if r.pair else r.pair_id),
            ("Атрибут", lambda r: r.attribute_code),
            ("Оператор", lambda r: r.condition_operator),
            ("Единица", lambda r: r.unit),
            ("θ нормативный", lambda r: r.theta_norm),
            ("θ динамический", lambda r: r.theta_dynamic),
            ("θ технический", lambda r: r.theta_technical),
            ("θ риск-ориентированный", lambda r: r.theta_risk),
            ("θ итоговый", lambda r: r.theta_final),
            ("θ ОА", lambda r: r.theta_oa),
            ("k*", lambda r: r.k_star),
            ("Шаг округления", lambda r: r.rounding_step),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "boundary_register": {
        "title": "Реестр границ",
        "model": BoundaryRegisterEntry,
        "query": _query_boundary_register,
        "columns": [
            ("Пара", lambda r: r.pair.code if r.pair else r.pair_id),
            ("Атрибут", lambda r: r.attribute_code),
            ("Оператор", lambda r: r.condition_operator),
            ("θ*", lambda r: r.theta_star),
            ("k*", lambda r: r.k_star),
            ("Класс границы", lambda r: r.boundary_class),
            ("Буфер β", lambda r: r.buffer_beta),
            ("θ прогнозный", lambda r: r.theta_pred),
            ("Гистерезис h", lambda r: r.hysteresis_h),
            ("θ возврата", lambda r: r.theta_return),
            ("Стратегия", lambda r: r.strategy),
            ("Способ управления", lambda r: r.control_method),
            ("Мера", lambda r: r.measure),
            ("Наблюдаемость", lambda r: r.observability_ok),
            ("Единица", lambda r: r.unit),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "degradation_events": {
        "title": "События деградации",
        "model": DegradationEvent,
        "query": _query_project_model(DegradationEvent, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Группа", lambda r: r.group),
            ("Название", lambda r: r.name),
            ("Отказавшие элементы", lambda r: r.failed_elements),
            ("Способ обнаружения", lambda r: r.detection_method),
            ("Затронутые функции", lambda r: r.affected_functions),
            ("Фазы", lambda r: r.phase_codes),
            ("Тяжесть S", lambda r: r.severity_s),
            ("Возникновение O", lambda r: r.occurrence_o),
            ("Обнаружение D", lambda r: r.detection_d),
            ("RPN", lambda r: r.rpn),
            ("Приоритет", lambda r: r.priority),
            ("Реакция", lambda r: r.reaction),
            ("Класс события", lambda r: r.event_class),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "fallback_states": {
        "title": "Резервные состояния",
        "model": FallbackState,
        "query": _query_project_model(FallbackState, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Название", lambda r: r.name),
            ("Уровень", lambda r: r.level),
            ("Фазы", lambda r: r.phase_codes),
            ("Требуемые функции", lambda r: r.required_functions),
            ("Время достижения, с", lambda r: r.time_to_reach_sec),
            ("Время удержания, с", lambda r: r.hold_time_sec),
            ("Далее по истечении", lambda r: r.next_on_expiry),
            ("Независимые функции в норме", lambda r: r.independent_functions_ok),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "automaton_transitions": {
        "title": "Переходы автомата режимов",
        "model": AutomatonTransition,
        "query": _query_project_model(AutomatonTransition, "number"),
        "columns": [
            ("Номер", lambda r: r.number),
            ("Из состояния", lambda r: r.from_state),
            ("В состояние", lambda r: r.to_state),
            ("Условие", lambda r: r.condition_text),
            ("Таймер", lambda r: r.timer_name),
            ("Минимальное время, с", lambda r: r.min_time_sec),
            ("Действие", lambda r: r.action),
            ("Подтверждение человека", lambda r: r.human_confirmation),
            ("Область", lambda r: r.automaton_scope),
            ("Включён", lambda r: r.enabled),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "odd_map_cells": {
        "title": "Карта ОЭП",
        "model": OddMapCell,
        "query": _query_project_model(OddMapCell),
        "columns": [
            ("Условие", lambda r: r.condition_key),
            ("Начало", lambda r: r.start_pos),
            ("Конец", lambda r: r.end_pos),
            ("Фаза", lambda r: r.phase_code),
            ("Участок", lambda r: r.section_code),
            ("Узел", lambda r: r.node_code),
            ("Режим", lambda r: r.mode),
            ("Ограничение скорости", lambda r: r.v_lim),
            ("Точка запроса", lambda r: r.request_point),
            ("Длина", lambda r: r.length),
            ("Время, с", lambda r: r.time_sec),
        ],
    },
    "spec_statements": {
        "title": "Утверждения спецификации",
        "model": SpecStatement,
        "query": _query_spec_statements,
        "columns": [
            ("Спецификация", lambda r: r.specification_id),
            ("Код", lambda r: r.code),
            ("Вид", lambda r: r.kind),
            ("Режим", lambda r: r.mode),
            ("Функция", lambda r: r.function_code),
            ("Фаза", lambda r: r.phase_code),
            ("Выражение", lambda r: r.expression),
            ("Класс границы", lambda r: r.boundary_class),
            ("Стратегия", lambda r: r.strategy),
            ("Способ управления", lambda r: r.control_method),
            ("Источник", lambda r: r.source_ref),
            ("Обоснование", lambda r: r.justification),
        ],
    },
    "monitor_configs": {
        "title": "Конфигурация монитора",
        "model": MonitorConfig,
        "query": _query_project_model(MonitorConfig),
        "columns": [
            ("Спецификация", lambda r: r.specification_id),
            ("Утверждение", lambda r: r.statement_id),
            ("Параметр", lambda r: r.parameter_code),
            ("Источник", lambda r: r.source),
            ("Погрешность", lambda r: r.error_value),
            ("Частота, Гц", lambda r: r.frequency_hz),
            ("Опорная область снизу", lambda r: r.fuzzy_support_low),
            ("Опорная область сверху", lambda r: r.fuzzy_support_high),
            ("Ядро снизу", lambda r: r.fuzzy_core_low),
            ("Ядро сверху", lambda r: r.fuzzy_core_high),
            ("λ выхода", lambda r: r.lambda_out),
            ("λ входа", lambda r: r.lambda_in),
            ("Горизонт прогноза, с", lambda r: r.forecast_horizon_sec),
            ("Реакция", lambda r: r.reaction),
            ("Правило запроса", lambda r: r.request_rule),
            ("Такт, с", lambda r: r.tick_sec),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "metric_records": {
        "title": "Метрики ПУЭ",
        "model": MetricRecord,
        "query": _query_project_model(MetricRecord),
        "columns": [
            ("Спецификация", lambda r: r.specification_id),
            ("Условие", lambda r: r.condition_key),
            ("Доля навигации", lambda r: r.navigation_share),
            ("Доля ОА по длине, %", lambda r: r.oa_length_pct),
            ("Доля ОА по времени, %", lambda r: r.oa_time_pct),
            ("N_ho", lambda r: r.n_ho),
            ("Максимальная непрерывная ОА, с", lambda r: r.max_continuous_oa_sec),
            ("p×", lambda r: r.p_x),
            ("Ожидаемая метрика", lambda r: r.expected_metric),
            ("Экспозиция", lambda r: r.exposure),
            ("Среднее μ", lambda r: r.avg_mu),
            ("Цели выполнены", lambda r: r.goals_met),
            ("Дата расчёта", lambda r: r.computed_at),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "scenario_families": {
        "title": "Семейства сценариев",
        "model": ScenarioFamily,
        "query": _query_project_model(ScenarioFamily, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Название", lambda r: r.name),
            ("Базовая ситуация", lambda r: r.base_situation),
            ("Компетенция", lambda r: r.competence),
            ("Модификаторы", lambda r: r.modifiers),
            ("Режим", lambda r: r.mode),
            ("Фаза", lambda r: r.phase_code),
            ("Состояние системы", lambda r: r.system_state),
            ("Число сценариев", lambda r: r.scenario_count),
            ("Статусы ячеек", lambda r: r.cell_status),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "boundary_check_points": {
        "title": "Точки проверки границ",
        "model": BoundaryCheckPoint,
        "query": _query_project_model(BoundaryCheckPoint),
        "columns": [
            ("Семейство", lambda r: r.family_id),
            ("Граница", lambda r: r.boundary_ref),
            ("Класс границы", lambda r: r.boundary_class),
            ("θ", lambda r: r.theta),
            ("β", lambda r: r.beta),
            ("σ", lambda r: r.sigma),
            ("Группа", lambda r: r.group),
            ("Значение атрибута", lambda r: r.attribute_value),
            ("Ожидаемая реакция", lambda r: r.expected_reaction),
            ("Скорость изменения", lambda r: r.dynamic_rate),
            ("Прогонов", lambda r: r.runs),
            ("Результат", lambda r: r.result),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "test_protocols": {
        "title": "Протоколы испытаний",
        "model": TestProtocol,
        "query": _query_project_model(TestProtocol),
        "columns": [
            ("Сценарий", lambda r: r.scenario),
            ("Уровень", lambda r: r.level),
            ("Зона", lambda r: r.zone),
            ("Критерий успеха", lambda r: r.success_criterion),
            ("Результат", lambda r: r.result),
            ("Фактор отказа", lambda r: r.failure_factor),
            ("Метрики качества", lambda r: r.quality_metrics),
            ("Версия системы", lambda r: r.system_version),
            ("Версия спецификации", lambda r: r.spec_version),
            ("Утверждение", lambda r: r.statement_code),
            ("Граница", lambda r: r.boundary_ref),
            ("Примечания", lambda r: r.notes),
            ("Дата", lambda r: r.created_at),
        ],
    },
    "argument_nodes": {
        "title": "Вершины аргумента",
        "model": ArgumentNode,
        "query": _query_project_model(ArgumentNode, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Тип", lambda r: r.node_type),
            ("Утверждение", lambda r: r.statement),
            ("Уровень", lambda r: r.level),
            ("Подкреплено", lambda r: r.supported_by),
            ("В контексте", lambda r: r.in_context_of),
            ("Агрегация", lambda r: r.aggregation),
            ("Уверенность", lambda r: r.confidence),
            ("Обоснование уверенности", lambda r: r.confidence_justification),
            ("Класс свидетельства", lambda r: r.evidence_class),
            ("Ссылка на свидетельство", lambda r: r.evidence_ref),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "evidence_items": {
        "title": "Свидетельства",
        "model": EvidenceItem,
        "query": _query_project_model(EvidenceItem, "code"),
        "columns": [
            ("Код", lambda r: r.code),
            ("Название", lambda r: r.title),
            ("Класс", lambda r: r.evidence_class),
            ("Этап-источник", lambda r: r.source_stage),
            ("Форма-источник", lambda r: r.source_form),
            ("Ссылка на источник", lambda r: r.source_ref),
            ("Уверенность", lambda r: r.confidence),
            ("Обоснование уверенности", lambda r: r.confidence_justification),
            ("Зависимости", lambda r: r.depends_on),
            ("Примечания", lambda r: r.notes),
        ],
    },
    "stage_feedback": {
        "title": "Обратные связи",
        "model": StageFeedback,
        "query": _query_project_model(StageFeedback),
        "columns": [
            ("Из этапа", lambda r: r.from_stage),
            ("В этап", lambda r: r.to_stage),
            ("Причина", lambda r: r.reason),
            ("Тип объекта", lambda r: r.entity_type),
            ("Идентификатор объекта", lambda r: r.entity_id),
            ("Статус", lambda r: r.status),
            ("Создана", lambda r: r.created_at),
            ("Закрыта", lambda r: r.resolved_at),
        ],
    },
}


def _registry_rows(db: Session, project_id: int, key: str) -> list[Any]:
    entry = REGISTRIES[key]
    query = entry.get("query") or _query_project_model(entry["model"])
    return query(db, project_id)


def _to_json_value(value: Any) -> Any:
    if isinstance(value, datetime | date):
        return value.isoformat()
    return value


def registry_json_rows(db: Session, project_id: int, key: str) -> list[dict[str, Any]]:
    entry = REGISTRIES[key]
    rows: list[dict[str, Any]] = []
    for record in _registry_rows(db, project_id, key):
        rows.append(
            {
                title: _to_json_value(getter(record))
                for title, getter in entry["columns"]
            }
        )
    return rows


def registry_cell_value(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, datetime | date):
        return value.strftime(DATE_FORMAT)
    if isinstance(value, bool):
        return "Да" if value else "Нет"
    if isinstance(value, list | dict):
        return json.dumps(value, ensure_ascii=False, default=str)
    return value


def list_registries(db: Session, project_id: int) -> list[dict[str, Any]]:
    return [
        {
            "key": key,
            "title": entry["title"],
            "count": len(_registry_rows(db, project_id, key)),
        }
        for key, entry in REGISTRIES.items()
    ]


def _user_name(db: Session, user_id: int | None) -> str | None:
    if user_id is None:
        return None
    user = db.get(User, user_id)
    return user.full_name if user is not None else None


def _project_archive(db: Session, project: Project) -> dict[str, Any]:
    members = []
    for member in project.members:
        members.append(
            {
                "full_name": member.user.full_name if member.user is not None else None,
                "role": member.role,
            }
        )
    return {
        "id": project.id,
        "name": project.name,
        "description": project.description,
        "status": project.status,
        "transport_profile_id": project.transport_profile_id,
        "transport_profile_code": project.transport_profile.code
        if project.transport_profile is not None
        else None,
        "transport_profile_name": project.transport_profile.name
        if project.transport_profile is not None
        else None,
        "owner_name": project.owner.full_name if project.owner is not None else None,
        "members": members,
        "created_at": _to_json_value(project.created_at),
        "updated_at": _to_json_value(project.updated_at),
    }


def _classification_archive(db: Session, classification: Classification) -> dict[str, Any]:
    return {
        "id": classification.id,
        "name": classification.name,
        "version": classification.version,
        "status": classification.status,
        "transport_profile_id": classification.transport_profile_id,
        "extension_rule": classification.extension_rule,
        "created_at": _to_json_value(classification.created_at),
        "updated_at": _to_json_value(classification.updated_at),
        "parameters": snapshot_parameters(db, classification.id),
    }


def build_project_archive(db: Session, project: Project) -> dict[str, Any]:
    """Формирует полный JSON-архив проекта без секретных полей пользователей."""
    active = _active_classification(db, project.id)
    progress_rows = (
        db.query(StageProgress)
        .filter(StageProgress.project_id == project.id)
        .order_by(StageProgress.stage)
        .all()
    )
    feedback_rows = (
        db.query(StageFeedback)
        .filter(StageFeedback.project_id == project.id)
        .order_by(StageFeedback.id)
        .all()
    )
    return {
        "format": EXPORT_FORMAT,
        "format_version": EXPORT_FORMAT_VERSION,
        "exported_at": utcnow().isoformat(),
        "project": _project_archive(db, project),
        "classification": _classification_archive(db, active) if active is not None else None,
        "registries": {
            key: registry_json_rows(db, project.id, key) for key in REGISTRIES
        },
        "stage_progress": [
            {
                "stage": row.stage,
                "status": row.status,
                "criteria": row.criteria,
                "approved_at": _to_json_value(row.approved_at),
                "updated_at": _to_json_value(row.updated_at),
            }
            for row in progress_rows
        ],
        "feedback": [
            {
                "id": row.id,
                "from_stage": row.from_stage,
                "to_stage": row.to_stage,
                "reason": row.reason,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "status": row.status,
                "created_by_name": _user_name(db, row.created_by_id),
                "created_at": _to_json_value(row.created_at),
                "resolved_at": _to_json_value(row.resolved_at),
                "resolved_by_name": _user_name(db, row.resolved_by_id),
            }
            for row in feedback_rows
        ],
    }


def _sheet_title(title: str, used: set[str]) -> str:
    clean = re.sub(r"[\[\]:*?/\\]", " ", title).strip() or "Лист"
    clean = clean[:31]
    candidate = clean
    index = 2
    while candidate in used:
        suffix = f" {index}"
        candidate = clean[: 31 - len(suffix)] + suffix
        index += 1
    used.add(candidate)
    return candidate


def build_xlsx(db: Session, project: Project, registry: str) -> bytes:
    if registry == "all":
        keys = list(REGISTRIES)
    elif registry in REGISTRIES:
        keys = [registry]
    else:
        raise ExportError(f"Реестр «{registry}» не найден")
    workbook = Workbook()
    workbook.remove(workbook.active)
    used_titles: set[str] = set()
    for key in keys:
        entry = REGISTRIES[key]
        worksheet = workbook.create_sheet(_sheet_title(entry["title"], used_titles))
        columns = entry["columns"]
        worksheet.append([title for title, _ in columns])
        for record in _registry_rows(db, project.id, key):
            worksheet.append([registry_cell_value(getter(record)) for _, getter in columns])
        for index, (title, _) in enumerate(columns, start=1):
            width = len(str(title))
            for row_index in range(2, worksheet.max_row + 1):
                value = worksheet.cell(row=row_index, column=index).value
                if value is not None:
                    width = max(width, len(str(value)))
            worksheet.column_dimensions[get_column_letter(index)].width = min(60, width + 2)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def build_csv(db: Session, project: Project, registry: str) -> bytes:
    if registry not in REGISTRIES:
        raise ExportError(f"Реестр «{registry}» не найден")
    entry = REGISTRIES[registry]
    columns = entry["columns"]
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, delimiter=";")
    writer.writerow([title for title, _ in columns])
    for record in _registry_rows(db, project.id, registry):
        writer.writerow([registry_cell_value(getter(record)) for _, getter in columns])
    return buffer.getvalue().encode("utf-8-sig")


def view_markdown(view: GeneratedView) -> str:
    return view.content_md or ""


def view_html(view: GeneratedView) -> str:
    body = markdown.markdown(view.content_md or "", extensions=["tables"])
    title = view.view_type
    return (
        "<!DOCTYPE html>\n"
        '<html lang="ru">\n'
        "<head>\n"
        '<meta charset="utf-8">\n'
        f"<title>{title}</title>\n"
        "</head>\n"
        "<body>\n"
        f"{body}\n"
        "</body>\n"
        "</html>\n"
    )


__all__ = [
    "EXPORT_FORMAT",
    "EXPORT_FORMAT_VERSION",
    "REGISTRIES",
    "ExportError",
    "build_csv",
    "build_project_archive",
    "build_xlsx",
    "list_registries",
    "registry_cell_value",
    "registry_json_rows",
    "view_html",
    "view_markdown",
]
