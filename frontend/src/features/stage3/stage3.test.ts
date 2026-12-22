import { describe, expect, it } from 'vitest'

import {
  buildExposureRow,
  calculateExposure,
  parseCellValue,
  parseNumberList,
  stageRequiresPue,
  sumExposureShares,
} from '@/features/stage3/stage3'

describe('расчёт строки экспозиции', () => {
  it('умножает долю времени фазы на повторяемость сочетания', () => {
    expect(calculateExposure(0.12, 0.03)).toBeCloseTo(0.0036, 6)
    expect(calculateExposure(0, 0.5)).toBe(0)
    expect(calculateExposure(Number.NaN, 0.5)).toBe(0)
  })

  it('рассчитывает экспозицию, если она не задана, и сохраняет заданную', () => {
    const computed = buildExposureRow({
      path_share: 0.5,
      time_share: 0.12,
      repeatability: 0.03,
      exposure: null,
    })
    expect(computed.exposure).toBeCloseTo(0.0036, 6)
    expect(computed.exposurePercent).toBeCloseTo(0.36, 4)
    expect(computed.pathSharePercent).toBeCloseTo(50, 6)
    expect(computed.timeSharePercent).toBeCloseTo(12, 6)

    const explicit = buildExposureRow({
      path_share: 0.5,
      time_share: 0.5,
      repeatability: 0.2,
      exposure: 0.15,
    })
    expect(explicit.exposure).toBe(0.15)
  })

  it('сумма долей 1 проходит, а 0,8 даёт предупреждение', () => {
    const ok = sumExposureShares([
      { path_share: 0.5, time_share: 0.5 },
      { path_share: 0.5, time_share: 0.5 },
    ])
    expect(ok.pathOk).toBe(true)
    expect(ok.timeOk).toBe(true)
    expect(ok.warnings).toEqual([])
    expect(ok.pathShareSum).toBe(1)
    expect(ok.timeShareSum).toBe(1)

    const bad = sumExposureShares([{ path_share: 0.8, time_share: 0.8 }])
    expect(bad.pathOk).toBe(false)
    expect(bad.timeOk).toBe(false)
    expect(bad.pathShareSum).toBe(0.8)
    expect(bad.warnings.some((warning) => warning.includes('0.800'))).toBe(true)

    const empty = sumExposureShares([])
    expect(empty.warnings[0]).toContain('отсутствуют')
  })
})

describe('вспомогательные функции этапа 3', () => {
  it('определяет необходимость ПУЭ по автоматической функции', () => {
    expect(
      stageRequiresPue({
        functions: [
          { function: 'наблюдение', agent: 'человек', oe_required: false, feature: '' },
        ],
      }),
    ).toBe(false)
    expect(
      stageRequiresPue({
        functions: [
          { function: 'удержание', agent: 'автоматика', oe_required: false, feature: '' },
        ],
      }),
    ).toBe(true)
    expect(
      stageRequiresPue({
        functions: [
          { function: 'охрана', agent: 'человек', oe_required: true, feature: '' },
        ],
      }),
    ).toBe(true)
  })

  it('разбирает значения ячейки и список весов', () => {
    expect(parseCellValue('12,5')).toBe(12.5)
    expect(parseCellValue('фарватер')).toBe('фарватер')
    expect(parseNumberList('0.5, 0.25')).toEqual([0.5, 0.25])
    expect(parseNumberList('0,5; 0,25')).toEqual([0.5, 0.25])
  })
})
