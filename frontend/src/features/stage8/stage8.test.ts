import { describe, expect, it } from 'vitest'

import {
  formatKappa,
  formatSourceRef,
  groupViolations,
  parseSourceCode,
  sourceRefToInput,
} from '@/features/stage8/stage8'
import type { Stage8Violation } from '@/types'

function item(group: string, number: number): Stage8Violation {
  return {
    number,
    group,
    group_label: group,
    scope: 1,
    object: 'Объект',
    statement_codes: [],
    pair: null,
    violation: 'Нарушение',
    error_kind: 'x',
    error_kind_label: 'X',
    decision: '',
    return_stage: null,
    new_version: null,
    status: 'open',
  }
}

describe('stage8 helpers', () => {
  it('группирует нарушения в фиксированном порядке групп и сохраняет пустые группы', () => {
    const groups = groupViolations([item('traceability', 2), item('types', 1), item('types', 3)])
    expect(groups.map((group) => group.group)).toEqual([
      'types',
      'uniqueness',
      'nesting',
      'completeness',
      'traceability',
    ])
    expect(groups[0].items.map((value) => value.number)).toEqual([1, 3])
    expect(groups[1].items).toEqual([])
    expect(groups[0].label).toBe('types')
  })

  it('добавляет в конец неизвестные группы', () => {
    const groups = groupViolations([item('custom', 1)], [{ group: 'custom', label: 'Особая группа' }])
    expect(groups[groups.length - 1]).toMatchObject({ group: 'custom' })
    expect(groups[groups.length - 1].items).toHaveLength(1)
  })

  it('разбирает и форматирует источник обоснования', () => {
    expect(parseSourceCode('12')).toEqual({ id: 12 })
    expect(parseSourceCode(' П-001/C1.x ')).toEqual({ code: 'П-001/C1.x' })
    expect(parseSourceCode('')).toEqual({})
    expect(formatSourceRef(null)).toBe('–')
    expect(formatSourceRef({ type: 'boundary', code: 'П-001' })).toBe('Граница этапа 5: П-001')
    expect(formatSourceRef({ type: 'risk', id: 4 })).toBe('Риск: № 4')
    expect(sourceRefToInput({ type: 'event', id: 3 })).toBe('3')
    expect(sourceRefToInput({ type: 'event', id: 3, code: 'СД-1' })).toBe('СД-1')
    expect(sourceRefToInput(null)).toBe('')
  })

  it('форматирует κ_spec', () => {
    expect(formatKappa(1)).toBe('1')
    expect(formatKappa(0.5)).toBe('0,5')
    expect(formatKappa(null)).toBe('–')
  })
})
