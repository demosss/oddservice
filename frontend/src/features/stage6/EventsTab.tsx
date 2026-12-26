import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type {
  Stage4Function,
  Stage6Coverage,
  Stage6Event,
  SystemElement,
  TripPhase,
} from '@/types'

import { MultiSelect } from './MultiSelect'
import { GROUP_LABELS, GROUP_OPTIONS } from './stage6'

interface EventsTabProps {
  projectId: number
  canEdit: boolean
}

interface EventForm {
  code: string
  group: string
  name: string
  failed_elements: string[]
  detection_method: string
  affected_functions: string[]
  phase_codes: string[]
  notes: string
}

function emptyForm(): EventForm {
  return {
    code: '',
    group: 'sensors',
    name: '',
    failed_elements: [],
    detection_method: '',
    affected_functions: [],
    phase_codes: [],
    notes: '',
  }
}

function formFromEvent(event: Stage6Event): EventForm {
  return {
    code: event.code,
    group: event.group,
    name: event.name,
    failed_elements: event.failed_elements,
    detection_method: event.detection_method,
    affected_functions: event.affected_functions,
    phase_codes: event.phase_codes,
    notes: event.notes,
  }
}

export function EventsTab({ projectId, canEdit }: EventsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage6Event | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage6Event | null>(null)
  const [form, setForm] = useState<EventForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])

  const eventsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'events'],
    queryFn: () => api.get<Stage6Event[]>(`/projects/${projectId}/stage6/events`),
  })
  const coverageQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'coverage'],
    queryFn: () => api.get<Stage6Coverage>(`/projects/${projectId}/stage6/events/coverage`),
  })
  const elementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'elements'],
    queryFn: () => api.get<SystemElement[]>(`/projects/${projectId}/stage4/elements`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })

  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data])
  const coverage = coverageQuery.data
  const elements = useMemo(() => elementsQuery.data ?? [], [elementsQuery.data])
  const functions = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])
  const phases = useMemo(() => phasesQuery.data ?? [], [phasesQuery.data])

  useEffect(() => {
    if (!dialogOpen) setErrors([])
  }, [dialogOpen])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage6'] })
  }

  const openCreate = (prefillElement?: string) => {
    setEditing(null)
    setForm({
      ...emptyForm(),
      failed_elements: prefillElement ? [prefillElement] : [],
    })
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (event: Stage6Event) => {
    setEditing(event)
    setForm(formFromEvent(event))
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage6Event>(`/projects/${projectId}/stage6/events/${editing.id}`, body)
        : api.post<Stage6Event>(`/projects/${projectId}/stage6/events`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Событие деградации обновлено' : 'Событие деградации создано')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить событие'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage6/events/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Событие деградации удалено')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить событие')
    },
  })

  const update = <K extends keyof EventForm>(key: K, value: EventForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.name.trim()) {
      setErrors(['Укажите наименование события'])
      return
    }
    saveMutation.mutate({
      code: form.code.trim() || null,
      group: form.group,
      name: form.name.trim(),
      failed_elements: form.failed_elements,
      detection_method: form.detection_method,
      affected_functions: form.affected_functions,
      phase_codes: form.phase_codes,
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage6Event>[] = [
    { key: 'code', header: 'Код', render: (row) => row.code, sortValue: (row) => row.code },
    {
      key: 'group',
      header: 'Группа',
      render: (row) => row.group_label || GROUP_LABELS[row.group] || row.group,
      sortValue: (row) => row.group_label || row.group,
    },
    { key: 'name', header: 'Событие', render: (row) => row.name, sortValue: (row) => row.name },
    {
      key: 'failed_elements',
      header: 'Отказавшие элементы',
      render: (row) => (row.failed_elements.length ? row.failed_elements.join(', ') : '–'),
      sortValue: (row) => row.failed_elements.join(' '),
    },
    {
      key: 'detection_method',
      header: 'Способ обнаружения',
      render: (row) => row.detection_method || '–',
      sortValue: (row) => row.detection_method,
    },
    {
      key: 'affected_functions',
      header: 'Затрагиваемые функции',
      render: (row) => (row.affected_functions.length ? row.affected_functions.join(', ') : '–'),
      sortValue: (row) => row.affected_functions.join(' '),
    },
    {
      key: 'phases',
      header: 'Фазы',
      render: (row) => (row.phase_codes.length ? row.phase_codes.join(', ') : '–'),
      sortValue: (row) => row.phase_codes.join(' '),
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
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDeleteTarget(row)}
          >
            Удалить
          </Button>
        </div>
      ),
    })
  }

  const elementOptions = elements.map((item) => ({
    value: item.code,
    label: `${item.code} – ${item.name}`,
  }))
  const functionOptions = functions.map((item) => ({
    value: item.code,
    label: `${item.code} – ${item.name}`,
  }))
  const phaseOptions = phases.map((item) => ({
    value: item.code,
    label: `${item.code} – ${item.name}`,
  }))

  if (eventsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Покрытие событий (проверка 6.1а)</CardTitle>
          <CardDescription>
            Каждый элемент любого набора путей должен быть покрыт хотя бы одним событием
            деградации.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {coverage ? (
            <>
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge variant="secondary">Наборов путей: {coverage.path_sets_count}</Badge>
                <Badge variant="secondary">Элементов: {coverage.elements_total}</Badge>
                <Badge variant="secondary">Событий: {coverage.events_count}</Badge>
                <Badge
                  variant={coverage.complete ? 'default' : 'destructive'}
                  data-testid="events-coverage-status"
                >
                  {coverage.complete ? 'Все элементы покрыты' : 'Есть непокрытые элементы'}
                </Badge>
              </div>
              {coverage.path_sets_count === 0 ? (
                <Alert>
                  <AlertDescription>
                    Наборы путей не заданы. Заполните этап 4, раздел «Элементы и пути».
                  </AlertDescription>
                </Alert>
              ) : null}
              {coverage.uncovered_elements.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-sm font-medium">Непокрытые элементы:</p>
                  <ul className="space-y-1">
                    {coverage.uncovered_elements.map((element) => (
                      <li
                        key={element}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                      >
                        <span className="font-mono">{element}</span>
                        {canEdit ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openCreate(element)}
                          >
                            Создать событие для элемента
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : (
            <Skeleton className="h-16 w-full" />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Реестр событий деградации (форма 6.1)</CardTitle>
          <CardDescription>
            Группы событий: датчики, исполнительные устройства и питание, вычислители и ПО,
            связь, человек-агент, внешние системы, компьютерные инциденты.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={events}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по событиям…"
            searchValue={(row) =>
              [
                row.code,
                row.name,
                row.group_label,
                row.failed_elements.join(' '),
                row.detection_method,
              ].join(' ')
            }
            emptyTitle="События деградации не заданы"
            emptyDescription="Добавьте события перехода в состояние ограниченной функциональности."
            minWidthClassName="min-w-[1100px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={() => openCreate()}>
                  <Plus className="h-4 w-4" />
                  Добавить событие
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Редактирование события ${editing.code}` : 'Новое событие деградации'}
            </DialogTitle>
            <DialogDescription>
              Форма 6.1. Укажите группу, наименование, отказавшие элементы, способ обнаружения,
              затрагиваемые функции и фазы.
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
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Код события" htmlFor="stage6-event-code" hint="Пусто – автоматически Z-NN">
                <Input
                  id="stage6-event-code"
                  value={form.code}
                  onChange={(event) => update('code', event.target.value)}
                  placeholder="Z-01"
                />
              </FormField>
              <FormField label="Группа" htmlFor="stage6-event-group" required>
                <Select
                  id="stage6-event-group"
                  value={form.group}
                  onChange={(event) => update('group', event.target.value)}
                >
                  {GROUP_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {GROUP_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Наименование события" htmlFor="stage6-event-name" required>
                <Input
                  id="stage6-event-name"
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                />
              </FormField>
            </div>
            <FormField label="Отказавшие элементы" htmlFor="stage6-event-elements">
              <MultiSelect
                options={elementOptions}
                value={form.failed_elements}
                onChange={(next) => update('failed_elements', next)}
                emptyText="Элементы этапа 4 не заданы"
              />
            </FormField>
            <FormField label="Способ обнаружения" htmlFor="stage6-event-detection">
              <Textarea
                id="stage6-event-detection"
                rows={2}
                value={form.detection_method}
                onChange={(event) => update('detection_method', event.target.value)}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Затрагиваемые функции" htmlFor="stage6-event-functions">
                <MultiSelect
                  options={functionOptions}
                  value={form.affected_functions}
                  onChange={(next) => update('affected_functions', next)}
                  emptyText="Функции этапа 4 не заданы"
                />
              </FormField>
              <FormField label="Фазы" htmlFor="stage6-event-phases">
                <MultiSelect
                  options={phaseOptions}
                  value={form.phase_codes}
                  onChange={(next) => update('phase_codes', next)}
                  emptyText="Фазы этапа 3 не заданы"
                />
              </FormField>
            </div>
            <FormField label="Примечание" htmlFor="stage6-event-notes">
              <Textarea
                id="stage6-event-notes"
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
                Сохранить событие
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
        title="Удалить событие деградации?"
        description={
          deleteTarget
            ? `Событие ${deleteTarget.code} «${deleteTarget.name}» будет удалено.`
            : ''
        }
        confirmLabel="Удалить событие"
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
