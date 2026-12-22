import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type { Stage4Review, Stage4ReviewStatus, Stage4ReviewType } from '@/types'

import {
  STAGE4_REVIEW_RETURN_STEPS,
  STAGE4_REVIEW_STATUS_LABELS,
  STAGE4_REVIEW_STATUS_OPTIONS,
  STAGE4_REVIEW_TYPE_LABELS,
  STAGE4_REVIEW_TYPE_OPTIONS,
} from './stage4'

interface ExpertReviewTabProps {
  projectId: number
  canContribute: boolean
}

export function ExpertReviewTab({ projectId, canContribute }: ExpertReviewTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage4Review | null>(null)
  const [closeTarget, setCloseTarget] = useState<Stage4Review | null>(null)
  const [closeAction, setCloseAction] = useState('')
  const [expert, setExpert] = useState('')
  const [remark, setRemark] = useState('')
  const [remarkType, setRemarkType] = useState<Stage4ReviewType>('other')
  const [action, setAction] = useState('')
  const [returnStep, setReturnStep] = useState('')
  const [status, setStatus] = useState<Stage4ReviewStatus>('open')
  const [errors, setErrors] = useState<string[]>([])

  const reviewsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'expert-reviews'],
    queryFn: () => api.get<Stage4Review[]>(`/projects/${projectId}/stage4/expert-reviews`),
  })
  const reviews = useMemo(() => reviewsQuery.data ?? [], [reviewsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
  }

  const openCreate = () => {
    setEditing(null)
    setExpert('')
    setRemark('')
    setRemarkType('other')
    setAction('')
    setReturnStep('')
    setStatus('open')
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage4Review) => {
    setEditing(record)
    setExpert(record.expert)
    setRemark(record.remark)
    setRemarkType(record.remark_type)
    setAction(record.action)
    setReturnStep(record.return_step)
    setStatus(record.status)
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage4Review>(`/stage4/expert-reviews/${editing.id}`, body)
        : api.post<Stage4Review>(`/projects/${projectId}/stage4/expert-reviews`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Замечание эксперта обновлено' : 'Замечание эксперта добавлено')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить замечание эксперта'
      setErrors([message])
      toast.error(message)
    },
  })

  const closeMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.patch<Stage4Review>(`/stage4/expert-reviews/${closeTarget?.id}`, body),
    onSuccess: () => {
      invalidate()
      toast.success('Замечание эксперта закрыто')
      setCloseTarget(null)
      setCloseAction('')
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось закрыть замечание эксперта',
      )
    },
  })

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!expert.trim() || !remark.trim()) {
      setErrors(['Укажите эксперта и текст замечания'])
      return
    }
    saveMutation.mutate({
      expert: expert.trim(),
      remark: remark.trim(),
      remark_type: remarkType,
      action: action.trim(),
      return_step: returnStep,
      status,
    })
  }

  useEffect(() => {
    if (!closeTarget) return
    setCloseAction(closeTarget.action ?? '')
  }, [closeTarget])

  const columns: DataTableColumn<Stage4Review>[] = [
    {
      key: 'number',
      header: '№',
      render: (row) => row.id,
      sortValue: (row) => row.id,
    },
    {
      key: 'expert',
      header: 'Эксперт (агент)',
      render: (row) => row.expert,
      sortValue: (row) => row.expert,
    },
    {
      key: 'remark',
      header: 'Замечание',
      render: (row) => row.remark,
      sortValue: (row) => row.remark,
    },
    {
      key: 'question',
      header: 'Вопрос',
      render: (row) => row.remark_type_label,
      sortValue: (row) => row.remark_type_label,
    },
    {
      key: 'return_step',
      header: 'Возврат к шагу',
      render: (row) => (row.return_step === 'other' ? 'Иное' : row.return_step || '–'),
      sortValue: (row) => row.return_step,
    },
    {
      key: 'action',
      header: 'Решение',
      render: (row) => row.action || '–',
      sortValue: (row) => row.action,
    },
    {
      key: 'closed_at',
      header: 'Дата снятия',
      render: (row) => (row.closed_at ? formatDateTime(row.closed_at) : '–'),
      sortValue: (row) => row.closed_at ?? '',
    },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => (
        <Badge variant={row.status === 'closed' ? 'default' : 'destructive'}>
          {row.status_label}
        </Badge>
      ),
      sortValue: (row) => row.status_label,
    },
  ]
  if (canContribute) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          {row.status !== 'closed' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCloseTarget(row)}
            >
              Закрыть
            </Button>
          ) : null}
          <Button type="button" variant="ghost" size="sm" onClick={() => openEdit(row)}>
            Изменить
          </Button>
        </div>
      ),
    })
  }

  const openCount = reviews.filter((item) => item.status !== 'closed').length

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Экспертная проверка и утверждение</h2>
        <p className="text-sm text-muted-foreground">
          Форма 4.11. Эксперты от персонала, центра управления, разработчика и регулятора не
          должны быть авторами проверяемых документов. Открытые замечания блокируют критерий К9.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Журнал замечаний экспертов (форма 4.11)</CardTitle>
          <CardDescription>
            Замечания снимаются решением с указанием выполненного действия. После снятия всех
            замечаний результаты этапа утверждаются в версии 1.0.0.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="secondary">Замечаний: {reviews.length}</Badge>
            <Badge variant={openCount > 0 ? 'destructive' : 'default'}>
              Открытых: {openCount}
            </Badge>
          </div>
          <DataTable
            data={reviews}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по замечаниям…"
            searchValue={(row) =>
              [row.expert, row.remark, row.remark_type_label, row.action, row.status_label].join(' ')
            }
            emptyTitle="Экспертные замечания не занесены"
            emptyDescription="Проверка 4.9а проводится экспертами от персонала, центра управления, разработчика и регулятора."
            minWidthClassName="min-w-[1100px]"
            toolbar={
              canContribute ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить замечание
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Редактирование замечания № ${editing.id}` : 'Новое замечание эксперта'}
            </DialogTitle>
            <DialogDescription>
              Форма 4.11. Укажите эксперта, замечание, вопрос проверки, возврат к шагу и решение.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
            {errors.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>
                  <ul className="list-inside list-disc space-y-0.5">
                    {errors.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Эксперт (агент)" htmlFor="review4-expert" required>
                <Input
                  id="review4-expert"
                  value={expert}
                  onChange={(event) => setExpert(event.target.value)}
                  placeholder="Представитель центра управления"
                />
              </FormField>
              <FormField label="Вопрос" htmlFor="review4-type" required>
                <Select
                  id="review4-type"
                  value={remarkType}
                  onChange={(event) => setRemarkType(event.target.value as Stage4ReviewType)}
                >
                  {STAGE4_REVIEW_TYPE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {STAGE4_REVIEW_TYPE_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Замечание" htmlFor="review4-remark" required>
              <Textarea
                id="review4-remark"
                rows={3}
                value={remark}
                onChange={(event) => setRemark(event.target.value)}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Возврат к шагу" htmlFor="review4-step">
                <Select
                  id="review4-step"
                  value={returnStep}
                  onChange={(event) => setReturnStep(event.target.value)}
                >
                  <option value="">– не требуется –</option>
                  {STAGE4_REVIEW_RETURN_STEPS.map((option) => (
                    <option key={option} value={option}>
                      {option === 'other' ? 'Иное' : `Шаг ${option}`}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Статус" htmlFor="review4-status">
                <Select
                  id="review4-status"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as Stage4ReviewStatus)}
                >
                  {STAGE4_REVIEW_STATUS_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {STAGE4_REVIEW_STATUS_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Решение" htmlFor="review4-action">
              <Textarea
                id="review4-action"
                rows={2}
                value={action}
                onChange={(event) => setAction(event.target.value)}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saveMutation.isPending}
              >
                Отмена
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Сохранить замечание
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={closeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCloseTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Закрыть замечание эксперта?</DialogTitle>
            <DialogDescription>
              {closeTarget ? `${closeTarget.expert}: ${closeTarget.remark}` : ''}
            </DialogDescription>
          </DialogHeader>
          <FormField label="Выполненное действие (решение)" htmlFor="review4-close-action">
            <Textarea
              id="review4-close-action"
              rows={3}
              value={closeAction}
              onChange={(event) => setCloseAction(event.target.value)}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCloseTarget(null)}>
              Отмена
            </Button>
            <Button
              type="button"
              disabled={closeMutation.isPending}
              onClick={() =>
                closeMutation.mutate({ status: 'closed', action: closeAction.trim() })
              }
            >
              {closeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Закрыть замечание
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
