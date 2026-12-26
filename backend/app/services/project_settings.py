import math
from dataclasses import dataclass
from typing import Any, Literal

SettingType = Literal["number", "integer", "boolean", "string"]


@dataclass(frozen=True)
class SettingSpec:
    """Описание типа и допустимых границ параметра процедур."""

    kind: SettingType
    minimum: float | None = None
    maximum: float | None = None


SETTINGS_SPEC: dict[str, SettingSpec] = {
    "expert_significance_threshold": SettingSpec("number", 0, 10),
    "kendall_w_min": SettingSpec("number", 0, 1),
    "p_value_max": SettingSpec("number", 0, 1),
    "cohen_kappa_min": SettingSpec("number", 0, 1),
    "exposure_coverage_target": SettingSpec("number", 0, 1),
    "confidence_level": SettingSpec("number", 0, 1),
    "argument_confidence_target": SettingSpec("number", 0, 1),
    "hysteresis_sigma_multiplier": SettingSpec("number", 0, 10),
    "monitor_tick_seconds": SettingSpec("number", 0.001, 3600),
    "boundary_buffer_hysteresis_sigma": SettingSpec("number", 0, 10),
    "preliminary_tmr_remote_seconds": SettingSpec("number", 0.001, 86400),
    "preliminary_tmr_onboard_seconds": SettingSpec("number", 0.001, 86400),
    "time_margin_delta_seconds": SettingSpec("number", 0.001, 86400),
    "transfer_time_seconds": SettingSpec("number", 0.001, 86400),
    "exposure_years_min": SettingSpec("number", 0.001, 1000),
    "experts_min": SettingSpec("integer", 1, 1000),
    "checklists_min": SettingSpec("integer", 1, 1000),
    "kappa_min": SettingSpec("number", 0, 1),
    "completeness_target": SettingSpec("number", 0, 1),
    "coverage_pairs_target": SettingSpec("number", 0, 1),
    "unseen_probability_max": SettingSpec("number", 0, 1),
    "sufficiency_episodes_min": SettingSpec("integer", 1, 100000),
    "safety_confidence_target": SettingSpec("number", 0, 1),
    "l_min": SettingSpec("number", 0.001, 1000000),
    "delta_s": SettingSpec("number", 0.001, 1000000),
    "k_max": SettingSpec("integer", 1, 1000),
    "tolerance_ratio": SettingSpec("number", 0, 1),
    "grouping_omega": SettingSpec("number", 1, 100),
    "l_max_nu_sec": SettingSpec("number", 0.001, 86400),
    "l_max_ku_sec": SettingSpec("number", 0.001, 86400),
    "b_min_mbps": SettingSpec("number", 0.001, 1000000),
    "eta_min": SettingSpec("number", 0, 1),
    "workload_limit_w_star": SettingSpec("number", 0, 1),
    "simultaneous_probability_max": SettingSpec("number", 0, 1),
}

DYNAMIC_MODEL_CODES = (
    "quadratic_water",
    "deceleration_rail",
    "deceleration_road",
    "deceleration_generic",
    "quadratic_generic",
)

STAGE5_KEYS = (
    "t_r",
    "delta_s",
    "z",
    "z_safety",
    "epsilon_r",
    "delta_v",
    "delta_kr",
    "d_dispersal",
    "rounding_step",
    "dynamic_model",
)

STAGE5_NON_NEGATIVE_KEYS = (
    "t_r",
    "delta_s",
    "z",
    "z_safety",
    "epsilon_r",
    "delta_v",
    "delta_kr",
    "d_dispersal",
    "rounding_step",
)


