import { useQuery } from '@tanstack/react-query'
import { Check, Circle, Loader2 } from 'lucide-react'

import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { DocumentAnalysisRun } from '@/types'

const STEP_LABELS: Record<string, string> = {
  metadata: 'Реквизиты документа',
  requirements: 'Извлечение требований',
  double_coding: 'Двойное кодирование',
  statements: 'Утверждения ОЭП',
  gaps: 'Пробелы и допущения',
}

const STEP_ORDER = Object.keys(STEP_LABELS)

export function AnalysisProgressPanel({ run }: { run: DocumentAnalysisRun }) {
  const progress = run.result.progress
  const enabledSteps = progress?.enabled_steps?.length
    ? progress.enabled_steps
    : STEP_ORDER.filter((step) => run.options[step as keyof typeof run.options])
  const completedSteps = new Set(progress?.completed_steps ?? [])
  const percent = Math.max(0, Math.min(100, progress?.percent ?? 0))
  const currentItem = progress?.current_item ?? 0
  const totalItems = progress?.total_items ?? 0
  const preparing = run.current_step === 'pending' || run.current_step === 'processing'

  return (
    <div className="min-w-72 space-y-2 rounded-md border bg-background p-3" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">Автоматический анализ</span>
        <span className="font-mono text-xs text-muted-foreground">{percent}%</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Общий прогресс анализа"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {run.progress_message || 'Ожидание запуска анализа...'}
      </p>
      {totalItems > 0 ? (
        <p className="text-xs">Обработано на текущем этапе: {currentItem} из {totalItems}</p>
      ) : null}
      <div className="space-y-1 border-t pt-2 text-xs">
        {preparing ? (
          <div className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            <span>Подготовка документа</span>
          </div>
        ) : null}
        {enabledSteps.map((step) => {
          const completed = completedSteps.has(step)
          const current = run.current_step === step && !completed
          return (
            <div
              key={step}
              className={cn(
                'flex items-center gap-2',
                !completed && !current && 'text-muted-foreground',
              )}
            >
              {completed ? (
                <Check className="h-3.5 w-3.5 text-primary" />
              ) : current ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              ) : (
                <Circle className="h-3.5 w-3.5" />
              )}
              <span>{STEP_LABELS[step] ?? step}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface DocumentAnalysisProgressProps {
  projectId: number
  documentId: number
  enabled: boolean
}

export function DocumentAnalysisProgress({
  projectId,
  documentId,
  enabled,
}: DocumentAnalysisProgressProps) {
  const runsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'documents', documentId, 'analysis-runs'],
    queryFn: () =>
      api.get<DocumentAnalysisRun[]>(
        `/projects/${projectId}/stage2/documents/${documentId}/analysis-runs`,
      ),
    enabled,
    refetchInterval: (query) => {
      const status = query.state.data?.[0]?.status
      return status === 'pending' || status === 'running' ? 2000 : false
    },
  })
  const run = runsQuery.data?.[0]

  if (!run || (run.status !== 'pending' && run.status !== 'running')) return null
  return <AnalysisProgressPanel run={run} />
}
