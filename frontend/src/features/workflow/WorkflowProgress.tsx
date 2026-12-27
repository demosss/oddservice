import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import { Link } from 'react-router-dom'

import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

import type { WorkflowSummary } from './types'

export function WorkflowProgress({ projectId, compact = false }: { projectId: number; compact?: boolean }) {
  const query = useQuery({
    queryKey: ['project', projectId, 'workflow'],
    queryFn: () => api.get<WorkflowSummary>(`/projects/${projectId}/workflow`),
  })
  const steps = query.data?.steps ?? []

  return (
    <ol className={cn('grid gap-2', compact ? 'sm:grid-cols-4' : 'md:grid-cols-2 xl:grid-cols-4')}>
      {steps.map((step) => (
        <li key={step.key}>
          <Link
            to={step.route}
            className={cn(
              'flex h-full items-start gap-3 rounded-lg border p-4 transition-colors hover:border-primary/40 hover:bg-accent/40',
              step.status === 'complete' && 'border-emerald-200 bg-emerald-50/50',
            )}
          >
            {step.status === 'complete' ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            ) : (
              <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">Шаг {step.number}</span>
              <span className="block font-medium">{step.title}</span>
              {!compact ? (
                <span className="mt-1 block text-xs text-muted-foreground">
                  {step.status === 'complete'
                    ? 'Завершено'
                    : step.status === 'in_progress'
                      ? 'В работе'
                      : 'Не начато'}
                </span>
              ) : null}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  )
}
