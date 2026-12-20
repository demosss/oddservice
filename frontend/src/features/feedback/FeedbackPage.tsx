import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, MessageSquarePlus } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { StatusBadge } from '@/components/common/StatusBadge'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, ApiError } from '@/lib/api'
import { stageLabel } from '@/lib/classification'
import { formatDateTime } from '@/lib/utils'
import type { StageFeedback } from '@/types'

import { CreateFeedbackDialog } from './CreateFeedbackDialog'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const CONTRIBUTE_ROLES = ['owner', 'manager', 'analyst', 'expert', 'reviewer']

export function FeedbackPage() {
  const project = useProject()
  const projectId = project.id
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [statusFilter, setStatusFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)

  const canCreate = CONTRIBUTE_ROLES.includes(project.role)

  const feedbackQuery = useQuery({
    queryKey: ['feedback', projectId, statusFilter || 'all'],
    queryFn: () =>
      api.get<StageFeedback[]>(
        `/projects/${projectId}/feedback${statusFilter ? `?status=${statusFilter}` : ''}`,
      ),
  })

  const closeMutation = useMutation({
    mutationFn: (feedbackId: number) =>
      api.patch<StageFeedback>(`/feedback/${feedbackId}`, { status: 'closed' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feedback', projectId] })
      toast.success('Обратная связь закрыта')
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось закрыть обратную связь',
      )
    },
  })

  const canClose = (feedback: StageFeedback) =>
    feedback.status === 'open' &&
    (EDIT_ROLES.includes(project.role) || feedback.created_by_id === user?.id)

  const columns: DataTableColumn<StageFeedback>[] = [
    {
      key: 'stages',
      header: 'Связь',
      render: (row) => (
        <span className="font-medium">
          {stageLabel(row.from_stage)} → {stageLabel(row.to_stage)}
        </span>
      ),
      sortValue: (row) => `${row.from_stage} ${row.to_stage}`,
    },
    {
      key: 'reason',
      header: 'Причина',
      render: (row) => <span className="text-sm">{row.reason}</span>,
      sortValue: (row) => row.reason,
    },
    {
      key: 'entity',
      header: 'Объект',
      render: (row) =>
        row.entity_type || row.entity_id ? (
          <span className="font-mono text-xs text-muted-foreground">
            {row.entity_type ?? '–'}
            {row.entity_id ? `: ${row.entity_id}` : ''}
          </span>
        ) : (
          '–'
        ),
      sortValue: (row) => `${row.entity_type ?? ''} ${row.entity_id ?? ''}`,
    },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => <StatusBadge status={row.status} />,
      sortValue: (row) => row.status,
    },
    {
      key: 'author',
      header: 'Автор',
      render: (row) => row.created_by_name ?? '–',
      sortValue: (row) => row.created_by_name ?? '',
    },
    {
      key: 'created_at',
      header: 'Дата',
      render: (row) => (
        <span className="text-xs text-muted-foreground">{formatDateTime(row.created_at)}</span>
      ),
      sortValue: (row) => row.created_at,
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) =>
        canClose(row) ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => closeMutation.mutate(row.id)}
            disabled={closeMutation.isPending}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Закрыть
          </Button>
        ) : row.status === 'closed' && row.resolved_by_name ? (
          <span className="text-xs text-muted-foreground">
            Закрыл: {row.resolved_by_name}
          </span>
        ) : (
          '–'
        ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Обратные связи"
        description="Связи между этапами методики: что пришлось изменить в более раннем этапе и почему. Открытые связи показываются на обзоре проекта."
      >
        {canCreate ? (
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <MessageSquarePlus className="h-4 w-4" />
            Создать обратную связь
          </Button>
        ) : null}
      </PageHeader>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Реестр обратных связей</CardTitle>
          <CardDescription>
            Записи вида «источник → цель» с причиной, объектом и статусом.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {feedbackQuery.isLoading ? <Skeleton className="h-48 w-full" /> : null}
          {feedbackQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось загрузить обратные связи</AlertTitle>
              <AlertDescription>
                <p>
                  {feedbackQuery.error instanceof ApiError
                    ? feedbackQuery.error.message
                    : 'Проверьте соединение с сервером и повторите попытку.'}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => feedbackQuery.refetch()}
                >
                  Повторить
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          {feedbackQuery.data ? (
            <DataTable
              data={feedbackQuery.data}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по этапам, причине, объекту…"
              searchValue={(row) =>
                [
                  stageLabel(row.from_stage),
                  stageLabel(row.to_stage),
                  row.reason,
                  row.entity_type ?? '',
                  row.entity_id ?? '',
                  row.created_by_name ?? '',
                ].join(' ')
              }
              emptyTitle="Обратных связей нет"
              emptyDescription="Создайте обратную связь вручную или добавьте параметр из контекста этапа."
              toolbar={
                <Select
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  aria-label="Фильтр по статусу"
                  className="w-44"
                >
                  <option value="">Все статусы</option>
                  <option value="open">Открытые</option>
                  <option value="closed">Закрытые</option>
                </Select>
              }
            />
          ) : null}
        </CardContent>
      </Card>

      <CreateFeedbackDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectId={projectId}
      />
    </div>
  )
}
