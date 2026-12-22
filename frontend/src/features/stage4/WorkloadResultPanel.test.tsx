import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { WorkloadResultPanel } from '@/features/stage4/WorkloadResultPanel'
import type { WorkloadSummary } from '@/types'

function makeSummary(overrides: Partial<WorkloadSummary> = {}): WorkloadSummary {
  return {
    phases: [],
    T: 10,
    sum_t_omega: 2.8,
    sum_tau: 0.2,
    discrete_tasks: [0.2],
    W_bar: 0.3,
    N: 2,
    n_w_bar: 0.6,
    N_max: 2,
    P: 0.01,
    p: 0.1,
    p_star: 0.05,
    w_star: 0.7,
    q: 0.25,
    rho: 0.5,
    rho_ok: true,
    n_w_bar_le_w_star: true,
    p_le_p_star: true,
    o8_passed: true,
    dispatch_allowed: false,
    dispatch_schedule: '',
    o8_satisfied: true,
    warnings: [],
    settings: {
      p: 0.1,
      q: 0.25,
      N: 2,
      T: 10,
      w_star: 0.7,
      p_star: 0.05,
      discrete_tasks: [0.2],
      dispatch_schedule: '',
    },
    ...overrides,
  }
}

describe('WorkloadResultPanel', () => {
  it('показывает W̄, N_max, P, ρ и статус О8', () => {
    render(<WorkloadResultPanel summary={makeSummary()} />)
    expect(screen.getByTestId('workload-result-panel')).toBeInTheDocument()
    expect(screen.getByText('W̄, средняя нагрузка')).toBeInTheDocument()
    expect(screen.getByText('0.300')).toBeInTheDocument()
    expect(screen.getByText('0.0100')).toBeInTheDocument()
    expect(screen.getByText('0.500')).toBeInTheDocument()
    expect(screen.getByText('О8 выполнено')).toBeInTheDocument()
    expect(screen.getByText('floor(W* / W̄)')).toBeInTheDocument()
  })

  it('показывает предупреждение о диспетчеризации при превышении P', () => {
    render(
      <WorkloadResultPanel
        summary={makeSummary({
          p_le_p_star: false,
          o8_passed: false,
          o8_satisfied: false,
          dispatch_allowed: true,
          warnings: ['Вероятность не менее двух одновременных запросов P = 0.1 превышает P* = 0.05'],
        })}
      />,
    )
    expect(screen.getByText('О8 не выполнено')).toBeInTheDocument()
    expect(screen.getByText('Допускается ввести диспетчеризацию')).toBeInTheDocument()
    expect(screen.getByText(/Расписание диспетчеризации:/)).toBeInTheDocument()
    expect(screen.getByText(/превышает P\* = 0.05/)).toBeInTheDocument()
  })

  it('показывает статус выполнения О8 с введённой диспетчеризацией', () => {
    render(
      <WorkloadResultPanel
        summary={makeSummary({
          o8_passed: false,
          o8_satisfied: true,
          dispatch_allowed: true,
          dispatch_schedule: 'Очередь входа',
          warnings: ['Допускается ввести диспетчеризацию: укажите расписание диспетчеризации'],
        })}
      />,
    )
    expect(screen.getByText('О8 выполнено с диспетчеризацией')).toBeInTheDocument()
    expect(screen.getByText(/Очередь входа/)).toBeInTheDocument()
  })
})
