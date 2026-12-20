import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { ProjectCard } from '@/features/projects/ProjectCard'
import type { Project } from '@/types'

const project: Project = {
  id: 7,
  name: 'Автономный трамвай',
  description: 'Тестовый проект для проверки карточки',
  transport_profile_id: 5,
  transport_profile_code: 'tram',
  transport_profile_name: 'Трамвай',
  owner_id: 1,
  role: 'analyst',
  status: 'active',
  created_at: '2026-01-01T10:00:00',
  updated_at: '2026-01-02T10:00:00',
}

describe('ProjectCard', () => {
  it('показывает название, описание, вид транспорта и роль', () => {
    render(
      <MemoryRouter>
        <ProjectCard project={project} />
      </MemoryRouter>,
    )
    expect(screen.getByText('Автономный трамвай')).toBeInTheDocument()
    expect(screen.getByText('Тестовый проект для проверки карточки')).toBeInTheDocument()
    expect(screen.getByText('Трамвай')).toBeInTheDocument()
    expect(screen.getByText('Аналитик')).toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/projects/7')
    expect(screen.queryByRole('button', { name: /Удалить проект/ })).not.toBeInTheDocument()
  })

  it('показывает администратору кнопку удаления проекта', async () => {
    const user = userEvent.setup()
    const onDelete = vi.fn()
    render(
      <MemoryRouter>
        <ProjectCard project={project} onDelete={onDelete} />
      </MemoryRouter>,
    )
    const button = screen.getByRole('button', { name: 'Удалить проект Автономный трамвай' })
    await user.click(button)
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('link')).toHaveAttribute('href', '/projects/7')
  })
})
