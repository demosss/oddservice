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
import type { Stage7Review } from '@/types'

import {
  STAGE7_REVIEW_QUESTION_LABELS,
  STAGE7_REVIEW_QUESTION_OPTIONS,
  STAGE7_REVIEW_RETURN_STEPS,
  STAGE7_REVIEW_STATUS_LABELS,
  STAGE7_REVIEW_STATUS_OPTIONS,
} from './stage7'

interface ReviewTabProps {
  projectId: number
  canContribute: boolean
  questions?: { code: string; text: string; return_step?: string }[]
}

const DEFAULT_QUESTIONS = [
  { code: 'mode_practice', text: 'Соответствует ли режим системы практике эксплуатации?', return_step: '7.1' },
  { code: 'tmr_experiment', text: 'Представительны ли условия эксперимента центра управления?', return_step: '7.2' },
  { code: 'fallback_safe', text: 'Достижимы и безопасны ли резервные состояния?', return_step: '7.3' },
  { code: 'handover', text: 'Понятна ли передача управления и успевает ли оператор?', return_step: '7.4–7.5' },
  { code: 'map_realistic', text: 'Реалистична ли карта, не слишком ли часты смены режимов?', return_step: '7.7' },
  { code: 'requirements_feasible', text: 'Выполнимы ли требования центра управления и связи?', return_step: '7.9' },
]

export function ReviewTab({
  projectId,
  canContribute,
  questions,
}: ReviewTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage7Review | null>(null)
  const [closeTarget, setCloseTarget] = useState<Stage7Review | null>(null)
  const [closeAction, setCloseAction] = useState('')
  const [expert, setExpert] = useState('')
  const [remark, setRemark] = useState('')
  const [remarkType, setRemarkType] = useState('other')
  const [action, setAction] = useState('')
  const [returnStep, setReturnStep] = useState('')
  const [status, setStatus] = useState<'open' | 'closed'>('open')
  const [errors, setErrors] = useState<string[]>([])

  const reviewsQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'expert-reviews'],
    queryFn: () => api.get<Stage7Review[]>(`/projects/${projectId}/stage7/expert-reviews`),
  })
  const reviews = useMemo(() => reviewsQuery.data ?? [], [reviewsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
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

  const openEdit = (record: Stage7Review) => {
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
        ? api.patch<Stage7Review>(
            `/projects/${projectId}/stage7/expert-reviews/${editing.id}`,
            body,
          )
        : api.post<Stage7Review>(`/projects/${projectId}/stage7/expert-reviews`, body),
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
      api.patch<Stage7Review>(
        `/projects/${projectId}/stage7/expert-reviews/${closeTarget?.id}`,
        body,
      ),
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

  const columns: DataTableColumn<Stage7Review>[] = [
    { key: 'number', header: '№', render: (row) => row.id, sortValue: (row) => row.id },
    { key: 'expert', header: 'Эксперт или проверка', render: (row) => row.expert, sortValue: (row) => row.expert },
    { key: 'remark', header: 'Замечание', render: (row) => row.remark, sortValue: (row) => row.remark },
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
    { key: 'action', header: 'Решение', render: (row) => row.action || '–', sortValue: (row) => row.action },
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
            <Button type="button" variant="outline" size="sm" onClick={() => setCloseTarget(row)}>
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
  const questionList = questions && questions.length > 0 ? questions : DEFAULT_QUESTIONS

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Экспертиза и утверждение (форма 7.10)</h2>
        <p className="text-sm text-muted-foreground">
          Независимые эксперты проверяют режимы системы, эксперимент МВР, резервные состояния,
          передачу управления, карту ОЭП и требования. Открытые замечания блокируют утверждение
          этапа, замечания снимаются возвратами к шагам.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Вопросы экспертизы</CardTitle>
          <CardDescription>Каждое замечание относится к одному из вопросов экспертизы.</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="list-inside list-decimal space-y-1 text-sm">
            {questionList.map((question) => (
              <li key={question.code}>
                {question.text}
                {question.return_step ? (
                  <span className="text-muted-foreground"> – возврат к шагу {question.return_step}</span>
                ) : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Протокол экспертных замечаний (форма 7.10)</CardTitle>
          <CardDescription>
            Каждое замечание получает решение и дату снятия. После снятия всех замечаний
            результаты этапа утверждаются в версии 1.0.0.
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
            emptyDescription="Добавьте замечания экспертов по шести вопросам экспертизы этапа 7."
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
              Форма 7.10. Укажите эксперта, замечание, вопрос экспертизы, возврат к шагу и решение.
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
              <FormField label="Эксперт или проверка" htmlFor="review7-expert" required>
                <Input
                  id="review7-expert"
                  value={expert}
                  onChange={(event) => setExpert(event.target.value)}
                />
              </FormField>
              <FormField label="Вопрос экспертизы" htmlFor="review7-type" required>
                <Select
                  id="review7-type"
                  value={remarkType}
                  onChange={(event) => setRemarkType(event.target.value)}
                >
                  {STAGE7_REVIEW_QUESTION_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {STAGE7_REVIEW_QUESTION_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Замечание" htmlFor="review7-remark" required>
              <Textarea
                id="review7-remark"
                rows={3}
                value={remark}
                onChange={(event) => setRemark(event.target.value)}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Возврат к шагу" htmlFor="review7-step">
                <Select
                  id="review7-step"
                  value={returnStep}
                  onChange={(event) => setReturnStep(event.target.value)}
                >
                  <option value="">– не требуется –</option>
                  {STAGE7_REVIEW_RETURN_STEPS.map((option) => (
                    <option key={option} value={option}>
                      {option === 'other' ? 'Иное' : `Шаг ${option}`}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Статус" htmlFor="review7-status">
                <Select
                  id="review7-status"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as 'open' | 'closed')}
                >
                  {STAGE7_REVIEW_STATUS_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {STAGE7_REVIEW_STATUS_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Решение" htmlFor="review7-action">
              <Textarea
                id="review7-action"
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
          <FormField label="Выполненное действие (решение)" htmlFor="review7-close-action">
            <Textarea
              id="review7-close-action"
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
              onClick={() => closeMutation.mutate({ status: 'closed', action: closeAction.trim() })}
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
