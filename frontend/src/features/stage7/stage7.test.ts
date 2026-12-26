import { describe, expect, it } from 'vitest'

import {
  MAP_MODES,
  MAP_MODE_COLORS,
  buildTmrSubstitution,
  computeRequestPoint,
  formatPercent,
  formatWhole,
  mapModeColor,
  mergeMapRows,
  parseOptionalNumber,
} from '@/features/stage7/stage7'

describe('computeRequestPoint', () => {
  it('считает d_req по примеру методики: 1256 м при v = 4,2, МВР + Δ = 180, t_пер = 60, d_рс = 500', () => {
    const result = computeRequestPoint(4.2, 90, 90, 60, 500, 190)
    expect(result.dReq).toBeCloseTo(1256, 6)
    expect(result.reactionDistance).toBeCloseTo(756, 6)
    expect(result.maneuverDistance).toBeCloseTo(500, 6)
    expect(result.mvrPlusDelta).toBeCloseTo(180, 6)
    expect(result.satisfied).toBe(true)
    expect(result.transferOk).toBe(true)
    expect(result.substitution).toContain('1256')
  })

  it('проверяет строгое условие КСР > МВР + Δ и условие передачи КСР ≥ МВР + t_пер', () => {
    expect(computeRequestPoint(4.2, 90, 90, 60, 500, 180).satisfied).toBe(false)
    expect(computeRequestPoint(4.2, 90, 90, 60, 500, 181).satisfied).toBe(true)
    const transferShort = computeRequestPoint(4.2, 90, 10, 60, 100, 105)
    expect(transferShort.satisfied).toBe(true)
    expect(transferShort.transferOk).toBe(false)
    expect(computeRequestPoint(4.2, 90, 90, 60, 500).satisfied).toBeNull()
  })

  it('использует манёвр резервного состояния, если он длиннее передачи', () => {
    const result = computeRequestPoint(4.2, 90, 90, 60, 500)
    expect(result.maneuverDistance).toBeCloseTo(500, 6)
    expect(result.transferDistance).toBeCloseTo(252, 6)
    const transferLonger = computeRequestPoint(10, 10, 10, 60, 100)
    expect(transferLonger.maneuverDistance).toBeCloseTo(600, 6)
    expect(transferLonger.dReq).toBeCloseTo(800, 6)
  })
})

describe('buildTmrSubstitution', () => {
  it('подставляет коэффициенты модели и факторы замера', () => {
    const text = buildTmrSubstitution(
      { beta0: 3.5, beta1: 0.2, beta2: 0.1, beta3: 0.3, sigma: 0.5 },
      {
        factors: { n_vehicles: 2 },
        x_type: 0,
        x_load: 1,
        z_q: 1.645,
        ln_mvr: 4.5225,
        model_mvr_raw_sec: 92.07,
        model_mvr_sec: 93,
      },
    )
    expect(text).toContain('3.5')
    expect(text).toContain('(2 − 1)')
    expect(text).toContain('1.645·0.5')
    expect(text).toContain('≈ 93 с')
  })
})

describe('format helpers', () => {
  it('форматирует числа и разбирает десятичную запятую', () => {
    expect(formatWhole(93)).toBe('93')
    expect(formatWhole(93.5)).toBe('93.5')
    expect(formatWhole(null)).toBe('–')
    expect(parseOptionalNumber('4,2')).toBe(4.2)
    expect(parseOptionalNumber('')).toBeNull()
  })
})

describe('formatPercent', () => {
  it('форматирует долю в процентах с запятой', () => {
    expect(formatPercent(0.3333333)).toBe('33,3 %')
    expect(formatPercent(1)).toBe('100,0 %')
    expect(formatPercent(0.5, 0)).toBe('50 %')
    expect(formatPercent(null)).toBe('–')
    expect(formatPercent(undefined)).toBe('–')
  })
})

describe('mapModeColor', () => {
  it('возвращает цвет для каждого режима и нейтральный для неизвестного', () => {
    for (const mode of MAP_MODES) {
      expect(mapModeColor(mode)).toBe(MAP_MODE_COLORS[mode])
    }
    expect(mapModeColor('неизвестно')).toBe('#d4d4d8')
  })
})

describe('mergeMapRows', () => {
  const cell = (start: number, end: number, mode: string, extra: object = {}) => ({
    start_pos: start,
    end_pos: end,
    phase_code: 'Ф-01',
    node_code: null,
    mode,
    v_lim: 2,
    request_point: null,
    ...extra,
  })

  it('объединяет границы ячеек разных условий и подбирает режим по покрытию', () => {
    const rows = mergeMapRows(
      {
        основной: [cell(0, 1000, 'ОА'), cell(1000, 2000, 'КУ')],
        ночь: [cell(0, 500, 'НУ'), cell(500, 2000, 'КУ', { v_lim: null })],
      },
      ['основной', 'ночь'],
    )
    expect(rows.map((row) => [row.start, row.end])).toEqual([
      [0, 500],
      [500, 1000],
      [1000, 2000],
    ])
    expect(rows[0].conditions['основной']).toEqual({ mode: 'ОА', vLim: 2 })
    expect(rows[0].conditions['ночь']).toEqual({ mode: 'НУ', vLim: 2 })
    expect(rows[1].conditions['основной']?.mode).toBe('ОА')
    expect(rows[1].conditions['ночь']).toEqual({ mode: 'КУ', vLim: null })
    expect(rows[2].conditions['основной']?.mode).toBe('КУ')
  })

  it('переносит фазу, узел и точку запроса в строку', () => {
    const rows = mergeMapRows(
      {
        основной: [
          cell(0, 500, 'ОА', { request_point: 300 }),
          cell(500, 1000, 'КУ', { phase_code: 'Ф-02', node_code: 'УЗ-02' }),
        ],
      },
      ['основной'],
    )
    expect(rows[0].phase).toBe('Ф-01')
    expect(rows[0].requestPoint).toBe(300)
    expect(rows[1].phase).toBe('Ф-02')
    expect(rows[1].node).toBe('УЗ-02')
    expect(rows[1].requestPoint).toBeNull()
  })

  it('оставляет пустое значение для условия без карты и не создаёт строк без ячеек', () => {
    const rows = mergeMapRows({ основной: [cell(0, 500, 'ОА')] }, ['основной', 'ночь'])
    expect(rows).toHaveLength(1)
    expect(rows[0].conditions['ночь']).toBeNull()
    expect(mergeMapRows({}, ['основной'])).toEqual([])
  })
})
