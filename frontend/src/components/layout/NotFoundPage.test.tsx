import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { NotFoundPage } from '@/components/layout/NotFoundPage'

describe('NotFoundPage', () => {
  it('показывает сообщение и ссылку на проекты', () => {
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Страница не найдена' })).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'К списку проектов' })
    expect(link).toHaveAttribute('href', '/projects')
  })
})
