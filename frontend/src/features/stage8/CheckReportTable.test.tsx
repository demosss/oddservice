import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { CheckReportTable } from '@/features/stage8/CheckReportTable'
import type { Stage8CheckReport, Stage8Violation } from '@/types'

function violation(overrides: Partial<Stage8Violation> = {}): Stage8Violation {
  return {
    number: 1,
    group: 'types',
    group_label: 'Типы и области',
    scope: 3,
    object: 'Утверждение УТ-001',
    statement_codes: ['УТ-001'],
    pair: 'ФН-01 × Ф-01',
    violation: 'Значение 20000 параметра «C1.visibility_m» выше допустимого максимума 10000',
    error_kind: 'out_of_domain',
    error_kind_label: 'Значение вне области значений параметра',
    decision: 'Исправить в спецификации (шаг 8.2)',
    return_stage: null,
    new_version: null,
    status: 'open',
    ...overrides,
  }
}

function report(overrides: Partial<Stage8CheckReport> = {}): Stage8CheckReport {
  const results = overrides.results ?? []
  return {
    id: 1,
    specification_id: 5,
    specification_version: '1.0.0',
    run_at: '2026-12-23T07:30:00',
    passed: results.length === 0,
    is_current: true,
    results,
    summary: {
      fingerprint: 'abc',
      specification_version: '1.0.0',
      ontology_version: '1.0.0',
      statements_count: 3,
      pairs_count: 1,
      kappa_spec: 1,
      kappa_required: 1,
      kappa_covered: 1,
      kappa_pairs: [],
      open_count: results.filter((item) => item.status === 'open').length,
      fixed_count: results.filter((item) => item.status === 'fixed').length,
      warnings: [],
      groups: [
        { group: 'types', label: 'Типы и области', scope: 3, violations_count: 0, passed: true },
        { group: 'uniqueness', label: 'Однозначность', scope: 1, violations_count: 0, passed: true },
        { group: 'nesting', label: 'Вложенность', scope: 1, violations_count: 0, passed: true },
        { group: 'completeness', label: 'Полнота', scope: 1, violations_count: 0, passed: true },
        { group: 'traceability', label: 'Прослеживаемость', scope: 3, violations_count: 0, passed: true },
      ],
    },
    created_by_id: 1,
    created_by_name: 'Администратор',
    ...overrides,
  }
}

function renderTable(
  value: Stage8CheckReport,
  onFix: (code: string) => void = () => undefined,
  canEdit = true,
) {
  return render(
    <MemoryRouter>
      <CheckReportTable report={value} projectId={10} canEdit={canEdit} onFixStatement={onFix} />
    </MemoryRouter>,
  )
}

describe('CheckReportTable', () => {
  it('показывает все пять групп и статус «Пройдено» без нарушений', () => {
    renderTable(report())

    expect(screen.getByTestId('checks-status')).toHaveTextContent('Пройдено')
    expect(screen.getByTestId('checks-kappa')).toHaveTextContent('κ_spec = 1 (1 из 1)')
    for (const group of ['types', 'uniqueness', 'nesting', 'completeness', 'traceability']) {
      const row = screen.getByTestId(`group-${group}`)
      expect(within(row).getByText('Пройдено')).toBeInTheDocument()
    }
    expect(screen.getAllByText('Нарушений нет.')).toHaveLength(5)
    expect(screen.getByRole('columnheader', { name: 'Этап возврата' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Новая версия' })).toBeInTheDocument()
  })

  it('группирует нарушения по группам проверок и показывает статус «Есть ошибки»', () => {
    const results = [
      violation(),
      violation({
        number: 2,
        group: 'completeness',
        group_label: 'Полнота',
        scope: 1,
        object: 'Пара ФН-01 × Ф-01',
        statement_codes: [],
        violation: 'Значимые параметры без ограничения и без явного разрешения: C1.wind_ms',
        error_kind: 'missing_constraint',
        error_kind_label: 'Значимый параметр без ограничения и без явного разрешения',
        decision: 'Вернуть на этап 5',
        return_stage: 5,
      }),
    ]
    const value = report({ results, passed: false })
    value.summary.kappa_spec = 0.5
    value.summary.kappa_required = 2
    value.summary.kappa_covered = 1
    value.summary.kappa_pairs = [
      { pair: 'ФН-01 × Ф-01', required: 2, covered: 1, missing: ['C1.wind_ms'] },
    ]
    renderTable(value)

    expect(screen.getByTestId('checks-status')).toHaveTextContent('Есть ошибки')
    expect(screen.getByTestId('checks-kappa')).toHaveTextContent('κ_spec = 0,5 (1 из 2)')

    const typesGroup = screen.getByTestId('group-types')
    expect(typesGroup).toHaveTextContent('нарушений: 1')
    expect(within(typesGroup).queryByText('Пройдено')).not.toBeInTheDocument()
    expect(screen.getByTestId('group-completeness')).toHaveTextContent('нарушений: 1')
    expect(within(screen.getByTestId('group-uniqueness')).getByText('Пройдено')).toBeInTheDocument()

    const rows = screen.getAllByTestId(/^violation-/)
    expect(rows).toHaveLength(2)
    const order = Array.from(
      screen.getByRole('table', { name: 'Отчёт автоматических проверок' }).querySelectorAll('tbody tr'),
    ).map((row) => row.getAttribute('data-testid'))
    expect(order.indexOf('violation-1')).toBeLessThan(order.indexOf('group-completeness'))
    expect(order.indexOf('group-completeness')).toBeLessThan(order.indexOf('violation-2'))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Значимые параметры без ограничения')
    expect(alert).toHaveTextContent('ФН-01 × Ф-01: C1.wind_ms')
  })

  it('показывает этап возврата ссылкой и позволяет исправить утверждение в спецификации', async () => {
    const onFix = vi.fn()
    const results = [
      violation(),
      violation({
        number: 2,
        group: 'nesting',
        group_label: 'Вложенность',
        object: 'Пара ФН-01 × Ф-01',
        statement_codes: ['УТ-002'],
        violation: 'ООА (УТ-002) шире ОЭП',
        error_kind: 'ooa_wider',
        error_kind_label: 'ООА шире ОЭП',
        decision: 'Вернуть на этап 5',
        return_stage: 5,
      }),
    ]
    renderTable(report({ results, passed: false }), onFix)

    const link = screen.getByRole('link', { name: 'Перейти на этап 5' })
    expect(link).toHaveAttribute('href', '/projects/10/stages/5')

    await userEvent.click(screen.getByRole('button', { name: 'Исправить в спецификации' }))
    expect(onFix).toHaveBeenCalledWith('УТ-001')
  })

  it('скрывает кнопку исправления без права редактирования и отмечает исправленные нарушения', () => {
    const results = [
      violation({ status: 'fixed', new_version: '1.0.1' }),
      violation({ number: 2, object: 'Утверждение УТ-002', statement_codes: ['УТ-002'] }),
    ]
    renderTable(report({ results, passed: false }), () => undefined, false)

    expect(screen.queryByRole('button', { name: 'Исправить в спецификации' })).not.toBeInTheDocument()
    const fixed = screen.getByTestId('violation-1')
    expect(within(fixed).getByText('Исправлено')).toBeInTheDocument()
    expect(fixed).toHaveTextContent('1.0.1')
    expect(screen.getByTestId('group-types')).toHaveTextContent('нарушений: 1')
  })

  it('предупреждает, что отчёт устарел', () => {
    renderTable(report({ is_current: false }))
    expect(screen.getByText('Отчёт устарел')).toBeInTheDocument()
  })
})
