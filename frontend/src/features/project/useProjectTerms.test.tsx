import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useProjectTerms } from '@/features/project/useProjectTerms'

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: apiMocks }
})

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

describe('useProjectTerms', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
  })

  it('объединяет значения по умолчанию с терминами проекта', async () => {
    apiMocks.get.mockImplementation(async () => ({
      terms: { trip: 'переход', vehicle: 'судно' },
    }))

    const { result } = renderHook(() => useProjectTerms(1), { wrapper })

    await waitFor(() => expect(result.current.trip).toBe('переход'))
    expect(apiMocks.get).toHaveBeenCalledWith('/projects/1/terms')
    expect(result.current.vehicle).toBe('судно')
    expect(result.current.operator).toBe('оператор')
    expect(result.current.emergency_state).toBe('аварийное состояние')
  })
})
