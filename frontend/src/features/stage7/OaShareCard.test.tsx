import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Stage7OaShare } from '@/types'

import { OaShareCard } from './OaShareCard'

function share(overrides: Partial<Stage7OaShare> = {}): Stage7OaShare {
  return {
    id: 1,
    project_id: 1,
    condition_key: 'основной',
    has_map: true,
    rho_time: 0.4,
    rho_length: 0.5,
    target_rho: 0.3,
    target_defined: true,
    n_ho: 2,
    n_transitions: 3,
    meets_target: true,
    total_length: 4000,
    total_time_sec: 1500,
    cells_count: 8,
    notes: '',
    updated_at: null,
    ...overrides,
  }
}

describe('OaShareCard', () => {
  it('показывает доли, цель и число передач при достигнутой цели', () => {
    render(<OaShareCard share={share()} />)
    expect(screen.getByTestId('oa-share-status')).toHaveTextContent('Цель достигнута')
    expect(screen.getByTestId('oa-share-time')).toHaveTextContent('40,0 %')
    expect(screen.getByTestId('oa-share-length')).toHaveTextContent('50,0 %')
    expect(screen.getByTestId('oa-share-target')).toHaveTextContent('30,0 %')
    expect(screen.getByTestId('oa-share-handovers')).toHaveTextContent('2')
    expect(screen.queryByTestId('oa-share-warning')).not.toBeInTheDocument()
  })

  it('предупреждает о недостижении цели', () => {
    render(<OaShareCard share={share({ rho_time: 0.2, target_rho: 0.5, meets_target: false })} />)
    expect(screen.getByTestId('oa-share-status')).toHaveTextContent('Цель не достигнута')
    expect(screen.getByTestId('oa-share-warning')).toHaveTextContent('меры расширения ОЭП')
    expect(screen.getByTestId('oa-share-time')).toHaveTextContent('20,0 %')
  })

  it('сообщает, что цель не задана', () => {
    render(<OaShareCard share={share({ target_rho: null, target_defined: false, meets_target: false })} />)
    expect(screen.getByTestId('oa-share-status')).toHaveTextContent('Цель ρ* не задана')
    expect(screen.getByTestId('oa-share-target')).toHaveTextContent('–')
    expect(screen.queryByTestId('oa-share-warning')).not.toBeInTheDocument()
  })

  it('просит построить карту, если её нет', () => {
    render(<OaShareCard share={share({ has_map: false, rho_time: 0, rho_length: 0 })} />)
    expect(screen.getByTestId('oa-share-status')).toHaveTextContent('Карта не построена')
    expect(screen.getByText(/Постройте карту ОЭП/)).toBeInTheDocument()
    expect(screen.queryByTestId('oa-share-time')).not.toBeInTheDocument()
  })
})
