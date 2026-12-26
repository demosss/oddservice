import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { OddMapStrip } from './OddMapStrip'
import { MAP_MODE_COLORS } from './stage7'

function toRgb(hex: string): string {
  const value = hex.replace('#', '')
  const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16))
  return `rgb(${channels.join(', ')})`
}

const CELLS = [
  { id: 1, start_pos: 0, end_pos: 1000, mode: 'ОА', phase_code: 'Ф-01' },
  { id: 2, start_pos: 1000, end_pos: 1500, mode: 'КУ', phase_code: 'Ф-02', request_point: 1200 },
  { id: 3, start_pos: 1500, end_pos: 2000, mode: 'НУ', phase_code: 'Ф-02' },
  { id: 4, start_pos: 2000, end_pos: 3000, mode: 'РС', phase_code: 'Ф-03' },
  { id: 5, start_pos: 3000, end_pos: 4000, mode: '×', phase_code: 'Ф-04' },
]

describe('OddMapStrip', () => {
  it('красит сегменты по режимам и задаёт ширину по длине ячейки', () => {
    render(<OddMapStrip cells={CELLS} title="Карта условия" />)
    const segments = screen.getAllByTestId('odd-map-segment')
    expect(segments).toHaveLength(5)
    expect(segments.map((item) => item.getAttribute('data-mode'))).toEqual(['ОА', 'КУ', 'НУ', 'РС', '×'])
    expect(segments[0]).toHaveStyle({ backgroundColor: toRgb(MAP_MODE_COLORS['ОА']) })
    expect(segments[1]).toHaveStyle({ backgroundColor: toRgb(MAP_MODE_COLORS['КУ']) })
    expect(segments[2]).toHaveStyle({ backgroundColor: toRgb(MAP_MODE_COLORS['НУ']) })
    expect(segments[3]).toHaveStyle({ backgroundColor: toRgb(MAP_MODE_COLORS['РС']) })
    expect(segments[4]).toHaveStyle({ backgroundColor: toRgb(MAP_MODE_COLORS['×']) })
    expect(segments[0].style.width).toBe('25%')
    expect(segments[1].style.width).toBe('12.5%')
  })

  it('использует цвета из задания: ОА зелёный, КУ синий, НУ серый, РС красный, × тёмно-серый', () => {
    expect(MAP_MODE_COLORS['ОА']).toBe('#16a34a')
    expect(MAP_MODE_COLORS['КУ']).toBe('#2563eb')
    expect(MAP_MODE_COLORS['РС']).toBe('#dc2626')
    expect(MAP_MODE_COLORS['НУ']).not.toBe(MAP_MODE_COLORS['×'])
  })

  it('показывает легенду всех режимов и точку запроса', () => {
    render(<OddMapStrip cells={CELLS} />)
    const legend = screen.getByRole('list', { name: 'Легенда режимов карты' })
    const items = within(legend).getAllByTestId('odd-map-legend-item')
    expect(items).toHaveLength(5)
    expect(within(legend).getByText(/ОА – ограниченная автономность/)).toBeInTheDocument()
    expect(within(legend).getByText(/РС – резервное состояние/)).toBeInTheDocument()
    expect(within(legend).getByText(/× – вне ОЭП/)).toBeInTheDocument()
    const point = screen.getByTestId('odd-map-request-point')
    expect(point.style.left).toBe('30%')
  })

  it('не падает на пустой карте', () => {
    render(<OddMapStrip cells={[]} />)
    expect(screen.queryAllByTestId('odd-map-segment')).toHaveLength(0)
    expect(screen.getAllByTestId('odd-map-legend-item')).toHaveLength(5)
  })
})
