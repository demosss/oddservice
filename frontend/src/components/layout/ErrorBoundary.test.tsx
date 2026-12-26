import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ErrorBoundary } from '@/components/layout/ErrorBoundary'

function Broken(): JSX.Element {
  throw new Error('Ошибка рендера')
}

describe('ErrorBoundary', () => {
  it('показывает карточку ошибки с кнопкой обновления', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )
    expect(screen.getByText('Произошла ошибка')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Обновить страницу' })).toBeInTheDocument()
    consoleSpy.mockRestore()
  })

  it('отображает дочерние элементы без ошибки', () => {
    render(
      <ErrorBoundary>
        <p>Содержимое страницы</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('Содержимое страницы')).toBeInTheDocument()
  })
})
