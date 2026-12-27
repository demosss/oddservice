import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage4ApproveResult, Stage4Summary } from '@/types'

interface CriteriaTabProps {
  projectId: number
  canApprove: boolean
  summary: Stage4Summary | undefined
  loading: boolean
}

export function CriteriaTab({ projectId, canApprove, summary, loading }: CriteriaTabProps) {
  const queryClient = useQueryClient()
  const [confirmApprove, setConfirmApprove] = useState(false)

  const approveMutation = useMutation({
    mutationFn: () => api.post<Stage4ApproveResult>(`/projects/${projectId}/stage4/approve`),
    onSuccess: (result) => {
      setConfirmApprove(false)
      toast.success(`Этап 4 утверждён в версии ${result.version ?? '1.0.0'}`)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось утвердить этап 4')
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

  const passedCriteria = summary.criteria.filter((item) => item.passed).length

  const metrics = summary.metrics
  const workload = summary.workload

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Критерии завершения этапа 4 и утверждение</h2>
        <p className="text-sm text-muted-foreground">
          Этап утверждается в версии 1.0.0 только после выполнения всех критериев К1–К10.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Состояние результатов этапа 4</CardTitle>
          <CardDescription>
            Сводные показатели по функциям, архитектуре, матрице ФО₀, нагрузке и внешним
            системам.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 text-sm">
          <Badge variant="secondary">Клеток ФО₀: {metrics.fo_cells_count ?? 0}</Badge>
          <Badge
            variant={(metrics.fo_violations_count ?? 0) > 0 ? 'destructive' : 'default'}
          >
            Нарушений О1–О7: {metrics.fo_violations_count ?? 0}
          </Badge>
          <Badge variant="secondary">Фаз нагрузки: {metrics.workload_phases_count ?? 0}</Badge>
          <Badge variant={workload?.o8_satisfied ? 'default' : 'destructive'}>
            О8: {workload?.o8_satisfied ? 'выполнено' : 'не выполнено'}
          </Badge>
          <Badge variant="secondary">
            Внешних систем: {metrics.external_systems_count ?? 0}
          </Badge>
          <Badge variant="secondary">
            Режимов эксплуатации: {metrics.operation_modes_count ?? 0}
          </Badge>
          <Badge
            variant={(metrics.open_reviews_count ?? 0) > 0 ? 'destructive' : 'default'}
          >
            Открытых замечаний: {metrics.open_reviews_count ?? 0}
          </Badge>
        </CardContent>
      </Card>

      <CriteriaPanel
        criteria={summary.criteria}
        canApprove={canApprove}
        approved={summary.approved}
        approvedAt={summary.progress.approved_at}
        approving={approveMutation.isPending}
        onApprove={() => setConfirmApprove(true)}
        title="Критерии завершения этапа 4"
        description={`Выполнено критериев: ${passedCriteria} из ${summary.criteria.length}. Этап утверждается только после выполнения всех критериев К1–К10.`}
        approveLabel="Утвердить этап 4 (версия 1.0.0)"
        approvedLabel="Этап 4 утверждён"
        pendingNote="Утверждение фиксирует результаты этапа 4 в версии 1.0.0 и открывает переход к этапу 5."
        forbiddenNote="Утверждать этап могут владелец и руководитель проекта."
      />

      <ConfirmDialog
        open={confirmApprove}
        onOpenChange={setConfirmApprove}
        title="Утвердить этап 4?"
        description="Результаты этапа 4 будут зафиксированы в версии 1.0.0. Утверждение откроет переход к этапу 5."
        confirmLabel="Утвердить этап 4 (версия 1.0.0)"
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
