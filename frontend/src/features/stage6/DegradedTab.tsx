import { useMemo, useState, type FormEvent } from 'react'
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
  Stage6DegradedCharacteristic,
  Stage6Event,
} from '@/types'

import { MultiSelect } from './MultiSelect'
import { formatNumber, parseOptionalNumber } from './stage6'

interface DegradedTabProps {
  projectId: number
  canEdit: boolean
}

interface DegradedForm {
  state_code: string
  event_codes: string[]
  function_code: string
  remaining_path_set: string
  range_value: string
  accuracy_value: string
  delay_value: string
  single_sensor_factor: string
  lambda_i: string
  lambda_j: string
  t_operation: string
  p_star: string
  double_failure_common_cause: boolean
  is_significant: boolean
  notes: string
}

function emptyForm(): DegradedForm {
  return {
    state_code: '',
    event_codes: [],
    function_code: '',
    remaining_path_set: '',
    range_value: '',
    accuracy_value: '',
    delay_value: '',
    single_sensor_factor: '1',
    lambda_i: '',
    lambda_j: '',
    t_operation: '',
    p_star: '',
    double_failure_common_cause: false,
    is_significant: false,
    notes: '',
  }
}

function formFromRecord(record: Stage6DegradedCharacteristic): DegradedForm {
  const num = (value: number | null) => (value === null ? '' : String(value))
  return {
    state_code: record.state_code,
    event_codes: record.event_codes,
    function_code: record.function_code,
    remaining_path_set: record.remaining_path_set,
    range_value: num(record.range_value),
    accuracy_value: num(record.accuracy_value),
    delay_value: num(record.delay_value),
    single_sensor_factor: String(record.single_sensor_factor),
    lambda_i: num(record.lambda_i),
    lambda_j: num(record.lambda_j),
    t_operation: num(record.t_operation),
    p_star: num(record.p_star),
    double_failure_common_cause: record.double_failure_common_cause,
    is_significant: record.is_significant,
    notes: record.notes,
  }
}

