import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MarkovResultPanel } from '@/features/stage6/MarkovResultPanel'
import type { Stage6MarkovResult } from '@/types'

function makeResult(overrides: Partial<Stage6MarkovResult> = {}): Stage6MarkovResult {
  return {
    t_end: 10,
    lambda: 0.01,
    mu: 0.1,
    nu: 0.05,
    xi: 0.02,
    probabilities: { p0: 0.8, p1: 0.1, p2: 0.06, p3: 0.04 },
    p0: 0.8,
    p1: 0.1,
    p2: 0.06,
    p3: 0.04,
    p_fallback: 0.1,
    expected_transitions: 0.1,
    probability_sum: 1,
    formula: 'dp/dt = Q·p',
    ...overrides,
  }
}

describe('MarkovResultPanel', () => {
  it('показывает вероятности состояний, P2 + P3 и E[N]', () => {
    render(<MarkovResultPanel result={makeResult()} />)

    expect(screen.getByTestId('markov-p0')).toHaveTextContent('0.800000')
    expect(screen.getByTestId('markov-p1')).toHaveTextContent('0.100000')
    expect(screen.getByTestId('markov-p2')).toHaveTextContent('0.060000')
    expect(screen.getByTestId('markov-p3')).toHaveTextContent('0.040000')
    expect(screen.getByTestId('markov-fallback')).toHaveTextContent('0.100000')
    expect(screen.getByTestId('markov-transitions')).toHaveTextContent('0.100000')
    expect(screen.getByTestId('markov-sum')).toHaveTextContent('1.000000')
  })

  it('показывает перечень отсутствующих переходов', () => {
    render(<MarkovResultPanel result={null} missing={['0->1', '2->3']} />)

    expect(screen.getByTestId('markov-missing')).toHaveTextContent('0->1, 2->3')
  })
})
