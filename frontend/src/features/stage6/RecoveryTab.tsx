import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
import type { Stage6Event, Stage6RecoveryCondition } from '@/types'

import { formatNumber, parseOptionalNumber } from './stage6'

interface RecoveryTabProps {
  projectId: number
  canEdit: boolean
}

interface RecoveryForm {
  event_code: string
  return_condition_text: string
  t_rec_sec: string
  hysteresis: string
  confirmation_who: string
  notes: string
}

function emptyForm(): RecoveryForm {
  return {
    event_code: '',
    return_condition_text: '',
    t_rec_sec: '60',
    hysteresis: '0',
    confirmation_who: '',
    notes: '',
  }
}

function formFromRecord(record: Stage6RecoveryCondition): RecoveryForm {
  return {
    event_code: record.event_code,
    return_condition_text: record.return_condition_text,
    t_rec_sec: String(record.t_rec_sec),
    hysteresis: String(record.hysteresis),
    confirmation_who: record.confirmation_who,
    notes: record.notes,
  }
}

export function RecoveryTab({ projectId, canEdit }: RecoveryTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage6RecoveryCondition | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage6RecoveryCondition | null>(null)
  const [form, setForm] = useState<RecoveryForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])

  const recordsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'recovery-conditions'],
    queryFn: () =>
      api.get<Stage6RecoveryCondition[]>(`/projects/${projectId}/stage6/recovery-conditions`),
  })
  const eventsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'events'],
    queryFn: () => api.get<Stage6Event[]>(`/projects/${projectId}/stage6/events`),
  })

  const records = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])
  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage6'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage6RecoveryCondition) => {
    setEditing(record)
    setForm(formFromRecord(record))
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage6RecoveryCondition>(
            `/projects/${projectId}/stage6/recovery-conditions/${editing.id}`,
            body,
          )
        : api.post<Stage6RecoveryCondition>(
            `/projects/${projectId}/stage6/recovery-conditions`,
            body,
          ),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Условие восстановления обновлено' : 'Условие восстановления добавлено')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить условие восстановления'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      api.delete(`/projects/${projectId}/stage6/recovery-conditions/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Условие восстановления удалено')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить условие')
    },
  })

  const update = <K extends keyof RecoveryForm>(key: K, value: RecoveryForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.event_code) {
      setErrors(['Выберите код события'])
      return
    }
    saveMutation.mutate({
      event_code: form.event_code,
      return_condition_text: form.return_condition_text,
      t_rec_sec: parseOptionalNumber(form.t_rec_sec) ?? 0,
      hysteresis: parseOptionalNumber(form.hysteresis) ?? 0,
      confirmation_who: form.confirmation_who.trim(),
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage6RecoveryCondition>[] = [
    { key: 'event', header: 'Код события', render: (row) => row.event_code, sortValue: (row) => row.event_code },
    {
      key: 'condition',
      header: 'Условие возврата к полной ОЭП',
      render: (row) => row.return_condition_text || '–',
      sortValue: (row) => row.return_condition_text,
    },
    {
      key: 't_rec',
      header: 't_rec, с',
      render: (row) => formatNumber(row.t_rec_sec, 1),
      sortValue: (row) => row.t_rec_sec,
    },
    {
      key: 'hysteresis',
      header: 'Гистерезис',
      render: (row) => formatNumber(row.hysteresis, 3),
      sortValue: (row) => row.hysteresis,
    },
    {
      key: 'who',
      header: 'Подтверждение (кто)',
      render: (row) => row.confirmation_who || '–',
      sortValue: (row) => row.confirmation_who,
    },
    { key: 'notes', header: 'Примечание', render: (row) => row.notes || '–', sortValue: (row) => row.notes },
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

  if (recordsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Условия восстановления (форма 6.6)</CardTitle>
          <CardDescription>
            Возврат к полной ОЭП: непрерывное отсутствие события не менее t_вост, порог возврата с
            гистерезисом, дополнительные проверки и подтверждение человека для переходов
            ответственности и возврата в ОА.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={records}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по условиям восстановления…"
            searchValue={(row) =>
              [row.event_code, row.return_condition_text, row.confirmation_who].join(' ')
            }
            emptyTitle="Условия восстановления не заданы"
            emptyDescription="Добавьте условия возврата к полной ОЭП для каждого события."
            minWidthClassName="min-w-[1000px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить условие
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
              {editing
                ? `Редактирование условия для ${editing.event_code}`
                : 'Новое условие восстановления'}
            </DialogTitle>
            <DialogDescription>
              Форма 6.6. Укажите код события, условие возврата, t_rec, гистерезис и подтверждение.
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
            <FormField label="Код события" htmlFor="stage6-recovery-event" required>
              <Select
                id="stage6-recovery-event"
                value={form.event_code}
                onChange={(event) => update('event_code', event.target.value)}
              >
                <option value="">– выберите событие –</option>
                {events.map((item) => (
                  <option key={item.id} value={item.code}>
                    {item.code} – {item.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Условие возврата к полной ОЭП" htmlFor="stage6-recovery-text">
              <Textarea
                id="stage6-recovery-text"
                rows={2}
                value={form.return_condition_text}
                onChange={(event) => update('return_condition_text', event.target.value)}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Время восстановления t_rec, с" htmlFor="stage6-recovery-trec">
                <Input
                  id="stage6-recovery-trec"
                  value={form.t_rec_sec}
                  onChange={(event) => update('t_rec_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Гистерезис" htmlFor="stage6-recovery-hysteresis">
                <Input
                  id="stage6-recovery-hysteresis"
                  value={form.hysteresis}
                  onChange={(event) => update('hysteresis', event.target.value)}
                />
              </FormField>
            </div>
            <FormField label="Подтверждение (кто)" htmlFor="stage6-recovery-who">
              <Input
                id="stage6-recovery-who"
                value={form.confirmation_who}
                onChange={(event) => update('confirmation_who', event.target.value)}
                placeholder="Например, оператор удалённого центра"
              />
            </FormField>
            <FormField label="Примечание" htmlFor="stage6-recovery-notes">
              <Textarea
                id="stage6-recovery-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => update('notes', event.target.value)}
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
                Сохранить условие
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
        title="Удалить условие восстановления?"
        description={
          deleteTarget
            ? `Условие восстановления для события ${deleteTarget.event_code} будет удалено.`
            : ''
        }
        confirmLabel="Удалить условие"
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
    </div>
  )
}
