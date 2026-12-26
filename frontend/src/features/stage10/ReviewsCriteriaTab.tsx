import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Plus, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage10ApproveResult, Stage10Review, Stage10Summary } from '@/types'

interface ReviewFormState {
  expert: string
  remark: string
  remark_type: string
  action: string
  return_step: string
  context: string
}

const EMPTY_REVIEW: ReviewFormState = {
  expert: '',
  remark: '',
  remark_type: 'structure',
  action: '',
  return_step: '',
  context: '',
}

export function ReviewsCriteriaTab({
  projectId,
  canApprove,
  canReview,
  summary,
}: {
  projectId: number
  canApprove: boolean
  canReview: boolean
  summary: Stage10Summary | undefined
}) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState<ReviewFormState>(EMPTY_REVIEW)
  const [error, setError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const reviewsQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'reviews'],
    queryFn: () => api.get<Stage10Review[]>(`/projects/${projectId}/stage10/reviews`),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage10'] })
  }

  const createMutation = useMutation({
    mutationFn: () =>
      api.post<Stage10Review>(`/projects/${projectId}/stage10/reviews`, {
        expert: form.expert.trim(),
        remark: form.remark.trim(),
        remark_type: form.remark_type.trim(),
        action: form.action.trim(),
        return_step: form.return_step.trim(),
        context: form.context.trim() || null,
      }),
    onSuccess: () => {
      invalidate()
      setDialogOpen(false)
      setForm(EMPTY_REVIEW)
      setError(null)
      toast.success('Замечание добавлено')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось добавить замечание'
      setError(message)
      toast.error(message)
    },
  })

  const statusMutation = useMutation({
    mutationFn: ({ review, status }: { review: Stage10Review; status: string }) =>
      api.patch<Stage10Review>(`/projects/${projectId}/stage10/reviews/${review.id}`, { status }),
    onSuccess: () => {
      invalidate()
      toast.success('Статус замечания обновлён')
    },
    onError: (cause) => {
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось обновить замечание')
    },
  })

  const approveMutation = useMutation({
    mutationFn: () =>
      api.post<Stage10ApproveResult>(`/projects/${projectId}/stage10/approve`, {
        approved_spec_version: summary?.specification.version ?? null,
      }),
    onSuccess: (result) => {
      invalidate()
      setConfirmOpen(false)
      toast.success(`Этап 10 утверждён версией ${result.version}`)
    },
    onError: (cause) => {
      setConfirmOpen(false)
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось утвердить этап 10')
    },
  })

  const columns: DataTableColumn<Stage10Review>[] = [
      { key: 'number', header: '№', render: (row) => row.id, sortValue: (row) => row.id },
      { key: 'source', header: 'Источник', render: (row) => row.expert || '–' },
      {
        key: 'target',
        header: 'Вершина или документ',
        render: (row) => row.context || row.return_step || '–',
      },
      { key: 'remark', header: 'Замечание', render: (row) => row.remark },
      {
        key: 'decision',
        header: 'Решение',
        render: (row) => row.action || '–',
      },
      { key: 'step', header: 'Возврат к шагу', render: (row) => row.return_step || '–' },
      {
        key: 'status',
        header: 'Статус',
        render: (row) =>
          row.status === 'closed' ? (
            <Badge className="bg-emerald-100 text-emerald-800">Закрыто</Badge>
          ) : (
            <Badge variant="destructive">Открыто</Badge>
          ),
        sortValue: (row) => row.status,
      },
      {
        key: 'closed_at',
        header: 'Дата закрытия',
        render: (row) => row.closed_at || '–',
      },
      {
        key: 'actions',
        header: 'Действия',
        render: (row) =>
          canReview ? (
            row.status === 'closed' ? (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Открыть замечание ${row.id}`}
                onClick={() => statusMutation.mutate({ review: row, status: 'open' })}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Закрыть замечание ${row.id}`}
                onClick={() => statusMutation.mutate({ review: row, status: 'closed' })}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
              </Button>
            )
          ) : (
            '–'
          ),
      },
  ]

  const criteria = summary?.criteria ?? []
  const approvedSpecVersion = summary?.approved_spec_version ?? summary?.specification.version
  const openReviews = (reviewsQuery.data ?? []).filter((review) => review.status !== 'closed').length

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Рецензирование (форма 10.9)</CardTitle>
            <CardDescription>
              Каждое замечание независимого рецензента или регулятора фиксируется с вершиной аргумента или документом и
              решением: доработка, новое свидетельство или обоснованный отказ. После закрытия всех замечаний комплект
              представляется на одобрение.
            </CardDescription>
          </div>
          {canReview ? (
            <Button
              onClick={() => {
                setForm(EMPTY_REVIEW)
                setError(null)
                setDialogOpen(true)
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Добавить замечание
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {reviewsQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : reviewsQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось загрузить замечания</AlertTitle>
              <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
            </Alert>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Замечаний: {reviewsQuery.data?.length ?? 0}. Открытых: {openReviews}.
              </p>
              <DataTable
                data={reviewsQuery.data ?? []}
                columns={columns}
                getRowKey={(row) => row.id}
                emptyTitle="Замечаний нет"
                emptyDescription="Добавьте замечания рецензента или регулятора."
                minWidthClassName="min-w-[1000px]"
              />
            </>
          )}
        </CardContent>
      </Card>

      {summary ? (
        <>
          <CriteriaPanel
            criteria={criteria}
            canApprove={canApprove}
            approved={summary.approved}
            approvedAt={summary.approved_at}
            approving={approveMutation.isPending}
            onApprove={() => setConfirmOpen(true)}
            title="Критерии завершения этапа 10 (К1–К8)"
            description={`Выполнено критериев: ${criteria.filter((item) => item.passed).length} из ${criteria.length}. Этап утверждается версией 1.0.0 после выполнения К1–К8.`}
            approveLabel="Одобрить ПУЭ (этап 10)"
            approvedLabel="Этап 10 утверждён"
            pendingNote="Одобрение фиксирует версию ПУЭ и переводит спецификацию из ожидания одобрения в опубликованную."
            forbiddenNote="Утверждать этап 10 могут владелец и руководитель проекта."
          />
          {summary.approved ? (
            <Alert>
              <AlertTitle>Версия этапа: {summary.version ?? '1.0.0'}</AlertTitle>
              <AlertDescription>
                {approvedSpecVersion
                  ? `Одобренная версия ПУЭ: ${approvedSpecVersion}. Статус одобрения: утверждён.`
                  : 'Одобренная версия ПУЭ зафиксирована в критериях этапа.'}
              </AlertDescription>
            </Alert>
          ) : null}
        </>
      ) : (
        <Skeleton className="h-48 w-full" />
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Новое замечание</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Источник (рецензент, регулятор)" htmlFor="rev-expert">
              <Input id="rev-expert" value={form.expert} onChange={(event) => setForm({ ...form, expert: event.target.value })} />
            </FormField>
            <FormField label="Тип замечания" htmlFor="rev-type">
              <Select
                id="rev-type"
                value={form.remark_type}
                onChange={(event) => setForm({ ...form, remark_type: event.target.value })}
              >
                <option value="structure">Структура</option>
                <option value="confidence">Уверенность</option>
                <option value="completeness">Полнота</option>
                <option value="traceability">Трассировка</option>
                <option value="other">Прочее</option>
              </Select>
            </FormField>
            <FormField label="Вершина аргумента или документ" htmlFor="rev-context" className="sm:col-span-2">
              <Input
                id="rev-context"
                value={form.context}
                onChange={(event) => setForm({ ...form, context: event.target.value })}
                placeholder="Например: G1 или раздел 8 комплекта"
              />
            </FormField>
            <FormField label="Замечание" htmlFor="rev-remark" className="sm:col-span-2" required>
              <Textarea
                id="rev-remark"
                rows={3}
                value={form.remark}
                onChange={(event) => setForm({ ...form, remark: event.target.value })}
              />
            </FormField>
            <FormField label="Решение" htmlFor="rev-action">
              <Input id="rev-action" value={form.action} onChange={(event) => setForm({ ...form, action: event.target.value })} />
            </FormField>
            <FormField label="Возврат к шагу" htmlFor="rev-step">
              <Input
                id="rev-step"
                value={form.return_step}
                onChange={(event) => setForm({ ...form, return_step: event.target.value })}
                placeholder="10.5 или 10.3"
              />
            </FormField>
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Отмена
            </Button>
            <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending || !form.remark.trim()}>
              {createMutation.isPending ? 'Сохранение…' : 'Сохранить'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Одобрить ПУЭ и утвердить этап 10?"
        description="Будет зафиксирована одобренная версия ПУЭ, спецификация перейдёт из ожидания одобрения в опубликованную. Утверждение доступно при выполнении К1–К8."
        confirmLabel="Одобрить ПУЭ (этап 10)"
        onConfirm={async () => {
          await approveMutation.mutateAsync()
        }}
      />
    </div>
  )
}
