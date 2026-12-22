REQUIRED_TERM_KEYS = (
    "transport_kind",
    "trip",
    "phase",
    "vehicle",
    "operator",
    "control_center",
    "crew",
    "route",
    "route_section",
    "route_node",
    "fallback_state",
    "mrc",
    "emergency_state",
)

SEA_TERMS = {
    "transport_kind": "морское судоходство",
    "trip": "рейс",
    "phase": "фаза рейса",
    "vehicle": "судно",
    "operator": "судоводитель",
    "control_center": "центр дистанционного управления (ЦДУ)",
    "crew": "экипаж",
    "route": "маршрут",
    "route_section": "участок маршрута",
    "route_node": "узел маршрута",
    "fallback_state": "резервное состояние",
    "mrc": "состояние минимального риска (СМР)",
    "emergency_state": "аварийная стоянка (АСт)",
}

RIVER_TERMS = {
    **SEA_TERMS,
    "transport_kind": "внутренние водные пути",
}

RAILWAY_TERMS = {
    "transport_kind": "железнодорожный транспорт",
    "trip": "поездка",
    "phase": "фаза поездки",
    "vehicle": "поезд",
    "operator": "машинист",
    "control_center": "диспетчерский центр",
    "crew": "локомотивная бригада",
    "route": "маршрут",
    "route_section": "перегон",
    "route_node": "станция или узел",
    "fallback_state": "резервное состояние",
    "mrc": "состояние минимального риска (безопасная остановка)",
    "emergency_state": "аварийная остановка",
}

ROAD_TERMS = {
    "transport_kind": "автомобильный транспорт",
    "trip": "поездка",
    "phase": "фаза поездки",
    "vehicle": "транспортное средство",
    "operator": "водитель",
    "control_center": "диспетчерский центр",
    "crew": "экипаж или оператор",
    "route": "маршрут",
    "route_section": "участок дороги",
    "route_node": "перекрёсток или остановочный пункт",
    "fallback_state": "резервное состояние",
    "mrc": "состояние минимального риска (безопасная остановка)",
    "emergency_state": "аварийная остановка",
}

TRAM_TERMS = {
    **ROAD_TERMS,
    "transport_kind": "трамвай",
    "vehicle": "трамвай",
    "route_section": "перегон",
    "route_node": "остановочный пункт или перекрёсток",
}

METRO_TERMS = {
    **RAILWAY_TERMS,
    "transport_kind": "метро",
    "vehicle": "поезд метро",
    "route_section": "перегон",
    "route_node": "станция или депо",
}

AVIATION_TERMS = {
    "transport_kind": "воздушный транспорт",
    "trip": "полёт",
    "phase": "фаза полёта",
    "vehicle": "воздушное судно",
    "operator": "пилот",
    "control_center": "центр управления полётами",
    "crew": "экипаж",
    "route": "маршрут полёта",
    "route_section": "участок маршрута",
    "route_node": "аэродром или контрольная точка",
    "fallback_state": "резервное состояние",
    "mrc": "состояние минимального риска (зона ожидания)",
    "emergency_state": "аварийная посадка",
}

CUSTOM_TERMS = {
    "transport_kind": "пользовательский вид транспорта",
    "trip": "миссия",
    "phase": "фаза миссии",
    "vehicle": "транспортное средство",
    "operator": "оператор",
    "control_center": "центр управления",
    "crew": "персонал",
    "route": "маршрут",
    "route_section": "участок маршрута",
    "route_node": "узел маршрута",
    "fallback_state": "резервное состояние",
    "mrc": "состояние минимального риска",
    "emergency_state": "аварийное состояние",
}

