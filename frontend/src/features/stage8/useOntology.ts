import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { ConditionParameter } from '@/lib/conditions'
import type { Classification, ClassificationDetail } from '@/types'

export interface OntologyInfo {
  version: string | null
  parameters: ConditionParameter[]
  loading: boolean
}

/** Параметры активной классификации проекта (онтологии) для конструктора условий. */
export function useOntology(projectId: number): OntologyInfo {
  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })
  const active = useMemo(() => {
    const items = [...(classificationsQuery.data ?? [])].sort(
      (first, second) =>
        second.updated_at.localeCompare(first.updated_at) || second.id - first.id,
    )
    return items[0] ?? null
  }, [classificationsQuery.data])
  const detailQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'classification', active?.id],
    queryFn: () => api.get<ClassificationDetail>(`/classifications/${active?.id}`),
    enabled: Boolean(active),
  })
  const parameters = useMemo<ConditionParameter[]>(
    () => (detailQuery.data?.parameters ?? []).filter((item) => item.data_type !== 'layer'),
    [detailQuery.data],
  )
  return {
    version: active?.version ?? null,
    parameters,
    loading: classificationsQuery.isLoading || detailQuery.isLoading,
  }
}
