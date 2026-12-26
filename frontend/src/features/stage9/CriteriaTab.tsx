import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage9ApproveResult, Stage9Summary } from '@/types'

interface CriteriaTabProps {
  projectId: number
  canApprove: boolean
  summary: Stage9Summary | undefined
}

export function CriteriaTab({ projectId, canApprove, summary }: CriteriaTabProps) {
  const queryClient = useQueryClient()
  const [confirmOpen, setConfirmOpen] = useState(false)

  const criteria = useMemo(() => summary?.criteria ?? [], [summary?.criteria])
  const approved = Boolean(summary?.approved)

  const approveMutation = useMutation({
    mutationFn: () => api.post<Stage9ApproveResult>(`/projects/${projectId}/stage9/approve`),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage9'] })
      setConfirmOpen(false)
      toast.success(`Этап 9 утверждён версией ${result.version}`)
    },
    onError: (error) => {
      setConfirmOpen(false)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось утвердить этап 9')
    },
  })

  if (!summary) return <Skeleton className="h-64 w-full" />

  return (
    <div className="space-y-6">
      <CriteriaPanel
        criteria={criteria}
        canApprove={canApprove}
        approved={approved}
        approvedAt={summary.approved_at}
        approving={approveMutation.isPending}
        onApprove={() => setConfirmOpen(true)}
        title="Критерии завершения этапа 9 (К1–К7)"
        description={`Выполнено критериев: ${criteria.filter((item) => item.passed).length} из ${criteria.length}. Этап утверждается версией 1.0.0 после выполнения К1–К7.`}
        approveLabel="Утвердить этап 9"
        approvedLabel="Этап 9 утверждён"
        pendingNote="Утверждение фиксирует результаты этапа 9 версией 1.0.0 и открывает переход к этапу 10."
        forbiddenNote="Утверждать этап 9 могут владелец и руководитель проекта."
      />

      {approved && summary.version ? (
        <Alert>
          <AlertTitle>Версия этапа: {summary.version}</AlertTitle>
          <AlertDescription>
            Семейств сценариев: {summary.families_count}. Точек границ: {summary.check_points_count}.
            Пунктов плана: {summary.plan_items_count}. Протоколов: {summary.protocols_count} (пройдено:{' '}
            {summary.protocols_passed}, частично: {summary.protocols_partial}, не пройдено:{' '}
            {summary.protocols_failed}). Записей журнала: {summary.change_log_count}. Ячеек эксплуатации:{' '}
            {summary.operational_checks_count} (пробелов: {summary.gaps_count}).
          </AlertDescription>
        </Alert>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Утвердить этап 9?"
        description="Результаты этапа 9 будут зафиксированы версией 1.0.0. Утверждение доступно при выполнении К1–К7."
        confirmLabel="Утвердить этап 9"
        onConfirm={async () => {
          await approveMutation.mutateAsync()
        }}
      />
    </div>
  )
}