DEFAULT_SETTINGS = {
    "expert_significance_threshold": 3.5,
    "kendall_w_min": 0.5,
    "p_value_max": 0.05,
    "cohen_kappa_min": 0.7,
    "exposure_coverage_target": 0.9,
    "confidence_level": 0.95,
    "argument_confidence_target": 0.8,
    "hysteresis_sigma_multiplier": 2,
    "monitor_tick_seconds": 1,
    "boundary_buffer_hysteresis_sigma": 2,
    "preliminary_tmr_remote_seconds": 90,
    "preliminary_tmr_onboard_seconds": 1200,
    "time_margin_delta_seconds": 90,
    "transfer_time_seconds": 60,
    "exposure_years_min": 10,
    "experts_min": 5,
    "checklists_min": 2,
    "kappa_min": 1.0,
    "completeness_target": 1.0,
    "coverage_pairs_target": 1.0,
    "unseen_probability_max": 0.001,
    "sufficiency_episodes_min": 20,
    "safety_confidence_target": 0.8,
    "l_min": 1000,
    "delta_s": 250,
    "k_max": 20,
    "tolerance_ratio": 0.25,
    "grouping_omega": 2,
    "l_max_nu_sec": 2,
    "l_max_ku_sec": 2,
    "b_min_mbps": 0.1,
    "eta_min": 0.95,
    "workload_limit_w_star": 0.7,
    "simultaneous_probability_max": 0.05,
}


def criterion_models(dynamic: str) -> dict:
    """Возвращает блок моделей критериев с выбором динамической модели."""
    return {"dynamic": dynamic}


def default_settings() -> dict:
    """Возвращает независимую копию параметров процедур по умолчанию."""
    return dict(DEFAULT_SETTINGS)


def normative_hierarchy(level_four: str) -> list[dict]:
    """Строит шесть уровней иерархии нормативных документов с уточнением четвёртого уровня."""
    return [
        {"level": 1, "name": "Международные конвенции и стандарты"},
        {"level": 2, "name": "Национальный закон"},
        {"level": 3, "name": "Подзаконный акт"},
        {"level": 4, "name": level_four},
        {"level": 5, "name": "Местные правила"},
        {"level": 6, "name": "Внутренние процедуры эксплуатанта"},
    ]


def agent_templates(onboard: str, remote: str) -> list[dict]:
    """Возвращает роли агентов с уточнением ролей на борту и удалённого оператора."""
    return [
        {"code": "auto", "name": "Автоматика"},
        {"code": "onboard", "name": onboard},
        {"code": "remote", "name": remote},
        {"code": "external", "name": "Внешняя служба"},
    ]


