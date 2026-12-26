import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import type { Stage5Pair, Stage8Specification, Stage8Summary } from '@/types'

import { SpecMetaCard } from './SpecMetaCard'
import { StatementsCard } from './StatementsCard'
import { useOntology } from './useOntology'

interface SpecificationTabProps {
  projectId: number
  canEdit: boolean
  canPublish: boolean
  summary: Stage8Summary | undefined
  /** Код утверждения для исправления (переход из отчёта автопроверок). */
  editCode: string | null
  onEditHandled: () => void
}

export function SpecificationTab({
  projectId,
  canEdit,
  canPublish,
  summary,
  editCode,
  onEditHandled,
}: SpecificationTabProps) {
  const [warnings, setWarnings] = useState<string[]>([])
  const ontology = useOntology(projectId)

  const specQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'specification'],
    queryFn: () => api.get<Stage8Specification | null>(`/projects/${projectId}/stage8/specification`),
  })
  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })

  if (specQuery.isLoading) return <Skeleton className="h-72 w-full" />

  const specification = specQuery.data ?? null
  const pairs = pairsQuery.data ?? []

  return (
    <div className="space-y-6">
      <SpecMetaCard
        key={`${specification?.id ?? 'none'}-${specification?.status ?? ''}`}
        projectId={projectId}
        specification={specification}
        summary={summary}
        ontologyVersion={ontology.version}
        canEdit={canEdit}
        canPublish={canPublish}
        onWarnings={setWarnings}
      />

      {warnings.length > 0 ? (
        <Alert>
          <AlertTitle>Замечания при сборке из этапов 5–7</AlertTitle>
          <AlertDescription>
            <ul className="list-inside list-disc space-y-0.5">
              {warnings.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {specification ? (
        <StatementsCard
          projectId={projectId}
          specification={specification}
          pairs={pairs}
          parameters={ontology.parameters}
          canEdit={canEdit}
          editCode={editCode}
          onEditHandled={onEditHandled}
        />
      ) : (
        <Alert>
          <AlertTitle>Спецификация не создана</AlertTitle>
          <AlertDescription>
            Создайте черновик первой версии. Утверждения можно собрать из границ, ООА и СОЭП этапов
            5–7 или ввести вручную.
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
