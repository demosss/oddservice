import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, ShieldCheck } from 'lucide-react'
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
import { MultiSelect } from '@/features/stage6/MultiSelect'
import type {
  Stage4Function,
  Stage7FallbackCheck,
  Stage7FallbackState,
  TripPhase,
} from '@/types'

import { LEVEL_LABELS, LEVEL_OPTIONS, formatWhole, parseOptionalNumber } from './stage7'

interface FallbackTabProps {
  projectId: number
  canEdit: boolean
}

interface FallbackForm {
  code: string
  name: string
  level: string
  phase_codes: string[]
  required_functions: string[]
  time_to_reach_sec: string
  hold_time_sec: string
  next_on_expiry: string
  independent_functions_ok: boolean
  notes: string
}

function emptyForm(): FallbackForm {
  return {
    code: '',
    name: '',
    level: 'mrc',
    phase_codes: [],
    required_functions: [],
    time_to_reach_sec: '',
    hold_time_sec: '',
    next_on_expiry: '',
    independent_functions_ok: true,
    notes: '',
  }
}

export function FallbackTab({ projectId, canEdit }: FallbackTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage7FallbackState | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage7FallbackState | null>(null)
  const [form, setForm] = useState<FallbackForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])

  const statesQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'fallback-states'],
    queryFn: () => api.get<Stage7FallbackState[]>(`/projects/${projectId}/stage7/fallback-states`),
  })
  const checkQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'fallback-check'],
    queryFn: () => api.get<Stage7FallbackCheck>(`/projects/${projectId}/stage7/fallback-states/check`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })

  const states = useMemo(() => statesQuery.data ?? [], [statesQuery.data])
  const check = checkQuery.data
  const phases = useMemo(() => phasesQuery.data ?? [], [phasesQuery.data])
  const functions = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage7FallbackState>(
            `/projects/${projectId}/stage7/fallback-states/${editing.id}`,
            body,
          )
        : api.post<Stage7FallbackState>(`/projects/${projectId}/stage7/fallback-states`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Резервное состояние обновлено' : 'Резервное состояние создано')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить состояние'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      api.delete(`/projects/${projectId}/stage7/fallback-states/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Резервное состояние удалено')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить состояние')
    },
  })

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (state: Stage7FallbackState) => {
    setEditing(state)
    setForm({
      code: state.code,
      name: state.name,
      level: state.level,
      phase_codes: state.phase_codes,
      required_functions: state.required_functions,
      time_to_reach_sec: state.time_to_reach_sec === null ? '' : String(state.time_to_reach_sec),
      hold_time_sec: state.hold_time_sec === null ? '' : String(state.hold_time_sec),
      next_on_expiry: state.next_on_expiry,
      independent_functions_ok: state.independent_functions_ok,
      notes: state.notes,
    })
    setErrors([])
    setDialogOpen(true)
  }

  const updateForm = <K extends keyof FallbackForm>(key: K, value: FallbackForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.name.trim()) {
      setErrors(['Укажите наименование резервного состояния'])
      return
    }
    saveMutation.mutate({
      code: form.code.trim() || null,
      name: form.name.trim(),
      level: form.level,
      phase_codes: form.phase_codes,
      required_functions: form.required_functions,
      time_to_reach_sec: parseOptionalNumber(form.time_to_reach_sec),
      hold_time_sec: parseOptionalNumber(form.hold_time_sec),
      next_on_expiry: form.next_on_expiry,
      independent_functions_ok: form.independent_functions_ok,
      notes: form.notes,
    })
  }

  const levelBadge = (level: string) =>
    level === 'emergency' ? (
      <Badge className="border-transparent bg-red-100 text-red-800 hover:bg-red-100">
        {LEVEL_LABELS.emergency}
      </Badge>
    ) : (
      <Badge className="border-transparent bg-blue-100 text-blue-800 hover:bg-blue-100">
        {LEVEL_LABELS.mrc}
      </Badge>
    )

  const columns: DataTableColumn<Stage7FallbackState>[] = [
    { key: 'code', header: 'Код', render: (row) => row.code, sortValue: (row) => row.code },
    { key: 'name', header: 'Резервное состояние', render: (row) => row.name, sortValue: (row) => row.name },
    {
      key: 'level',
      header: 'Уровень',
      render: (row) => levelBadge(row.level),
      sortValue: (row) => row.level,
    },
    {
      key: 'phases',
      header: 'Применимо на фазах',
      render: (row) => (row.phase_codes.length ? row.phase_codes.join(', ') : '–'),
      sortValue: (row) => row.phase_codes.join(' '),
    },
    {
      key: 'functions',
      header: 'Требуемые функции',
      render: (row) => (row.required_functions.length ? row.required_functions.join(', ') : '–'),
      sortValue: (row) => row.required_functions.join(' '),
    },
    {
      key: 'reach',
      header: 'Время достижения, с',
      render: (row) => formatWhole(row.time_to_reach_sec),
      sortValue: (row) => row.time_to_reach_sec,
    },
    {
      key: 'hold',
      header: 'Время удержания, с',
      render: (row) => formatWhole(row.hold_time_sec),
      sortValue: (row) => row.hold_time_sec,
    },
    {
      key: 'next',
      header: 'Переход при истечении удержания',
      render: (row) => row.next_on_expiry || '–',
      sortValue: (row) => row.next_on_expiry,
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

  const phaseOptions = phases.map((item) => ({ value: item.code, label: `${item.code} – ${item.name}` }))
  const functionOptions = functions.map((item) => ({
    value: item.code,
    label: `${item.code} – ${item.name}`,
  }))

  if (statesQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Проверка каталога РС (шаг 7.3)</CardTitle>
              <CardDescription>
                На каждой фазе должны быть СМР и АСт, АСт опирается на другие функции, чем СМР,
                предусмотрен переход СМР → АСт и учтены события этапа 6.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => checkQuery.refetch()}
              disabled={checkQuery.isFetching}
            >
              {checkQuery.isFetching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Проверить каталог
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {check ? (
            <>
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge variant="secondary">Состояний: {check.states_count}</Badge>
                <Badge
                  variant={check.ok ? 'default' : 'destructive'}
                  data-testid="fallback-check-status"
                >
                  {check.ok ? 'Каталог корректен' : 'Есть нарушения'}
                </Badge>
              </div>
              {check.phases.length > 0 ? (
                <ul className="space-y-1 text-sm">
                  {check.phases.map((phase) => (
                    <li key={phase.phase_code} className="rounded-md border px-3 py-2">
                      <span className="font-medium">{phase.phase_code}:</span> СМР –{' '}
                      {phase.has_mrc ? phase.mrc_codes.join(', ') : 'нет'}; АСт –{' '}
                      {phase.has_emergency ? phase.emergency_codes.join(', ') : 'нет'};
                      независимость функций – {phase.independent_functions_ok ? 'да' : 'нет'}
                    </li>
                  ))}
                </ul>
              ) : (
                <Alert>
                  <AlertDescription>
                    Фазы этапа 3 не заданы. Заполните раздел «Фазы и параметры» этапа 3.
                  </AlertDescription>
                </Alert>
              )}
              {check.violations.length > 0 ? (
                <Alert variant="destructive">
                  <AlertTitle>Нарушения каталога резервных состояний</AlertTitle>
                  <AlertDescription>
                    <ul className="list-inside list-disc space-y-0.5">
                      {check.violations.map((item, index) => (
                        <li key={`${item.type}-${index}`}>{item.message}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}
            </>
          ) : (
            <Skeleton className="h-16 w-full" />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Каталог резервных состояний (форма 7.3)</CardTitle>
          <CardDescription>
            СМР и аварийные стоянки: фазы применимости, требуемые функции, время достижения и
            удержания, переход при истечении удержания.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={states}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по резервным состояниям…"
            searchValue={(row) =>
              [row.code, row.name, row.phase_codes.join(' '), row.required_functions.join(' ')].join(' ')
            }
            emptyTitle="Резервные состояния не заданы"
            emptyDescription="Добавьте СМР и аварийное состояние для каждой фазы."
            minWidthClassName="min-w-[1200px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить состояние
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
              {editing ? `Редактирование ${editing.code}` : 'Новое резервное состояние'}
            </DialogTitle>
            <DialogDescription>
              Форма 7.3. Код формируется автоматически в формате РС-N, если не задан.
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
              <FormField label="Код" htmlFor="stage7-fallback-code" hint="Пусто – автоматически РС-N">
                <Input
                  id="stage7-fallback-code"
                  value={form.code}
                  onChange={(event) => updateForm('code', event.target.value)}
                />
              </FormField>
              <FormField label="Уровень" htmlFor="stage7-fallback-level" required>
                <Select
                  id="stage7-fallback-level"
                  value={form.level}
                  onChange={(event) => updateForm('level', event.target.value)}
                >
                  {LEVEL_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {LEVEL_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Наименование" htmlFor="stage7-fallback-name" required>
              <Input
                id="stage7-fallback-name"
                value={form.name}
                onChange={(event) => updateForm('name', event.target.value)}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Применимо на фазах" htmlFor="stage7-fallback-phases">
                <MultiSelect
                  options={phaseOptions}
                  value={form.phase_codes}
                  onChange={(next) => updateForm('phase_codes', next)}
                  emptyText="Фазы этапа 3 не заданы"
                />
              </FormField>
              <FormField label="Требуемые функции" htmlFor="stage7-fallback-functions">
                <MultiSelect
                  options={functionOptions}
                  value={form.required_functions}
                  onChange={(next) => updateForm('required_functions', next)}
                  emptyText="Функции этапа 4 не заданы"
                />
              </FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Время достижения, с" htmlFor="stage7-fallback-reach">
                <Input
                  id="stage7-fallback-reach"
                  inputMode="decimal"
                  value={form.time_to_reach_sec}
                  onChange={(event) => updateForm('time_to_reach_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Время удержания, с" htmlFor="stage7-fallback-hold">
                <Input
                  id="stage7-fallback-hold"
                  inputMode="decimal"
                  value={form.hold_time_sec}
                  onChange={(event) => updateForm('hold_time_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Переход при истечении удержания" htmlFor="stage7-fallback-next">
                <Input
                  id="stage7-fallback-next"
                  value={form.next_on_expiry}
                  onChange={(event) => updateForm('next_on_expiry', event.target.value)}
                  placeholder="РС-3"
                />
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.independent_functions_ok}
                onChange={(event) => updateForm('independent_functions_ok', event.target.checked)}
              />
              Функции достижения и удержания независимы
            </label>
            <FormField label="Примечание" htmlFor="stage7-fallback-notes">
              <Textarea
                id="stage7-fallback-notes"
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
                Сохранить состояние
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
        title="Удалить резервное состояние?"
        description={
          deleteTarget ? `${deleteTarget.code} «${deleteTarget.name}» будет удалено.` : ''
        }
        confirmLabel="Удалить состояние"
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
