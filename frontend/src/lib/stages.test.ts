import { describe, expect, it } from 'vitest'

import { findStage, STAGES } from '@/lib/stages'

describe('этапы методики', () => {
  it('содержит ровно 10 этапов с номерами от 1 до 10', () => {
    expect(STAGES).toHaveLength(10)
    expect(STAGES.map((stage) => stage.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })

  it('у каждого этапа заполнены название, описание и файл шага', () => {
    for (const stage of STAGES) {
      expect(stage.title.length).toBeGreaterThan(5)
      expect(stage.description.length).toBeGreaterThan(10)
      expect(stage.stepFile).toMatch(/^step-\d{2}-.+\.md$/)
    }
  })

  it('находит этап по номеру', () => {
    expect(findStage(5)?.slug).toBe('boundaries')
    expect(findStage(99)).toBeUndefined()
  })
})
