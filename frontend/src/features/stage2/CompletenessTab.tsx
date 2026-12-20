import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage2ApproveResult, Stage2Summary } from '@/types'

import { formatScore, formatShare, REQUIREMENT_TYPE_LABELS } from './stage2'

interface CompletenessTabProps {
  projectId: number
  canApprove: boolean
  summary: Stage2Summary | undefined
  loading: boolean
  onEditRequirement: (requirementId: number) => void
}

export function CompletenessTab({
  projectId,
  canApprove,
  summary,
  loading,
  onEditRequirement,
}: CompletenessTabProps) {
  const queryClient = useQueryClient()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const approveMutation = useMutation({
    mutationFn: () =>
      api.post<Stage2ApproveResult>(`/projects/${projectId}/stage2/approve`),
    onSuccess: () => {
      toast.success('Реестры этапа 2 утверждены в версии 1.0.0')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage2'] })
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось утвердить реестры этапа 2',
      )
    },
  })

  const downloadExport = async () => {
    setExporting(true)
    try {
      const payload = await api.get<Record<string, unknown>>(
        `/projects/${projectId}/stage2/export`,
      )
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `stage2-registries-${projectId}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      toast.success('Экспорт реестров этапа 2 сформирован')
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось выгрузить реестры этапа 2',
      )
    } finally {
      setExporting(false)
    }
  }

  if (loading || !summary) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  const { metrics, coding, criteria } = summary
  const passedCriteria = criteria.filter((item) => item.passed).length

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Проверка полноты и утверждение (проверка 2.9а)</h2>
        <p className="text-sm text-muted-foreground">
          Покрытие документов и полнота перевода должны быть равны 1, коэффициент согласия
          кодирования κ – не ниже порога. Утверждение фиксирует реестры этапа 2 в версии
          1.0.0.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Покрытие документов</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="text-2xl font-semibold">{formatShare(metrics.document_coverage)}</p>
            <p className="text-muted-foreground">
              Покрыто документов: {metrics.documents_covered} из {metrics.documents_total}.
            </p>
            {metrics.documents_uncovered.length > 0 ? (
              <p className="text-xs text-destructive">
                Не покрыты: {metrics.documents_uncovered.map((item) => `№ ${item.number}`).join(', ')}.
              </p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Полнота перевода</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="text-2xl font-semibold">
              {formatShare(metrics.translation_completeness)}
            </p>
            <p className="text-muted-foreground">
              Переведено требований-условий: {metrics.conditions_translated} из{' '}
              {metrics.conditions_total}.
            </p>
            <p className="text-muted-foreground">
              Цель: {formatShare(metrics.completeness_target, 0)}.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Двойное кодирование</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="text-2xl font-semibold">κ = {formatScore(coding.kappa, 3)}</p>
            <p className="text-muted-foreground">
              Порог: {formatScore(coding.cohen_kappa_min, 2)}. Выборка: {coding.sample_size} из{' '}
              {coding.sample_required}.
            </p>
            <Badge variant={coding.meets_kappa ? 'default' : 'destructive'}>
              {coding.meets_kappa ? 'Порог достигнут' : 'Порог не достигнут'}
            </Badge>
          </CardContent>
        </Card>
      </div>

      <CriteriaPanel
        criteria={criteria}
        canApprove={canApprove}
        approved={summary.approved}
        approvedAt={summary.progress.approved_at}
        approving={approveMutation.isPending}
        onApprove={() => setConfirmOpen(true)}
        title="Критерии завершения этапа 2"
        description={`Выполнено критериев: ${passedCriteria} из ${criteria.length}. Этап утверждается только после выполнения всех критериев К1–К8.`}
        approveLabel="Утвердить реестры (версия 1.0.0)"
        approvedLabel="Реестры утверждены"
        pendingNote="Утверждение фиксирует реестры этапа 2 в версии 1.0.0 и открывает переход к этапу 3."
        forbiddenNote="Утверждать реестры могут владелец и руководитель проекта."
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Требования без результата обработки</CardTitle>
          <CardDescription>
            Требования, у которых не указан результат обработки и не зафиксирован пробел.
            Перейдите к редактированию, чтобы перевести требование или обосновать отсутствие
            ограничений.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {summary.requirements_unprocessed.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Все требования обработаны.
            </p>
          ) : (
            <ul className="space-y-2">
              {summary.requirements_unprocessed.map((requirement) => (
                <li
                  key={requirement.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium">
                      <span className="font-mono">{requirement.code}</span>{' '}
                      <Badge variant="secondary" className="ml-1">
                        {requirement.category}
                      </Badge>{' '}
                      <span className="text-muted-foreground">
                        {REQUIREMENT_TYPE_LABELS[requirement.requirement_type]}
                      </span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {requirement.action || requirement.condition_text || '–'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onEditRequirement(requirement.id)}
                  >
                    Редактировать
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Экспорт реестров JSON</CardTitle>
          <CardDescription>
            Машиночитаемая выгрузка этапа 2 в формате <span className="font-mono">oep.stage2</span>{' '}
            версии формата 1: нормативная группа, документы, требования, утверждения, пробелы,
            стороны и метрики.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={downloadExport} disabled={exporting}>
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Скачать JSON этапа 2
          </Button>
          <span className="text-xs text-muted-foreground">
            Утверждения: {summary.statements_count}. Пробелы: {summary.gaps_count}. Стороны:{' '}
            {summary.stakeholders_count}.
          </span>
        </CardContent>
      </Card>

      {!canApprove ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Утверждать реестры этапа 2 могут владелец и руководитель проекта.
          </AlertDescription>
        </Alert>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Утвердить реестры этапа 2?"
        description="Реестры этапа 2 будут зафиксированы в версии 1.0.0. Утверждение откроет переход к этапу 3."
        confirmLabel="Утвердить реестры (версия 1.0.0)"
        onConfirm={async () => {
          try {
            await approveMutation.mutateAsync()
            setConfirmOpen(false)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
