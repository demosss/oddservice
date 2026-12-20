export interface StageInfo {
  number: number
  slug: string
  title: string
  short: string
  description: string
  stepFile: string
}

export const STAGES: StageInfo[] = [
  {
    number: 1,
    slug: 'classification',
    title: 'Классификация параметров ОЭП',
    short: 'Параметры и паспорта',
    description:
      'Единый язык описания условий эксплуатации: дерево параметров, паспорта, расчётные модели, опасные сочетания и значимые параметры.',
    stepFile: 'step-07-stage1.md',
  },
  {
    number: 2,
    slug: 'normative',
    title: 'Нормативные ограничения',
    short: 'Корпус и требования',
    description:
      'Корпус нормативных документов, реестр требований, нормативные утверждения ОЭП, пробелы, допущения и заинтересованные стороны.',
    stepFile: 'step-08-stage2-corpus-requirements.md',
  },
  {
    number: 3,
    slug: 'operations',
    title: 'Декомпозиция эксплуатации',
    short: 'Маршрут и фазы',
    description:
      'Целевая область эксплуатации, маршрут и граф, однородные участки, фазы, параметры фаз и экспозиция условий.',
    stepFile: 'step-10-stage3.md',
  },
  {
    number: 4,
    slug: 'systems',
    title: 'Декомпозиция систем и распределение функций',
    short: 'Функции и ФО₀',
    description:
      'Функциональная и физическая архитектура, наборы путей, ЕТО, структура управления, паспорта измерений и матрица ФО₀.',
    stepFile: 'step-11-stage4-architecture.md',
  },
  {
    number: 5,
    slug: 'boundaries',
    title: 'Граничные условия параметров',
    short: 'Критерии и границы',
    description:
      'Пороги по нормативному, динамическому, техническому и риск-ориентированному критериям, определяющий критерий k*, ООА и реестр границ.',
    stepFile: 'step-13-stage5-criteria-1.md',
  },
  {
    number: 6,
    slug: 'degradation',
    title: 'Деградация и отказы',
    short: 'СОЭП и резерв',
    description:
      'События деградации, АВПО и STPA, правила сужения и СОЭП, реакции, резервные состояния, восстановление и детекторы.',
    stepFile: 'step-16-stage6.md',
  },
  {
    number: 7,
    slug: 'composition',
    title: 'Композиция ПУЭ и передача управления',
    short: 'ПУЭ и автомат',
    description:
      'Композиция ПУЭ, эксперимент МВР, каталог резервных состояний, автомат режимов, КСР и точки запроса, карта ОЭП и доля ОА.',
    stepFile: 'step-17-stage7-composition.md',
  },
  {
    number: 8,
    slug: 'representation',
    title: 'Представление ПУЭ и мониторинг ОЭП',
    short: 'Спецификация и монитор',
    description:
      'Формальная спецификация, автоматические проверки, конфигурация монитора, представления, метрики и сравнение версий.',
    stepFile: 'step-19-stage8-spec-checks.md',
  },
  {
    number: 9,
    slug: 'verification',
    title: 'Верификация и валидация',
    short: 'Сценарии и испытания',
    description:
      'Сценарная матрица, точки проверки границ, план испытаний, протоколы, покрытие, статистическая достаточность и сходимость итераций.',
    stepFile: 'step-21-stage9.md',
  },
  {
    number: 10,
    slug: 'safety-argument',
    title: 'Аргументация безопасности и одобрение',
    short: 'Аргумент и одобрение',
    description:
      'Аргумент безопасности, матрица свидетельств, уверенность и трассировка, комплект документов, повторное одобрение, надзор и изменения.',
    stepFile: 'step-22-stage10.md',
  },
]

export function findStage(number: number): StageInfo | undefined {
  return STAGES.find((stage) => stage.number === number)
}
