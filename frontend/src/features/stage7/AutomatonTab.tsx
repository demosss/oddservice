import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Plus, XCircle } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage7Transition, Stage7TransitionValidation } from '@/types'

import { AUTOMATON_STATES, TIMER_LABELS, TIMER_OPTIONS, formatWhole } from './stage7'

interface AutomatonTabProps {
  projectId: number
  canEdit: boolean
}

interface TransitionForm {
  number: string
  from_state: string
  to_state: string
  condition_text: string
  timer_name: string
  min_time_sec: string
  action: string
  human_confirmation: boolean
  automaton_scope: string
  enabled: boolean
  notes: string
}

function emptyForm(): TransitionForm {
  return {
    number: '',
    from_state: 'НУ',
    to_state: 'КУ',
    condition_text: '',
    timer_name: '',
    min_time_sec: '0',
    action: '',
    human_confirmation: false,
    automaton_scope: 'ТС',
    enabled: true,
    notes: '',
  }
}

export function AutomatonTab({ projectId, canEdit }: AutomatonTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage7Transition | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage7Transition | null>(null)
  const [form, setForm] = useState<TransitionForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])
  const [validation, setValidation] = useState<Stage7TransitionValidation | null>(null)

  const transitionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'transitions'],
    queryFn: () => api.get<Stage7Transition[]>(`/projects/${projectId}/stage7/transitions`),
  })
  const transitions = useMemo(() => transitionsQuery.data ?? [], [transitionsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }

  const validateMutation = useMutation({
    mutationFn: () =>
      api.post<Stage7TransitionValidation>(`/projects/${projectId}/stage7/transitions/validate`),
    onSuccess: (result) => {
      setValidation(result)
      if (result.valid) {
        toast.success('Переходы автомата корректны')
      } else {
        toast.warning('Найдены нарушения в переходах автомата')
      }
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось проверить переходы')
    },
  })

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage7Transition>(
            `/projects/${projectId}/stage7/transitions/${editing.id}`,
            body,
          )
        : api.post<Stage7Transition>(`/projects/${projectId}/stage7/transitions`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Переход обновлён' : 'Переход создан')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить переход'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage7/transitions/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Переход удалён')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить переход')
    },
  })

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (transition: Stage7Transition) => {
    setEditing(transition)
    setForm({
      number: String(transition.number),
      from_state: transition.from_state,
      to_state: transition.to_state,
      condition_text: transition.condition_text,
      timer_name: transition.timer_name,
      min_time_sec: String(transition.min_time_sec),
      action: transition.action,
      human_confirmation: transition.human_confirmation,
      automaton_scope: transition.automaton_scope,
      enabled: transition.enabled,
      notes: transition.notes,
    })
    setErrors([])
    setDialogOpen(true)
  }

  const updateForm = <K extends keyof TransitionForm>(key: K, value: TransitionForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const minTime = Number(form.min_time_sec.replace(',', '.') || '0')
    if (!Number.isFinite(minTime) || minTime < 0) {
      setErrors(['Длительность перехода должна быть неотрицательным числом'])
      return
    }
    saveMutation.mutate({
      number: form.number.trim() ? Number(form.number) : null,
      from_state: form.from_state,
      to_state: form.to_state,
      condition_text: form.condition_text,
      timer_name: form.timer_name,
      min_time_sec: minTime,
      action: form.action,
      human_confirmation: form.human_confirmation,
      automaton_scope: form.automaton_scope,
      enabled: form.enabled,
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage7Transition>[] = [
    { key: 'number', header: '№', render: (row) => row.number, sortValue: (row) => row.number },
    { key: 'from', header: 'Из состояния', render: (row) => row.from_state, sortValue: (row) => row.from_state },
    { key: 'to', header: 'В состояние', render: (row) => row.to_state, sortValue: (row) => row.to_state },
    {
      key: 'condition',
      header: 'Условие или событие',
      render: (row) => row.condition_text || '–',
      sortValue: (row) => row.condition_text,
    },
    {
      key: 'timer',
      header: 'Таймер',
      render: (row) => (row.timer_name ? row.timer_name : '–'),
      sortValue: (row) => row.timer_name,
    },
    {
      key: 'min_time',
      header: 'Длительность, с',
      render: (row) => formatWhole(row.min_time_sec),
      sortValue: (row) => row.min_time_sec,
    },
    {
      key: 'action',
      header: 'Действие',
      render: (row) => row.action || '–',
      sortValue: (row) => row.action,
    },
    {
      key: 'confirmation',
      header: 'Подтверждение человека',
      render: (row) => (
        <Badge variant={row.human_confirmation ? 'default' : 'secondary'}>
          {row.human_confirmation ? 'да' : 'нет'}
        </Badge>
      ),
      sortValue: (row) => (row.human_confirmation ? 1 : 0),
    },
    {
      key: 'scope',
      header: 'Автомат (ТС, фаза)',
      render: (row) => row.automaton_scope,
      sortValue: (row) => row.automaton_scope,
    },
    {
      key: 'enabled',
      header: 'Активен',
      render: (row) => (row.enabled ? 'да' : 'нет'),
      sortValue: (row) => (row.enabled ? 1 : 0),
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => openEdit(row)}>
            Изменить
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setDeleteTarget(row)}>
            Удалить
          </Button>
        </div>
      ),
    })
  }

  if (transitionsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Состояния и переходы автомата (форма 7.4)</CardTitle>
              <CardDescription>
                Состояния: {AUTOMATON_STATES.join(', ')}. Таймеры: x – время от запроса, hold –
                удержание СМР. Смена ответственности автоматика ↔ человек – только с подтверждением.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => validateMutation.mutate()}
              disabled={validateMutation.isPending}
            >
              {validateMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Проверить переходы
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="secondary">Состояний: {AUTOMATON_STATES.length}</Badge>
            <Badge variant="secondary" data-testid="transitions-count">
              Переходов: {transitions.length}
            </Badge>
            <Badge variant="secondary">Активных: {transitions.filter((item) => item.enabled).length}</Badge>
          </div>
          {validation ? (
            <>
              <Badge
                variant={validation.valid ? 'default' : 'destructive'}
                data-testid="transitions-validate-status"
              >
                {validation.valid ? 'Переходы корректны' : 'Есть нарушения'}
              </Badge>
              {validation.violations.length > 0 ? (
                <Alert variant="destructive">
                  <AlertTitle>Нарушения в переходах</AlertTitle>
                  <AlertDescription>
                    <ul className="list-inside list-disc space-y-0.5">
                      {validation.violations.map((item, index) => (
                        <li key={`${item.type}-${index}`}>{item.message}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}
            </>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Таблица переходов</CardTitle>
          <CardDescription>
            Основные переходы 1–14: НУ ↔ КУ, КУ ↔ ОА, запрос ОА → ОАЗ, передача ПУ, резервные
            СМР и АСт, события этапа 6.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={transitions}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по переходам…"
            searchValue={(row) =>
              [row.number, row.from_state, row.to_state, row.condition_text, row.action].join(' ')
            }
            emptyTitle="Переходы автомата не заданы"
            emptyDescription="Добавьте переходы между состояниями НУ, КУ, ОА, ОАЗ, ПУ, СМР, АСт."
            minWidthClassName="min-w-[1200px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить переход
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? `Редактирование перехода ${editing.number}` : 'Новый переход'}</DialogTitle>
            <DialogDescription>
              Форма 7.4. Укажите состояния, условие или событие, таймер, действие и подтверждение
              человека.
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
            <div className="grid gap-4 sm:grid-cols-4">
              <FormField label="Номер" htmlFor="stage7-tr-number" hint="Пусто – следующий">
                <Input
                  id="stage7-tr-number"
                  inputMode="numeric"
                  value={form.number}
                  onChange={(event) => updateForm('number', event.target.value)}
                />
              </FormField>
              <FormField label="Из состояния" htmlFor="stage7-tr-from" required>
                <Select
                  id="stage7-tr-from"
                  value={form.from_state}
                  onChange={(event) => updateForm('from_state', event.target.value)}
                >
                  {AUTOMATON_STATES.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="В состояние" htmlFor="stage7-tr-to" required>
                <Select
                  id="stage7-tr-to"
                  value={form.to_state}
                  onChange={(event) => updateForm('to_state', event.target.value)}
                >
                  {AUTOMATON_STATES.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Таймер" htmlFor="stage7-tr-timer">
                <Select
                  id="stage7-tr-timer"
                  value={form.timer_name}
                  onChange={(event) => updateForm('timer_name', event.target.value)}
                >
                  {TIMER_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {TIMER_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Условие или событие" htmlFor="stage7-tr-condition">
              <Textarea
                id="stage7-tr-condition"
                rows={2}
                value={form.condition_text}
                onChange={(event) => updateForm('condition_text', event.target.value)}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Длительность, с" htmlFor="stage7-tr-min-time" hint="Для Дейкстры КСР">
                <Input
                  id="stage7-tr-min-time"
                  inputMode="decimal"
                  value={form.min_time_sec}
                  onChange={(event) => updateForm('min_time_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Автомат (ТС, фаза)" htmlFor="stage7-tr-scope">
                <Input
                  id="stage7-tr-scope"
                  value={form.automaton_scope}
                  onChange={(event) => updateForm('automaton_scope', event.target.value)}
                />
              </FormField>
            </div>
            <FormField label="Действие" htmlFor="stage7-tr-action">
              <Textarea
                id="stage7-tr-action"
                rows={2}
                value={form.action}
                onChange={(event) => updateForm('action', event.target.value)}
              />
            </FormField>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.human_confirmation}
                  onChange={(event) => updateForm('human_confirmation', event.target.checked)}
                />
                Требуется подтверждение человека
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(event) => updateForm('enabled', event.target.checked)}
                />
                Переход активен
              </label>
            </div>
            <FormField label="Примечание" htmlFor="stage7-tr-notes">
              <Textarea
                id="stage7-tr-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => updateForm('notes', event.target.value)}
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
                Сохранить переход
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить переход?"
        description={
          deleteTarget
            ? `Переход ${deleteTarget.number}: ${deleteTarget.from_state} → ${deleteTarget.to_state} будет удалён.`
            : ''
        }
        confirmLabel="Удалить переход"
        onConfirm={async () => {
          if (deleteTarget) {
            try {
              await deleteMutation.mutateAsync(deleteTarget.id)
            } catch {
              // Текст ошибки показывает обработчик onError.
            }
          }
        }}
      />

      {validation?.valid ? (
        <p className="flex items-center gap-2 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4" />
          Все переходы допустимы.
        </p>
      ) : validation ? (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <XCircle className="h-4 w-4" />
          Исправьте нарушения и повторите проверку.
        </p>
      ) : null}
    </div>
  )
}
