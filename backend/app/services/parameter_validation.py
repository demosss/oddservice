import re
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import Parameter

CODE_PATTERN = re.compile(r"^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$")
PARAMETER_DATA_TYPES = ("bool", "cat", "ord", "num")
ASSIGNMENT_METHODS = ("restrictive", "permissive")
LEVELS = (0, 1, 2)


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def validate_parameter(
    db: Session,
    classification_id: int,
    data: dict,
    parameter_id: int | None = None,
) -> list[str]:
    """Проверяет параметр классификации и возвращает перечень текстов ошибок на русском языке."""
    errors: list[str] = []

    code = data.get("code")
    code = code.strip() if isinstance(code, str) else ""
    if not code:
        errors.append("Укажите идентификатор параметра")
    elif len(code) > 100:
        errors.append("Идентификатор параметра не должен превышать 100 символов")
    elif not CODE_PATTERN.match(code):
        errors.append(
            "Идентификатор параметра может содержать только латинские буквы, цифры, точку "
            "и подчёркивание"
        )
    else:
        query = db.query(Parameter).filter(
            Parameter.classification_id == classification_id, Parameter.code == code
        )
        if parameter_id is not None:
            query = query.filter(Parameter.id != parameter_id)
        if query.first() is not None:
            errors.append(f"Параметр с идентификатором «{code}» уже существует")

    name = data.get("name")
    name = name.strip() if isinstance(name, str) else ""
    if not name:
        errors.append("Укажите название параметра")
    elif len(name) > 255:
        errors.append("Название параметра не должно превышать 255 символов")

    level = data.get("level", 1)
    if not isinstance(level, int) or isinstance(level, bool) or level not in LEVELS:
        errors.append("Уровень детализации должен быть 0, 1 или 2")
        level = None

    data_type = data.get("data_type")
    if level == 0:
        if data_type != "layer":
            errors.append("Для слоя тип параметра должен быть layer")
    elif level in (1, 2):
        if data_type not in PARAMETER_DATA_TYPES:
            errors.append("Тип параметра должен быть bool, cat, ord или num")
        elif data_type == "layer":
            errors.append("Тип layer допустим только для слоя")
    elif data_type is not None and data_type not in (*PARAMETER_DATA_TYPES, "layer"):
        errors.append("Тип параметра должен быть bool, cat, ord, num или layer")

    parent_id = data.get("parent_id")
    parent: Parameter | None = None
    if parent_id is not None:
        if parameter_id is not None and parent_id == parameter_id:
            errors.append("Параметр не может быть родителем самого себя")
        else:
            parent = db.get(Parameter, parent_id)
            if parent is None or parent.classification_id != classification_id:
                errors.append("Родительский параметр не найден в классификации")
                parent = None

    layer_code = data.get("layer_code")
    layer_code = layer_code.strip() if isinstance(layer_code, str) else ""

    if level == 0:
        if parent_id is not None:
            errors.append("Слой не может иметь родительский параметр")
        if code and layer_code != code:
            errors.append("Для слоя код слоя должен совпадать с идентификатором параметра")
    elif level == 1:
        if parent is not None and parent.level != 0:
            errors.append("Родителем параметра уровня УД 1 может быть только слой")
        if not layer_code:
            errors.append("Укажите код слоя")
        elif parent is not None and parent.level == 0 and layer_code != parent.code:
            errors.append("Код слоя должен совпадать с кодом родительского слоя")
    elif level == 2:
        if parent is None:
            if parent_id is None:
                errors.append("Для параметра уровня УД 2 необходимо указать родительский параметр")
        elif parent.level != 1:
            errors.append("Родителем параметра уровня УД 2 может быть только параметр уровня УД 1")
        elif not layer_code:
            errors.append("Укажите код слоя")
        elif layer_code != parent.layer_code:
            errors.append(
                "Код слоя для параметра уровня УД 2 должен совпадать с кодом слоя "
                "родительского параметра"
            )

    if level in (1, 2) and layer_code:
        layers = (
            db.query(Parameter.code)
            .filter(Parameter.classification_id == classification_id, Parameter.level == 0)
            .all()
        )
        layer_codes = {row[0] for row in layers}
        if layer_codes and layer_code not in layer_codes:
            errors.append(f"Слой «{layer_code}» не найден в классификации")

    value_domain = data.get("value_domain")
    if value_domain is None:
        value_domain = {}
    if not isinstance(value_domain, dict):
        errors.append("Область значений должна быть объектом JSON")
        value_domain = {}

    if data_type == "num":
        unit = data.get("unit")
        if not isinstance(unit, str) or not unit.strip():
            errors.append("Для числового параметра укажите единицу измерения")
        minimum = value_domain.get("min")
        maximum = value_domain.get("max")
        if minimum is None or maximum is None:
            errors.append("Для числового параметра укажите минимальное и максимальное значения")
        elif not _is_number(minimum) or not _is_number(maximum):
            errors.append("Границы числового диапазона должны быть числами")
        elif minimum >= maximum:
            errors.append("Минимальное значение должно быть меньше максимального")
        step = value_domain.get("step")
        if step is not None and (not _is_number(step) or step <= 0):
            errors.append("Шаг числового диапазона должен быть положительным числом")
    elif data_type in ("cat", "ord"):
        options = value_domain.get("options")
        if not isinstance(options, list) or len(options) == 0:
            errors.append(
                "Для категориального или упорядоченного параметра укажите список значений"
            )
        elif any(not isinstance(option, str) or not option.strip() for option in options):
            errors.append("Значения перечня должны быть непустыми строками")
        elif len(set(options)) != len(options):
            errors.append("Значения перечня не должны повторяться")

    granularity = data.get("dataset_granularity", "scene")
    if granularity not in ("scene", "frame", "object"):
        errors.append("Уровень атрибута датасета должен быть scene, frame или object")
    if level in (1, 2) and data.get("use_in_situations") and data_type == "num":
        bins = value_domain.get("bins")
        if not isinstance(bins, list) or not bins:
            errors.append("Для числовой оси ситуаций укажите хотя бы один интервал")
        else:
            previous = None
            codes: set[str] = set()
            for index, item in enumerate(bins, start=1):
                if not isinstance(item, dict):
                    errors.append(f"Интервал {index} должен быть объектом")
                    continue
                code_value = item.get("code")
                if not isinstance(code_value, str) or not code_value.strip():
                    errors.append(f"Интервал {index}: укажите машиночитаемый код")
                elif code_value in codes:
                    errors.append(f"Код интервала «{code_value}» повторяется")
                else:
                    codes.add(code_value)
                low = item.get("min")
                high = item.get("max")
                if not _is_number(low) or not _is_number(high) or low >= high:
                    errors.append(f"Интервал {index}: минимум должен быть меньше максимума")
                    continue
                if previous is not None:
                    previous_high, previous_include = previous
                    current_include = bool(item.get("include_min", True))
                    if previous_high > low or (
                        previous_high == low and previous_include and current_include
                    ):
                        errors.append("Интервалы числовой оси не должны пересекаться")
                previous = (high, bool(item.get("include_max", False)))

    assignment_method = data.get("assignment_method", "restrictive")
    if assignment_method not in ASSIGNMENT_METHODS:
        errors.append("Способ задания должен быть restrictive или permissive")

    if data.get("is_calculated"):
        formula = data.get("calc_formula")
        if not isinstance(formula, str) or not formula.strip():
            errors.append("Для расчётного параметра укажите формулу")

        inputs = data.get("calc_inputs")
        if not isinstance(inputs, list) or len(inputs) == 0:
            errors.append("Для расчётного параметра укажите входные параметры")
        else:
            existing = {
                row[0]
                for row in db.query(Parameter.code)
                .filter(Parameter.classification_id == classification_id)
                .all()
            }
            own_codes = {code} if code else set()
            if parameter_id is not None:
                current = db.get(Parameter, parameter_id)
                if current is not None:
                    own_codes.add(current.code)
                    existing.add(current.code)
            for item in inputs:
                if not isinstance(item, str) or not item.strip():
                    errors.append("Коды входных параметров должны быть непустыми строками")
                elif item in own_codes:
                    errors.append("Расчётный параметр не может ссылаться на самого себя")
                elif item not in existing:
                    errors.append(f"Входной параметр «{item}» не найден в классификации")

        relative_error = data.get("relative_error")
        if relative_error is not None:
            if not _is_number(relative_error) or relative_error < 0 or relative_error > 1:
                errors.append("Относительная ошибка должна быть числом от 0 до 1")

    return errors
