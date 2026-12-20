import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { DEFAULT_TERMS } from '@/lib/terms'
import type { ProjectTermsResponse } from '@/types'

export { DEFAULT_TERMS }

export function useProjectTerms(projectId: number): Record<string, string> {
  const query = useQuery({
    queryKey: ['project', projectId, 'terms'],
    queryFn: () => api.get<ProjectTermsResponse>(`/projects/${projectId}/terms`),
    enabled: Number.isFinite(projectId) && projectId > 0,
  })
  return { ...DEFAULT_TERMS, ...(query.data?.terms ?? {}) }
}
