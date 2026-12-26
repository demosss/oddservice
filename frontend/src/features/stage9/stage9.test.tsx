import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api')
  return {
    ...actual,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
    },
  }
})

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

import { BoundaryGenerateDialog } from '@/features/stage9/BoundaryPointsTab'
import { ConvergencePanel } from '@/features/stage9/ChangesConvergenceTab'
import {
  computeConvergenceLocal,
  generateBoundaryPoints,
  parseModifiersText,
} from '@/features/stage9/stage9'

function renderWithClient(element: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>)
}

describe('stage9 helpers', () => {
  it('генерирует шесть точек для A ≥ θ и A ≤ θ', () => {
    const ge = generateBoundaryPoints(500, 40, 10, '>=')
    expect(ge.map((item) => item.value)).toEqual([550, 560, 520, 530, 490, 480])
    expect(ge.map((item) => item.group)).toEqual([
      'inside',
      'inside',
      'buffer',
      'buffer',
      'outside',
      'outside',
    ])
    const le = generateBoundaryPoints(500, 40, 10, '<=')
    expect(le.map((item) => item.value)).toEqual([450, 440, 480, 470, 510, 520])
  })

  it('разбирает модификаторы с диапазонами', () => {
    expect(parseModifiersText('Скорость | 0 | 10\nВидимость')).toEqual([
      { name: 'Скорость', min: 0, max: 10 },
      'Видимость',
    ])
  })

  it('рассчитывает сходимость', () => {
    const ok = computeConvergenceLocal({ delta_k: 0, f1: 1, N: 1613, p_unseen_max: 0.001 })
    expect(ok.p_unseen).toBe(0.00062)
    expect(ok.converged).toBe(true)
    const fail = computeConvergenceLocal({ delta_k: 1, f1: 1, N: 1613, p_unseen_max: 0.001 })
    expect(fail.converged).toBe(false)
  })
})

describe('BoundaryGenerateDialog', () => {
  it('показывает таблицу из шести строк предварительного расчёта', async () => {
    renderWithClient(
      <BoundaryGenerateDialog
        open
        onOpenChange={vi.fn()}
        projectId={10}
        families={[]}
        onGenerated={vi.fn()}
      />,
    )
    const user = userEvent.setup()
    const theta = screen.getByLabelText(/^θ/)
    await user.clear(theta)
    await user.type(theta, '500')
    const beta = screen.getByLabelText(/^β/)
    await user.clear(beta)
    await user.type(beta, '40')
    const sigma = screen.getByLabelText(/^σ/)
    await user.clear(sigma)
    await user.type(sigma, '10')

    await waitFor(() => {
      expect(screen.getAllByTestId('boundary-point-row')).toHaveLength(6)
    })
    const table = screen.getByTestId('boundary-points-preview')
    expect(table).toHaveTextContent('550')
    expect(table).toHaveTextContent('560')
    expect(table).toHaveTextContent('490')
    expect(table).toHaveTextContent('480')
  })
})

describe('ConvergencePanel', () => {
  it('показывает статус и расчёт Punseen', async () => {
    renderWithClient(
      <ConvergencePanel
        initial={{ N: 1613, delta_k: 0, f1: 1, p_unseen_max: 0.001, unseen_situations: 0 }}
      />,
    )
    expect(screen.getByTestId('convergence-status')).toHaveTextContent('Сходимость достигнута')
    expect(screen.getByTestId('convergence-p-unseen')).toHaveTextContent('0,00062')

    const user = userEvent.setup()
    const delta = screen.getByLabelText('Δk – изменения ОЭП')
    await user.clear(delta)
    await user.type(delta, '1')
    await waitFor(() => {
      expect(screen.getByTestId('convergence-status')).toHaveTextContent('Сходимость не достигнута')
    })
  })
})