BUILTIN_PROFILES: list[dict] = [
    {
        "code": "sea",
        "name": "Морской транспорт",
        "description": "Морские автономные суда: порты, фарватеры, открытое море, гидрометеорология и приливы.",
        "config": {
            "terms": SEA_TERMS,
            "layers": [
                {"code": "C1", "name": "Внешняя среда и гидрометеорология"},
                {"code": "C2", "name": "Путь и инфраструктура"},
                {"code": "C3", "name": "Движение и другие участники"},
                {"code": "C4", "name": "Связь и навигация"},
                {"code": "C5", "name": "Состояние судна"},
                {"code": "C6", "name": "Организация и персонал"},
                {"code": "C7", "name": "Фаза рейса"},
            ],
            "phase_templates": [
                "выход из порта",
                "прибрежное плавание",
                "плавание в узкости",
                "переход открытым морем",
                "постановка на якорь",
            ],
            "function_templates": [
                "удержание на траектории",
                "расхождение с другими судами",
                "контроль скорости",
                "постановка на якорь",
            ],
            "fallback_templates": [
                {"code": "МС-1", "name": "Удержание на позиции вне судового хода", "level": "mrc"},
                {"code": "АС-1", "name": "Аварийная стоянка", "level": "emergency"},
            ],
            "agent_templates": agent_templates("Экипаж на борту", "Оператор ЦДУ"),
            "node_templates": ["порт", "причал", "якорная стоянка", "шлюз"],
            "section_templates": ["фарватер", "узкость", "открытое море"],
            "situation_templates": ["расхождение", "обгон", "шлюзование", "перекат"],
            "modifier_templates": ["ночь", "туман", "лёд", "сильный ветер"],
            "normative_hierarchy": normative_hierarchy("Правила классификационного общества"),
            "criterion_models": criterion_models("quadratic_water"),
            "defaults": default_settings(),
        },
    },
    {
        "code": "river",
        "name": "Внутренние водные пути",
        "description": "Речные и смешанные суда: плёсы, перекаты, шлюзы, мостовые переходы, навигационный период.",
        "config": {
            "terms": RIVER_TERMS,
            "layers": [
                {"code": "C1", "name": "Внешняя среда и гидрометеорология"},
                {"code": "C2", "name": "Судовой ход и путевые условия"},
                {"code": "C3", "name": "Движение и другие суда"},
                {"code": "C4", "name": "Связь и навигация"},
                {"code": "C5", "name": "Состояние судна"},
                {"code": "C6", "name": "Организация и персонал"},
                {"code": "C7", "name": "Фаза рейса"},
            ],
            "phase_templates": [
                "плёс",
                "перекат",
                "шлюзование",
                "мостовой переход",
                "швартовка",
            ],
            "function_templates": [
                "удержание на судовом ходу",
                "расхождение со встречными судами",
                "контроль скорости",
                "швартовка",
            ],
            "fallback_templates": [
                {"code": "МС-1", "name": "Ожидание у причала или на рейде", "level": "mrc"},
                {"code": "АС-1", "name": "Аварийная стоянка вне судового хода", "level": "emergency"},
            ],
            "agent_templates": agent_templates("Экипаж на борту", "Оператор ЦДУ"),
            "node_templates": ["причал", "шлюз", "мостовой переход"],
            "section_templates": ["плёс", "перекат", "рейд"],
            "situation_templates": ["расхождение", "обгон", "шлюзование", "перекат"],
            "modifier_templates": ["ночь", "туман", "лёд", "сильный ветер"],
            "normative_hierarchy": normative_hierarchy(
                "Правила классификационного общества и правила внутренних водных путей"
            ),
            "criterion_models": criterion_models("quadratic_water"),
            "defaults": default_settings(),
        },
    },
    {
        "code": "railway",
        "name": "Железнодорожный транспорт",
        "description": "Автономные поезда и маневровые локомотивы: перегоны, станции, переезды, депо.",
        "config": {
            "terms": RAILWAY_TERMS,
            "layers": [
                {"code": "C1", "name": "Внешняя среда и погода"},
                {"code": "C2", "name": "Путь и инфраструктура"},
                {"code": "C3", "name": "Движение и другие участники"},
                {"code": "C4", "name": "Связь и сигнализация"},
                {"code": "C5", "name": "Состояние подвижного состава"},
                {"code": "C6", "name": "Организация и персонал"},
                {"code": "C7", "name": "Фаза поездки"},
            ],
            "phase_templates": [
                "перегон",
                "станция",
                "переезд",
                "маневровая работа",
                "депо",
            ],
            "function_templates": [
                "удержание на маршруте",
                "контроль скорости и торможение",
                "расхождение с другими поездами",
                "остановка на станции",
            ],
            "fallback_templates": [
                {"code": "МС-1", "name": "Остановка поезда на безопасном участке", "level": "mrc"},
                {"code": "АС-1", "name": "Аварийная остановка", "level": "emergency"},
            ],
            "agent_templates": agent_templates("Оператор на борту", "Удалённый оператор"),
            "node_templates": ["станция", "переезд", "депо", "платформа"],
            "section_templates": ["перегон", "станционный путь", "подъездной путь"],
            "situation_templates": ["перегон", "станция", "переезд"],
            "modifier_templates": ["ночь", "туман", "снег"],
            "normative_hierarchy": normative_hierarchy(
                "Отраслевой стандарт и правила инфраструктурного оператора"
            ),
            "criterion_models": criterion_models("deceleration_rail"),
            "defaults": default_settings(),
        },
    },
    {
        "code": "road",
        "name": "Автомобильный транспорт",
        "description": "Автономные автомобили и беспилотные грузовики: дороги, перекрёстки, остановки, погодные условия.",
        "config": {
            "terms": ROAD_TERMS,
            "layers": [
                {"code": "C1", "name": "Погода и видимость"},
                {"code": "C2", "name": "Дорога и инфраструктура"},
                {"code": "C3", "name": "Транспортный поток"},
                {"code": "C4", "name": "Связь и навигация"},
                {"code": "C5", "name": "Состояние транспортного средства"},
                {"code": "C6", "name": "Организация и персонал"},
                {"code": "C7", "name": "Фаза поездки"},
            ],
            "phase_templates": [
                "магистраль",
                "городская улица",
                "перекрёсток",
                "остановка",
                "парковка",
            ],
            "function_templates": [
                "удержание в полосе",
                "расхождение с другими участниками",
                "контроль скорости",
                "остановка в безопасном месте",
            ],
            "fallback_templates": [
                {"code": "МС-1", "name": "Безопасная остановка на обочине", "level": "mrc"},
                {"code": "АС-1", "name": "Аварийная остановка", "level": "emergency"},
            ],
            "agent_templates": agent_templates("Оператор на борту", "Удалённый оператор"),
            "node_templates": ["перекрёсток", "остановка", "парковка", "съезд"],
            "section_templates": ["магистраль", "городская улица", "загородная дорога"],
            "situation_templates": ["перекрёсток", "обгон", "пешеходный переход"],
            "modifier_templates": ["ночь", "дождь", "туман", "гололёд"],
            "normative_hierarchy": normative_hierarchy(
                "Отраслевой стандарт и технические регламенты"
            ),
            "criterion_models": criterion_models("deceleration_road"),
            "defaults": default_settings(),
        },
    },
    {
        "code": "tram",
        "name": "Трамвай",
        "description": "Автономный трамвай: перегоны, остановочные пункты, перекрёстки, уличное движение.",
        "config": {
            "terms": TRAM_TERMS,
            "layers": [
                {"code": "C1", "name": "Погода и видимость"},
                {"code": "C2", "name": "Путь и контактная сеть"},
                {"code": "C3", "name": "Движение и другие участники"},
                {"code": "C4", "name": "Связь и навигация"},
                {"code": "C5", "name": "Состояние трамвая"},
                {"code": "C6", "name": "Организация и персонал"},
                {"code": "C7", "name": "Фаза поездки"},
            ],
            "phase_templates": ["перегон", "остановочный пункт", "перекрёсток", "депо"],
            "function_templates": [
                "удержание на траектории",
                "контроль скорости",
                "расхождение с участниками движения",
                "остановка на остановочном пункте",
            ],
            "fallback_templates": [
                {"code": "МС-1", "name": "Остановка на безопасном участке", "level": "mrc"},
                {"code": "АС-1", "name": "Аварийная остановка", "level": "emergency"},
            ],
            "agent_templates": agent_templates("Оператор на борту", "Удалённый оператор"),
            "node_templates": ["остановочный пункт", "перекрёсток", "депо"],
            "section_templates": ["перегон", "обособленный путь", "совмещённый путь"],
            "situation_templates": ["перегон", "перекрёсток", "пешеходный переход", "остановочный пункт"],
            "modifier_templates": ["ночь", "дождь", "туман", "гололёд"],
            "normative_hierarchy": normative_hierarchy(
                "Отраслевой стандарт и правила городского транспорта"
            ),
            "criterion_models": criterion_models("deceleration_road"),
            "defaults": default_settings(),
        },
    },
    {
        "code": "metro",
        "name": "Метро",
        "description": "Автономные поезда метрополитена: перегоны, станции, депо, тоннели.",
        "config": {
            "terms": METRO_TERMS,
            "layers": [
                {"code": "C1", "name": "Внешняя среда и параметры тоннеля"},
                {"code": "C2", "name": "Путь и инфраструктура"},
                {"code": "C3", "name": "Движение и другие поезда"},
                {"code": "C4", "name": "Связь и сигнализация"},
                {"code": "C5", "name": "Состояние поезда"},
                {"code": "C6", "name": "Организация и персонал"},
                {"code": "C7", "name": "Фаза поездки"},
            ],
            "phase_templates": ["перегон", "станция", "депо", "оборотный тупик"],
            "function_templates": [
                "удержание на маршруте",
                "контроль скорости",
                "остановка на станции",
                "открытие и закрытие дверей",
            ],
            "fallback_templates": [
                {"code": "МС-1", "name": "Остановка поезда на перегоне или станции", "level": "mrc"},
                {"code": "АС-1", "name": "Аварийная остановка", "level": "emergency"},
            ],
            "agent_templates": agent_templates("Оператор на борту", "Удалённый оператор"),
            "node_templates": ["станция", "депо", "оборотный тупик", "платформа"],
            "section_templates": ["перегон", "станционный путь", "тоннель"],
            "situation_templates": ["перегон", "станция", "оборотный тупик"],
            "modifier_templates": ["час пик", "задымление", "отключение освещения"],
            "normative_hierarchy": normative_hierarchy(
                "Отраслевой стандарт и правила метрополитена"
            ),
            "criterion_models": criterion_models("deceleration_road"),
            "defaults": default_settings(),
        },
    },
    {
        "code": "aviation",
        "name": "Воздушный транспорт",
        "description": "Автономные воздушные суда: руление, взлёт, набор высоты, крейсерский полёт, снижение, посадка.",
        "config": {
            "terms": AVIATION_TERMS,
            "layers": [
                {"code": "C1", "name": "Среда и погода"},
                {"code": "C2", "name": "Аэродром и воздушное пространство"},
                {"code": "C3", "name": "Воздушное движение"},
                {"code": "C4", "name": "Связь и навигация"},
                {"code": "C5", "name": "Состояние воздушного судна"},
                {"code": "C6", "name": "Организация и персонал"},
                {"code": "C7", "name": "Фаза полёта"},
            ],
            "phase_templates": [
                "руление",
                "взлёт",
                "набор высоты",
                "крейсерский полёт",
                "снижение и посадка",
            ],
            "function_templates": [
                "удержание на траектории",
                "эшелонирование",
                "контроль скорости",
                "посадка",
            ],
            "fallback_templates": [
                {"code": "МС-1", "name": "Зона ожидания", "level": "mrc"},
                {"code": "АС-1", "name": "Аварийная посадка", "level": "emergency"},
            ],
            "agent_templates": agent_templates("Пилот на борту", "Удалённый оператор"),
            "node_templates": ["аэродром", "контрольная точка", "рулёжная дорожка", "перрон"],
            "section_templates": [
                "взлётно-посадочная полоса",
                "воздушная трасса",
                "схема захода на посадку",
            ],
            "situation_templates": ["взлёт", "заход на посадку", "зона ожидания"],
            "modifier_templates": ["ночь", "обледенение", "сдвиг ветра"],
            "normative_hierarchy": normative_hierarchy(
                "Стандарты и рекомендуемая практика ИКАО, отраслевые стандарты"
            ),
            "criterion_models": criterion_models("deceleration_generic"),
            "defaults": default_settings(),
        },
    },
    {
        "code": "custom",
        "name": "Пользовательский вид транспорта",
        "description": "Нейтральный профиль для других видов автономного транспорта. Термины и шаблоны настраиваются.",
        "config": {
            "terms": CUSTOM_TERMS,
            "layers": [
                {"code": "C1", "name": "Внешняя среда"},
                {"code": "C2", "name": "Путь и инфраструктура"},
                {"code": "C3", "name": "Движение и другие участники"},
                {"code": "C4", "name": "Связь и навигация"},
                {"code": "C5", "name": "Состояние транспортного средства"},
                {"code": "C6", "name": "Организация и персонал"},
                {"code": "C7", "name": "Фаза миссии"},
            ],
            "phase_templates": [
                "подготовка к миссии",
                "выход на маршрут",
                "движение по маршруту",
                "прибытие в пункт назначения",
                "завершение миссии",
            ],
            "function_templates": [
                "удержание на траектории",
                "контроль скорости",
                "расхождение с другими участниками",
                "остановка в безопасном месте",
                "возврат в резервное состояние",
            ],
            "fallback_templates": [
                {"code": "МС-1", "name": "Состояние минимального риска", "level": "mrc"},
                {"code": "АС-1", "name": "Аварийное состояние", "level": "emergency"},
            ],
            "agent_templates": agent_templates("Оператор на борту", "Удалённый оператор"),
            "node_templates": ["узел маршрута", "остановочный пункт", "пункт назначения"],
            "section_templates": ["участок маршрута", "основной участок", "подъездной участок"],
            "situation_templates": ["движение по маршруту", "остановка", "маневрирование"],
            "modifier_templates": ["ночь", "плохая видимость", "сильный ветер", "отказ связи"],
            "normative_hierarchy": normative_hierarchy("Отраслевой стандарт"),
            "criterion_models": criterion_models("quadratic_generic"),
            "defaults": default_settings(),
        },
    },
]


def builtin_profile_templates() -> list[dict]:
    """Возвращает шаблоны профилей для создания видов транспорта администратором."""
    return [
        {
            "code": item["code"],
            "name": item["name"],
            "description": item["description"],
            "config": item["config"],
        }
        for item in BUILTIN_PROFILES
    ]


def find_builtin_profile(code: str) -> dict | None:
    """Находит шаблон профиля по коду."""
    for item in BUILTIN_PROFILES:
        if item["code"] == code:
            return item
    return None
