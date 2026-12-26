import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage6ApproveResult, Stage6Summary } from '@/types'

interface CriteriaTabProps {
  projectId: number
  canApprove: boolean
  summary: Stage6Summary | undefined
  loading: boolean
}

export function CriteriaTab({ projectId, canApprove, summary, loading }: CriteriaTabProps) {
  const queryClient = useQueryClient()
  const [confirmApprove, setConfirmApprove] = useState(false)

  const approveMutation = useMutation({
    mutationFn: () => api.post<Stage6ApproveResult>(`/projects/${projectId}/stage6/approve`),
    onSuccess: (result) => {
      setConfirmApprove(false)
      toast.success(`Этап 6 утверждён в версии ${result.version ?? '1.0.0'}`)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage6'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось утвердить этап 6')
    },
  })

  if (loading || !summary) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  const criteria = summary.criteria ?? []
  const passedCriteria = criteria.filter((item) => item.passed).length
  const approved = Boolean(summary.approved)

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Критерии завершения этапа 6 и утверждение</h2>
        <p className="text-sm text-muted-foreground">
          Этап утверждается в версии 1.0.0 только после выполнения всех критериев К1–К7 и снятия
          всех замечаний экспертов.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Состояние результатов этапа 6</CardTitle>
          <CardDescription>
            Сводные показатели по формам 6.1–6.9: события, СОЭП, восстановление, детекторы,
            показатели и экспертиза.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 text-sm">
          <Badge variant="secondary">Событий: {summary.events_count}</Badge>
          <Badge variant="secondary">СОЭП: {summary.rod_count}</Badge>
          <Badge variant="secondary">Условий восстановления: {summary.recovery_count}</Badge>
          <Badge variant="secondary">
            Детекторов: {summary.detectors_count} (выполнено: {summary.detectors_ok_count})
          </Badge>
          <Badge variant="secondary">Показателей: {summary.indicators_count}</Badge>
          <Badge variant="secondary">
            Замечаний экспертов: {summary.expert_reviews_count}
          </Badge>
          <Badge
            variant={(summary.open_reviews_count ?? 0) > 0 ? 'destructive' : 'default'}
            data-testid="criteria-open-reviews"
          >
            Открытых замечаний: {summary.open_reviews_count}
          </Badge>
          <Badge variant="outline" className="font-mono" data-testid="criteria-version">
            Версия {summary.progress?.version ?? '1.0.0'}
          </Badge>
        </CardContent>
      </Card>

      <CriteriaPanel
        criteria={criteria}
        canApprove={canApprove}
        approved={approved}
        approvedAt={summary.progress?.approved_at ?? null}
        approving={approveMutation.isPending}
        onApprove={() => setConfirmApprove(true)}
        title="Критерии завершения этапа 6"
        description={`Выполнено критериев: ${passedCriteria} из ${criteria.length}. Этап утверждается только после выполнения всех критериев К1–К7.`}
        approveLabel="Утвердить этап 6 (версия 1.0.0)"
        approvedLabel="Этап 6 утверждён"
        pendingNote="Утверждение фиксирует результаты этапа 6 в версии 1.0.0 и открывает переход к этапу 7."
        forbiddenNote="Утверждать этап могут владелец и руководитель проекта."
      />

      <ConfirmDialog
        open={confirmApprove}
        onOpenChange={setConfirmApprove}
        title="Утвердить этап 6?"
        description="Результаты этапа 6 будут зафиксированы в версии 1.0.0. Утверждение откроет переход к этапу 7."
        confirmLabel="Утвердить этап 6 (версия 1.0.0)"
        onConfirm={async () => {
          try {
            await approveMutation.mutateAsync()
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