export function DegradedTab({ projectId, canEdit }: DegradedTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage6DegradedCharacteristic | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage6DegradedCharacteristic | null>(null)
  const [form, setForm] = useState<DegradedForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])

  const recordsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'degraded'],
    queryFn: () =>
      api.get<Stage6DegradedCharacteristic[]>(
        `/projects/${projectId}/stage6/degraded-characteristics`,
      ),
  })
  const eventsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'events'],
    queryFn: () => api.get<Stage6Event[]>(`/projects/${projectId}/stage6/events`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })

  const records = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])
  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data])
  const functions = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage6'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage6DegradedCharacteristic) => {
    setEditing(record)
    setForm(formFromRecord(record))
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage6DegradedCharacteristic>(
            `/projects/${projectId}/stage6/degraded-characteristics/${editing.id}`,
            body,
          )
        : api.post<Stage6DegradedCharacteristic>(
            `/projects/${projectId}/stage6/degraded-characteristics`,
            body,
          ),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Характеристика обновлена' : 'Характеристика добавлена')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить характеристику'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      api.delete(`/projects/${projectId}/stage6/degraded-characteristics/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Характеристика удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить характеристику')
    },
  })

  const update = <K extends keyof DegradedForm>(key: K, value: DegradedForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.state_code.trim() || !form.function_code) {
      setErrors(['Укажите код состояния z и функцию'])
      return
    }
    saveMutation.mutate({
      state_code: form.state_code.trim(),
      event_codes: form.event_codes,
      function_code: form.function_code,
      remaining_path_set: form.remaining_path_set.trim(),
      range_value: parseOptionalNumber(form.range_value),
      accuracy_value: parseOptionalNumber(form.accuracy_value),
      delay_value: parseOptionalNumber(form.delay_value),
      single_sensor_factor: parseOptionalNumber(form.single_sensor_factor) ?? 1,
      lambda_i: parseOptionalNumber(form.lambda_i),
      lambda_j: parseOptionalNumber(form.lambda_j),
      t_operation: parseOptionalNumber(form.t_operation),
      p_star: parseOptionalNumber(form.p_star),
      double_failure_common_cause: form.double_failure_common_cause,
      is_significant: form.is_significant,
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage6DegradedCharacteristic>[] = [
    { key: 'state', header: 'Состояние z', render: (row) => row.state_code, sortValue: (row) => row.state_code },
    {
      key: 'events',
      header: 'События',
      render: (row) => (row.event_codes.length ? row.event_codes.join(', ') : '–'),
      sortValue: (row) => row.event_codes.join(' '),
    },
    { key: 'function', header: 'Функция', render: (row) => row.function_code, sortValue: (row) => row.function_code },
    {
      key: 'path_set',
      header: 'Сохранившийся набор путей',
      render: (row) => row.remaining_path_set || '–',
      sortValue: (row) => row.remaining_path_set,
    },
    {
      key: 'range',
      header: 'Дальность',
      render: (row) => formatNumber(row.range_value, 2),
      sortValue: (row) => row.range_value,
    },
    {
      key: 'accuracy',
      header: 'Точность',
      render: (row) => formatNumber(row.accuracy_value, 2),
      sortValue: (row) => row.accuracy_value,
    },
    {
      key: 'delay',
      header: 'Задержка',
      render: (row) => formatNumber(row.delay_value, 2),
      sortValue: (row) => row.delay_value,
    },
    {
      key: 'factor',
      header: 'Коэф. одиночного датчика',
      render: (row) => formatNumber(row.single_sensor_factor, 2),
      sortValue: (row) => row.single_sensor_factor,
    },
    {
      key: 'double_failure',
      header: 'Двойной отказ: λ_i · λ_j · T² или общая причина',
      render: (row) => {
        const parts: string[] = []
        if (row.double_failure_prob !== null) {
          parts.push(`λ_i·λ_j·T² = ${row.double_failure_prob.toExponential(3)}`)
        }
        if (row.double_failure_common_cause) parts.push('общая причина')
        return parts.length ? parts.join('; ') : '–'
      },
      sortValue: (row) => row.double_failure_prob ?? 0,
    },
    {
      key: 'significant',
      header: 'Значимый',
      render: (row) => (
        <Badge variant={row.is_significant ? 'destructive' : 'secondary'}>
          {row.is_significant ? 'да' : 'нет'}
        </Badge>
      ),
      sortValue: (row) => (row.is_significant ? 'да' : 'нет'),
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

  const eventOptions = events.map((item) => ({
    value: item.code,
    label: `${item.code} – ${item.name}`,
  }))
  const functionOptions = functions.map((item) => ({
    value: item.code,
    label: `${item.code} – ${item.name}`,
  }))

  if (recordsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Ухудшенные характеристики (форма 6.3)</CardTitle>
          <CardDescription>
            Лучший сохранившийся набор путей, его дальность, точность и задержка. При одном
            датчике вместо двух коэффициент к требуемой дальности равен 1,5. Значимость двойного
            отказа: λ_i · λ_j · T² ≥ p* или общая причина (питание, среда, одна атака).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={records}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по характеристикам…"
            searchValue={(row) =>
              [row.state_code, row.function_code, row.remaining_path_set, row.event_codes.join(' ')].join(' ')
            }
            emptyTitle="Ухудшенные характеристики не заданы"
            emptyDescription="Добавьте ухудшенные характеристики и оцените значимые двойные отказы."
            minWidthClassName="min-w-[1300px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить характеристику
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
              {editing
                ? `Редактирование характеристики ${editing.state_code} / ${editing.function_code}`
                : 'Новая ухудшенная характеристика'}
            </DialogTitle>
            <DialogDescription>
              Форма 6.3. Сервер рассчитывает вероятность двойного отказа и признак значимости.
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
              <FormField label="Состояние z" htmlFor="stage6-degraded-state" required>
                <Input
                  id="stage6-degraded-state"
                  value={form.state_code}
                  onChange={(event) => update('state_code', event.target.value)}
                  placeholder="z1"
                />
              </FormField>
              <FormField label="Функция" htmlFor="stage6-degraded-function" required>
                <Select
                  id="stage6-degraded-function"
                  value={form.function_code}
                  onChange={(event) => update('function_code', event.target.value)}
                >
                  <option value="">– выберите функцию –</option>
                  {functionOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Сохранившийся набор путей" htmlFor="stage6-degraded-path">
                <Input
                  id="stage6-degraded-path"
                  value={form.remaining_path_set}
                  onChange={(event) => update('remaining_path_set', event.target.value)}
                />
              </FormField>
            </div>
            <FormField label="События состояния" htmlFor="stage6-degraded-events">
              <MultiSelect
                options={eventOptions}
                value={form.event_codes}
                onChange={(next) => update('event_codes', next)}
                emptyText="События деградации не заданы"
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Дальность" htmlFor="stage6-degraded-range">
                <Input
                  id="stage6-degraded-range"
                  value={form.range_value}
                  onChange={(event) => update('range_value', event.target.value)}
                />
              </FormField>
              <FormField label="Точность" htmlFor="stage6-degraded-accuracy">
                <Input
                  id="stage6-degraded-accuracy"
                  value={form.accuracy_value}
                  onChange={(event) => update('accuracy_value', event.target.value)}
                />
              </FormField>
              <FormField label="Задержка" htmlFor="stage6-degraded-delay">
                <Input
                  id="stage6-degraded-delay"
                  value={form.delay_value}
                  onChange={(event) => update('delay_value', event.target.value)}
                />
              </FormField>
              <FormField label="Коэффициент одиночного датчика" htmlFor="stage6-degraded-factor">
                <Input
                  id="stage6-degraded-factor"
                  value={form.single_sensor_factor}
                  onChange={(event) => update('single_sensor_factor', event.target.value)}
                />
              </FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="λ_i, 1/ч" htmlFor="stage6-degraded-lambda-i">
                <Input
                  id="stage6-degraded-lambda-i"
                  value={form.lambda_i}
                  onChange={(event) => update('lambda_i', event.target.value)}
                />
              </FormField>
              <FormField label="λ_j, 1/ч" htmlFor="stage6-degraded-lambda-j">
                <Input
                  id="stage6-degraded-lambda-j"
                  value={form.lambda_j}
                  onChange={(event) => update('lambda_j', event.target.value)}
                />
              </FormField>
              <FormField label="Время операции T, ч" htmlFor="stage6-degraded-t">
                <Input
                  id="stage6-degraded-t"
                  value={form.t_operation}
                  onChange={(event) => update('t_operation', event.target.value)}
                />
              </FormField>
              <FormField label="Порог p*" htmlFor="stage6-degraded-pstar" hint="Пусто – значение проекта">
                <Input
                  id="stage6-degraded-pstar"
                  value={form.p_star}
                  onChange={(event) => update('p_star', event.target.value)}
                  placeholder="1e-7"
                />
              </FormField>
            </div>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.double_failure_common_cause}
                  onChange={(event) => update('double_failure_common_cause', event.target.checked)}
                />
                Общая причина (питание, среда, одна атака)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.is_significant}
                  onChange={(event) => update('is_significant', event.target.checked)}
                />
                Значимый (если вероятность не задана)
              </label>
            </div>
            <FormField label="Примечание" htmlFor="stage6-degraded-notes">
              <Textarea
                id="stage6-degraded-notes"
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
                Сохранить характеристику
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
        title="Удалить ухудшенную характеристику?"
        description={
          deleteTarget
            ? `Характеристика ${deleteTarget.state_code} / ${deleteTarget.function_code} будет удалена.`
            : ''
        }
        confirmLabel="Удалить характеристику"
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
