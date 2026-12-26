import { useMemo } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage8ApproveResult, Stage8Summary } from '@/types'

import { useState } from 'react'

interface CriteriaTabProps {
  projectId: number
  canApprove: boolean
  summary: Stage8Summary | undefined
}

export function CriteriaTab({ projectId, canApprove, summary }: CriteriaTabProps) {
  const queryClient = useQueryClient()
  const [confirmOpen, setConfirmOpen] = useState(false)

  const criteria = useMemo(() => summary?.criteria ?? [], [summary?.criteria])
  const approved = Boolean(summary?.approved)

  const approveMutation = useMutation({
    mutationFn: () => api.post<Stage8ApproveResult>(`/projects/${projectId}/stage8/approve`),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
      setConfirmOpen(false)
      toast.success(`Этап 8 утверждён версией ${result.version}`)
    },
    onError: (error) => {
      setConfirmOpen(false)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось утвердить этап 8')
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
        title="Критерии завершения этапа 8 (К1–К7)"
        description={`Выполнено критериев: ${criteria.filter((item) => item.passed).length} из ${criteria.length}. Этап утверждается версией 1.0.0 после выполнения К1–К7 и снятия замечаний согласования.`}
        approveLabel="Утвердить этап 8"
        approvedLabel="Этап 8 утверждён"
        pendingNote="Утверждение фиксирует результаты Р8.1–Р8.5 версией 1.0.0 и открывает переход к этапу 9."
        forbiddenNote="Утверждать этап 8 могут владелец и руководитель проекта."
      />

      {approved && summary.version ? (
        <Alert>
          <AlertTitle>Версия этапа: {summary.version}</AlertTitle>
          <AlertDescription>
            Записей монитора: {summary.monitor_count}. Групп регистрации: {summary.recorded_data_count}.
            Представлений: {summary.views_count}. Метрик: {summary.metrics_count}. Мер: {summary.measure_effects_count}{' '}
            (окупается: {summary.measure_effects_paid_back}).
          </AlertDescription>
        </Alert>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Утвердить этап 8?"
        description="Результаты этапа 8 будут зафиксированы версией 1.0.0. Утверждение доступно при выполнении К1–К7."
        confirmLabel="Утвердить этап 8"
        onConfirm={async () => {
          await approveMutation.mutateAsync()
        }}
      />
    </div>
  )
}