def validate_stage5_settings(value: Any) -> dict[str, Any]:
    """Проверяет настройки критериев этапа 5 в project.settings.stage5."""
    if not isinstance(value, dict):
        raise SettingsValidationError("Настройки этапа 5 должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, raw in value.items():
        if key not in STAGE5_KEYS:
            raise SettingsValidationError(f"Неизвестный параметр этапа 5: {key}")
        if key == "dynamic_model":
            if raw in (None, ""):
                normalized[key] = ""
                continue
            if not isinstance(raw, str) or raw not in DYNAMIC_MODEL_CODES:
                raise SettingsValidationError(
                    "Модель динамического критерия должна быть одной из: "
                    + ", ".join(DYNAMIC_MODEL_CODES)
                )
            normalized[key] = raw
            continue
        if isinstance(raw, bool) or not isinstance(raw, int | float):
            raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
        number = float(raw)
        if not math.isfinite(number):
            raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
        if key in STAGE5_NON_NEGATIVE_KEYS and number < 0:
            raise SettingsValidationError(f"Параметр «{key}» должен быть неотрицательным числом")
        if key == "rounding_step" and number <= 0:
            raise SettingsValidationError("Шаг округления порогов должен быть положительным числом")
        normalized[key] = number
    return normalized


STAGE6_KEYS = (
    "double_failure_p_star",
    "chi2",
    "n_consecutive",
    "t_end_hours",
    "detector_alpha",
)


def validate_stage6_settings(value: Any) -> dict[str, Any]:
    """Проверяет настройки этапа 6 в project.settings.stage6."""
    if not isinstance(value, dict):
        raise SettingsValidationError("Настройки этапа 6 должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, raw in value.items():
        if key not in STAGE6_KEYS:
            raise SettingsValidationError(f"Неизвестный параметр этапа 6: {key}")
        if key == "n_consecutive":
            if isinstance(raw, bool) or not isinstance(raw, int) or raw < 1:
                raise SettingsValidationError(
                    "Число последовательных превышений n должно быть целым числом не меньше 1"
                )
            normalized[key] = raw
            continue
        if isinstance(raw, bool) or not isinstance(raw, int | float):
            raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
        number = float(raw)
        if not math.isfinite(number):
            raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
        if key == "double_failure_p_star" and number < 0:
            raise SettingsValidationError("Порог p* должен быть неотрицательным числом")
        if key in ("chi2", "t_end_hours") and number <= 0:
            raise SettingsValidationError(f"Параметр «{key}» должен быть положительным числом")
        if key == "detector_alpha" and not 0 < number < 1:
            raise SettingsValidationError("Уровень значимости α должен быть в интервале (0; 1)")
        normalized[key] = number
    return normalized


STAGE7_KEYS = (
    "tmr_model",
    "delta_sec",
    "t_per_sec",
    "preliminary_mvr_sec",
    "map_cell_size",
    "target_oa_share",
    "condition_keys",
)

STAGE7_TMR_MODEL_KEYS = ("beta0", "beta1", "beta2", "beta3", "sigma", "q")


def validate_stage7_settings(value: Any) -> dict[str, Any]:
    """Проверяет настройки этапа 7 в project.settings.stage7."""
    if not isinstance(value, dict):
        raise SettingsValidationError("Настройки этапа 7 должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, raw in value.items():
        if key not in STAGE7_KEYS:
            raise SettingsValidationError(f"Неизвестный параметр этапа 7: {key}")
        if key == "tmr_model":
            if not isinstance(raw, dict):
                raise SettingsValidationError("Модель МВР должна быть объектом JSON")
            model: dict[str, float] = {}
            for model_key, model_raw in raw.items():
                if model_key not in STAGE7_TMR_MODEL_KEYS:
                    raise SettingsValidationError(
                        f"Неизвестный параметр модели МВР: {model_key}"
                    )
                if isinstance(model_raw, bool) or not isinstance(model_raw, int | float):
                    raise SettingsValidationError(
                        f"Параметр модели МВР «{model_key}» должен быть числом"
                    )
                number = float(model_raw)
                if not math.isfinite(number):
                    raise SettingsValidationError(
                        f"Параметр модели МВР «{model_key}» должен быть конечным числом"
                    )
                if model_key == "sigma" and number < 0:
                    raise SettingsValidationError(
                        "Стандартное отклонение σ должно быть неотрицательным числом"
                    )
                if model_key == "q" and not 0 < number < 1:
                    raise SettingsValidationError(
                        "Квантиль q должен быть числом в интервале (0; 1)"
                    )
                model[model_key] = number
            normalized[key] = model
            continue
        if key == "condition_keys":
            if not isinstance(raw, list):
                raise SettingsValidationError("Расчётные условия карты должны быть списком строк")
            keys: list[str] = []
            for item in raw:
                if not isinstance(item, str) or not item.strip():
                    raise SettingsValidationError(
                        "Каждое расчётное условие карты должно быть непустой строкой"
                    )
                text = item.strip()
                if len(text) > 100:
                    raise SettingsValidationError(
                        "Название расчётного условия не должно быть длиннее 100 символов"
                    )
                if text not in keys:
                    keys.append(text)
            if not keys:
                raise SettingsValidationError("Укажите хотя бы одно расчётное условие карты")
            normalized[key] = keys
            continue
        if isinstance(raw, bool) or not isinstance(raw, int | float):
            raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
        number = float(raw)
        if not math.isfinite(number):
            raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
        if number < 0:
            raise SettingsValidationError(f"Параметр «{key}» должен быть неотрицательным числом")
        if key == "map_cell_size" and number <= 0:
            raise SettingsValidationError("Размер ячейки карты ОЭП должен быть больше нуля")
        if key == "target_oa_share" and number > 1:
            raise SettingsValidationError("Целевая доля ОА должна быть числом от 0 до 1")
        normalized[key] = number
    return normalized


STAGE8_KEYS = (
    "node_times",
    "target_oa_time_share",
    "target_n_ho",
    "target_p_x",
    "monitor_tick_sec",
    "default_frequency_hz",
    "default_error",
)


def validate_stage8_settings(value: Any) -> dict[str, Any]:
    """Проверяет настройки этапа 8 в project.settings.stage8."""
    if not isinstance(value, dict):
        raise SettingsValidationError("Настройки этапа 8 должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, raw in value.items():
        if key not in STAGE8_KEYS:
            raise SettingsValidationError(f"Неизвестный параметр этапа 8: {key}")
        if key == "node_times":
            if not isinstance(raw, dict):
                raise SettingsValidationError(
                    "Время узлов node_times должно быть объектом «код узла или фазы → секунды»"
                )
            times: dict[str, float] = {}
            for code, seconds in raw.items():
                if not isinstance(code, str) or not code.strip() or len(code.strip()) > 100:
                    raise SettingsValidationError("Код узла или фазы времени узла должен быть непустой строкой")
                if isinstance(seconds, bool) or not isinstance(seconds, int | float):
                    raise SettingsValidationError(
                        f"Время узла «{code}» должно быть числом секунд"
                    )
                number = float(seconds)
                if not math.isfinite(number) or number < 0:
                    raise SettingsValidationError(
                        f"Время узла «{code}» должно быть неотрицательным конечным числом"
                    )
                times[code.strip()] = number
            normalized[key] = times
            continue
        if isinstance(raw, bool) or not isinstance(raw, int | float):
            raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
        number = float(raw)
        if not math.isfinite(number):
            raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
        if number < 0:
            raise SettingsValidationError(f"Параметр «{key}» должен быть неотрицательным числом")
        if key in ("target_oa_time_share", "target_p_x") and number > 1:
            raise SettingsValidationError(f"Параметр «{key}» должен быть числом от 0 до 1")
        if key in ("monitor_tick_sec", "default_frequency_hz") and number <= 0:
            raise SettingsValidationError(f"Параметр «{key}» должен быть положительным числом")
        normalized[key] = number
    return normalized


STAGE9_KEYS = (
    "runs_per_point",
    "nmin",
    "cov_target",
    "p_fail",
    "cl",
    "p_unseen_max",
    "t_hours",
)

STAGE9_INTEGER_KEYS = ("runs_per_point", "nmin")
STAGE9_UNIT_KEYS = ("cov_target", "p_fail", "cl", "p_unseen_max")


def validate_stage9_settings(value: Any) -> dict[str, Any]:
    """Проверяет настройки этапа 9 в project.settings.stage9."""
    if not isinstance(value, dict):
        raise SettingsValidationError("Настройки этапа 9 должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, raw in value.items():
        if key not in STAGE9_KEYS:
            raise SettingsValidationError(f"Неизвестный параметр этапа 9: {key}")
        if key in STAGE9_INTEGER_KEYS:
            if isinstance(raw, bool) or not isinstance(raw, int) or raw < 1:
                raise SettingsValidationError(
                    f"Параметр «{key}» должен быть целым положительным числом"
                )
            normalized[key] = raw
            continue
        if isinstance(raw, bool) or not isinstance(raw, int | float):
            raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
        number = float(raw)
        if not math.isfinite(number):
            raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
        if key in STAGE9_UNIT_KEYS:
            if number < 0 or number > 1:
                raise SettingsValidationError(f"Параметр «{key}» должен быть числом от 0 до 1")
        elif key == "t_hours" and number <= 0:
            raise SettingsValidationError("Параметр «t_hours» должен быть положительным числом")
        elif number < 0:
            raise SettingsValidationError(f"Параметр «{key}» должен быть неотрицательным числом")
        normalized[key] = number
    return normalized


STAGE4_WORKLOAD_KEYS = (
    "p",
    "q",
    "N",
    "T",
    "w_star",
    "p_star",
    "discrete_tasks",
    "dispatch_schedule",
)


def validate_stage4_settings(value: Any) -> dict[str, Any]:
    """Проверяет настройки нагрузки оператора в project.settings.stage4."""
    if not isinstance(value, dict):
        raise SettingsValidationError("Настройки этапа 4 должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, raw in value.items():
        if key not in STAGE4_WORKLOAD_KEYS:
            raise SettingsValidationError(f"Неизвестный параметр этапа 4: {key}")
        if key == "discrete_tasks":
            if raw is None:
                raw = []
            if not isinstance(raw, list):
                raise SettingsValidationError("Дискретные задачи должны быть массивом часов")
            tasks: list[float] = []
            for index, item in enumerate(raw, start=1):
                if isinstance(item, bool) or not isinstance(item, int | float):
                    raise SettingsValidationError(
                        f"Дискретная задача {index} должна быть числом часов"
                    )
                number = float(item)
                if not math.isfinite(number) or number < 0:
                    raise SettingsValidationError(
                        f"Дискретная задача {index} должна быть неотрицательным конечным числом"
                    )
                tasks.append(number)
            normalized[key] = tasks
        elif key == "dispatch_schedule":
            if raw is None:
                raw = ""
            if not isinstance(raw, str):
                raise SettingsValidationError("Расписание диспетчеризации должно быть строкой")
            normalized[key] = raw
        elif key == "N":
            if isinstance(raw, bool) or not isinstance(raw, int) or raw < 0:
                raise SettingsValidationError("Число транспортных средств N должно быть целым неотрицательным числом")
            normalized[key] = raw
        else:
            if isinstance(raw, bool) or not isinstance(raw, int | float):
                raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
            number = float(raw)
            if not math.isfinite(number):
                raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
            if key == "T":
                if number <= 0:
                    raise SettingsValidationError("Время T должно быть положительным числом")
            elif number < 0 or number > 1:
                raise SettingsValidationError(f"Параметр «{key}» должен быть числом от 0 до 1")
            normalized[key] = number
    return normalized

DEFAULT_SETTINGS_KEYS: tuple[str, ...] = tuple(SETTINGS_SPEC)

SETTING_TYPES: dict[str, SettingType] = {key: spec.kind for key, spec in SETTINGS_SPEC.items()}


class SettingsValidationError(ValueError):
    """Ошибка проверки параметров процедур."""


def _format_bound(value: float) -> str:
    return f"{value:g}"


def validate_settings(settings: Any) -> dict[str, Any]:
    """Проверяет параметры процедур и возвращает их нормализованную копию."""
    if not isinstance(settings, dict):
        raise SettingsValidationError("Параметры процедур должны быть объектом JSON")
    normalized: dict[str, Any] = {}
    for key, value in settings.items():
        if key == "stage4":
            normalized[key] = validate_stage4_settings(value)
            continue
        if key == "stage5":
            normalized[key] = validate_stage5_settings(value)
            continue
        if key == "stage6":
            normalized[key] = validate_stage6_settings(value)
            continue
        if key == "stage7":
            normalized[key] = validate_stage7_settings(value)
            continue
        if key == "stage8":
            normalized[key] = validate_stage8_settings(value)
            continue
        if key == "stage9":
            normalized[key] = validate_stage9_settings(value)
            continue
        spec = SETTINGS_SPEC.get(key)
        if spec is None:
            raise SettingsValidationError(f"Неизвестный параметр процедур: {key}")
        if spec.kind == "boolean":
            if not isinstance(value, bool):
                raise SettingsValidationError(f"Параметр «{key}» должен быть логическим значением")
        elif spec.kind == "string":
            if not isinstance(value, str):
                raise SettingsValidationError(f"Параметр «{key}» должен быть строкой")
        else:
            if isinstance(value, bool) or not isinstance(value, int | float):
                raise SettingsValidationError(f"Параметр «{key}» должен быть числом")
            if not math.isfinite(float(value)):
                raise SettingsValidationError(f"Параметр «{key}» должен быть конечным числом")
            if spec.kind == "integer" and not isinstance(value, int):
                raise SettingsValidationError(f"Параметр «{key}» должен быть целым числом")
            if spec.minimum is not None and value < spec.minimum:
                raise SettingsValidationError(
                    f"Параметр «{key}» должен быть не меньше {_format_bound(spec.minimum)}"
                )
            if spec.maximum is not None and value > spec.maximum:
                raise SettingsValidationError(
                    f"Параметр «{key}» должен быть не больше {_format_bound(spec.maximum)}"
                )
        normalized[key] = value
    return normalized


def merge_settings(
    profile_config: dict | None, project_settings: dict | None
) -> dict[str, Any]:
    """Объединяет значения по умолчанию профиля и переопределения проекта."""
    defaults = (profile_config or {}).get("defaults") or {}
    return {**defaults, **(project_settings or {})}
