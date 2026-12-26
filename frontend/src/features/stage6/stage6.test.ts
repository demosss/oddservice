import { describe, expect, it } from 'vitest'

import { computeEventPriority } from '@/features/stage6/stage6'

describe('computeEventPriority', () => {
  it('считает RPN как произведение S · O · D', () => {
    expect(computeEventPriority(4, 4, 4)).toEqual({ rpn: 64, priority: 'medium' })
    expect(computeEventPriority(3, 3, 3)).toEqual({ rpn: 27, priority: 'low' })
  })

  it('назначает высокий приоритет при S ≥ 9 или RPN ≥ 120', () => {
    expect(computeEventPriority(9, 1, 1)).toEqual({ rpn: 9, priority: 'high' })
    expect(computeEventPriority(6, 10, 2)).toEqual({ rpn: 120, priority: 'high' })
    expect(computeEventPriority(8, 10, 1)).toEqual({ rpn: 80, priority: 'medium' })
  })

  it('назначает средний приоритет при 60 ≤ RPN < 120', () => {
    expect(computeEventPriority(5, 4, 3)).toEqual({ rpn: 60, priority: 'medium' })
    expect(computeEventPriority(1, 10, 10)).toEqual({ rpn: 100, priority: 'medium' })
  })
})
