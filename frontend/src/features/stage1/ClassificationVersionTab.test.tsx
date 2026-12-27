import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ClassificationVersionTab } from '@/features/stage1/ClassificationVersionTab'
import type { Stage1Overview } from '@/types'

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: { post: vi.fn() } }
})

const overview: Stage1Overview = {
  classification_missing: false,
  classification_id: 10,
  classification_version: null,
  classification_status: 'draft',
  extension_rule: 'Сохранённое правило',
  progress: {
    stage: '1',
    status: 'in_progress',
    approved_by_id: null,
    approved_at: null,
    updated_at: null,
  },
  criteria: [],
  kappa: {
    checklists: 1,
    checklists_min: 1,
    items: 1,
    total: 1,
    accepted: 1,
    kappa: 1,
    complete: true,
  },
  checklists_count: 1,
  hazardous_count: 0,
  rounds: [],
}

describe('ClassificationVersionTab', () => {
  it('отображает только публикацию версии без дополнительных блоков', () => {
    const queryClient = new QueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <ClassificationVersionTab
          projectId={1}
          classificationId={10}
          overview={overview}
          canEdit
          onChanged={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(screen.getByText('Версия классификации')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Опубликовать версию' })).toBeInTheDocument()
    expect(screen.queryByText('Значимость определяется на этапе 4')).not.toBeInTheDocument()
    expect(screen.queryByText('Правило расширения классификации')).not.toBeInTheDocument()
  })
})
