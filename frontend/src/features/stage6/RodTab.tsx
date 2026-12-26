import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

import { ConditionBuilder } from '@/components/common/ConditionBuilder'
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
import { api, ApiError } from '@/lib/api'
import { formatCondition, type ConditionParameter } from '@/lib/conditions'
import type {
  Classification,
  ClassificationDetail,
  ConditionExpression,
  Stage4Function,
  Stage6Event,
  Stage6RodAssessment,
  Stage6RodCheck,
  TripPhase,
} from '@/types'

import { MultiSelect } from './MultiSelect'
import {
  BOUNDARY_CLASS_OPTIONS,
  MODE_OPTIONS,
  parseOptionalNumber,
  REACTION_LABELS,
  REACTION_OPTIONS,
} from './stage6'

interface RodTabProps {
  projectId: number
  canEdit: boolean
}

interface RodForm {
  state_code: string
  event_codes: string[]
  function_code: string
  phase_code: string
  recalculated_threshold: string
  rule_expression: ConditionExpression | null
  mode: string
  ooa_in_rod: boolean
  boundary_class: string
  strategy: string
  rod_empty: boolean
  reaction: string
  required_fallback: string
  functioning_functions: string[]
  requirement_ref: string
  notes: string
}

function emptyForm(): RodForm {
  return {
    state_code: '',
    event_codes: [],
    function_code: '',
    phase_code: '',
    recalculated_threshold: '',
    rule_expression: null,
    mode: 'КУ',
    ooa_in_rod: false,
    boundary_class: '',
    strategy: '',
    rod_empty: false,
    reaction: 'continue_rod',
    required_fallback: '',
    functioning_functions: [],
    requirement_ref: '',
    notes: '',
  }
}

function formFromRecord(record: Stage6RodAssessment): RodForm {
  return {
    state_code: record.state_code,
    event_codes: record.event_codes,
    function_code: record.function_code,
    phase_code: record.phase_code,
    recalculated_threshold:
      record.recalculated_threshold === null ? '' : String(record.recalculated_threshold),
    rule_expression: record.rule_expression,
    mode: record.mode,
    ooa_in_rod: record.ooa_in_rod,
    boundary_class: record.boundary_class,
    strategy: record.strategy,
    rod_empty: record.rod_empty,
    reaction: record.reaction,
    required_fallback: record.required_fallback,
    functioning_functions: record.functioning_functions,
    requirement_ref: record.requirement_ref,
    notes: record.notes,
  }
}

export function RodTab({ projectId, canEdit }: RodTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage6RodAssessment | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage6RodAssessment | null>(null)
  const [form, setForm] = useState<RodForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])
  const [checkResult, setCheckResult] = useState<Stage6RodCheck | null>(null)

  const rodsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'rod-assessments'],
    queryFn: () => api.get<Stage6RodAssessment[]>(`/projects/${projectId}/stage6/rod-assessments`),
  })
  const eventsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'events'],
    queryFn: () => api.get<Stage6Event[]>(`/projects/${projectId}/stage6/events`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })
  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })
  const activeClassification = useMemo(() => {
    const items = [...(classificationsQuery.data ?? [])].sort(
      (first, second) =>
        second.updated_at.localeCompare(first.updated_at) || second.id - first.id,
    )
    return items[0] ?? null
  }, [classificationsQuery.data])
  const classificationDetailQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'classification', activeClassification?.id],
    queryFn: () => api.get<ClassificationDetail>(`/classifications/${activeClassification?.id}`),
    enabled: Boolean(activeClassification),
  })

  const rods = useMemo(() => rodsQuery.data ?? [], [rodsQuery.data])
  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data])
  const functions = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])
  const phases = useMemo(() => phasesQuery.data ?? [], [phasesQuery.data])
  const parameters = useMemo<ConditionParameter[]>(
    () => classificationDetailQuery.data?.parameters ?? [],
    [classificationDetailQuery.data],
  )

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage6'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage6RodAssessment) => {
    setEditing(record)
    setForm(formFromRecord(record))
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage6RodAssessment>(
            `/projects/${projectId}/stage6/rod-assessments/${editing.id}`,
            body,
          )
        : api.post<Stage6RodAssessment>(
            `/projects/${projectId}/stage6/rod-assessments`,
            body,
          ),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Оценка СОЭП обновлена' : 'Оценка СОЭП добавлена')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить оценку СОЭП'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      api.delete(`/projects/${projectId}/stage6/rod-assessments/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Оценка СОЭП удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить оценку СОЭП')
    },
  })

  const checkMutation = useMutation({
    mutationFn: () => api.post<Stage6RodCheck>(`/projects/${projectId}/stage6/rod-assessments/check`),
    onSuccess: (result) => {
      setCheckResult(result)
      invalidate()
      toast.success(
        result.monotonicity_ok && result.composition_ok
          ? 'Монотонность и композиция СОЭП выполнены'
          : 'Проверка выявила нарушения СОЭП',
      )
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось выполнить проверку СОЭП')
    },
  })

  const update = <K extends keyof RodForm>(key: K, value: RodForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.state_code.trim() || !form.function_code || !form.phase_code) {
      setErrors(['Укажите состояние z, функцию и фазу'])
      return
    }
    saveMutation.mutate({
      state_code: form.state_code.trim(),
      event_codes: form.event_codes,
      function_code: form.function_code,
      phase_code: form.phase_code,
      recalculated_threshold: parseOptionalNumber(form.recalculated_threshold),
      rule_expression: form.rule_expression,
      mode: form.mode,
      ooa_in_rod: form.ooa_in_rod,
      boundary_class: form.boundary_class,
      strategy: form.strategy.trim(),
      rod_empty: form.rod_empty,
      reaction: form.reaction,
      required_fallback: form.required_fallback.trim(),
      functioning_functions: form.functioning_functions,
      requirement_ref: form.requirement_ref.trim(),
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage6RodAssessment>[] = [
    { key: 'state', header: 'Состояние z', render: (row) => row.state_code, sortValue: (row) => row.state_code },
    {
      key: 'events',
      header: 'События',
      render: (row) => (row.event_codes.length ? row.event_codes.join(', ') : '–'),
      sortValue: (row) => row.event_codes.join(' '),
    },
    {
      key: 'cell',
      header: 'Функция × фаза',
      render: (row) => `${row.function_code} × ${row.phase_code}`,
      sortValue: (row) => `${row.function_code} ${row.phase_code}`,
    },
    {
      key: 'threshold',
      header: 'Пересчитанный порог',
      render: (row) => (row.recalculated_threshold === null ? '–' : row.recalculated_threshold),
      sortValue: (row) => row.recalculated_threshold,
    },
    {
      key: 'rule',
      header: 'Правило сужения (утверждение ОЭП)',
      render: (row) =>
        row.rule_expression ? formatCondition(row.rule_expression, parameters) : '–',
      sortValue: (row) => (row.rule_expression ? formatCondition(row.rule_expression, parameters) : ''),
    },
    { key: 'mode', header: 'Режим', render: (row) => row.mode, sortValue: (row) => row.mode },
    {
      key: 'ooa',
      header: 'ООА в СОЭП',
      render: (row) => (
        <Badge variant={row.ooa_in_rod ? 'default' : 'secondary'}>
          {row.ooa_in_rod ? 'да' : 'нет'}
        </Badge>
      ),
      sortValue: (row) => (row.ooa_in_rod ? 'да' : 'нет'),
    },
    {
      key: 'class',
      header: 'Класс',
      render: (row) => row.boundary_class || '–',
      sortValue: (row) => row.boundary_class,
    },
    { key: 'strategy', header: 'Стратегия удержания', render: (row) => row.strategy || '–', sortValue: (row) => row.strategy },
    {
      key: 'empty',
      header: 'СОЭП пуста',
      render: (row) => (
        <Badge variant={row.rod_empty ? 'destructive' : 'secondary'}>
          {row.rod_empty ? 'да' : 'нет'}
        </Badge>
      ),
      sortValue: (row) => (row.rod_empty ? 'да' : 'нет'),
    },
    {
      key: 'reaction',
      header: 'Реакция',
      render: (row) => REACTION_LABELS[row.reaction] ?? row.reaction_label ?? row.reaction,
      sortValue: (row) => row.reaction,
    },
    {
      key: 'fallback',
      header: 'Требуемое резервное состояние',
      render: (row) => row.required_fallback || '–',
      sortValue: (row) => row.required_fallback,
    },
    {
      key: 'requirement',
      header: 'Требование (этап 4 или 7)',
      render: (row) => row.requirement_ref || '–',
      sortValue: (row) => row.requirement_ref,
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
  const phaseOptions = phases.map((item) => ({
    value: item.code,
    label: `${item.code} – ${item.name}`,
  }))

  if (rodsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Правила сужения и СОЭП (формы 6.4 и 6.5)</CardTitle>
          <CardDescription>
            СОЭП(z) = пересчитанная ОЭП(z) ∩ правила сужения(z). Проверка 6.4а: монотонность
            СОЭП(z′) ⊆ СОЭП(z) при z′ ⊇ z и композиция СОЭП(двойного) ⊆ СОЭП(первого) ∩
            СОЭП(второго).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => checkMutation.mutate()}
              disabled={checkMutation.isPending}
            >
              {checkMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="mr-2 h-4 w-4" />
              )}
              Проверить монотонность и композицию
            </Button>
            {checkResult ? (
              <>
                <Badge variant={checkResult.monotonicity_ok ? 'default' : 'destructive'}>
                  Монотонность: {checkResult.monotonicity_ok ? 'выполнена' : 'нарушена'}
                </Badge>
                <Badge variant={checkResult.composition_ok ? 'default' : 'destructive'}>
                  Композиция: {checkResult.composition_ok ? 'выполнена' : 'нарушена'}
                </Badge>
              </>
            ) : null}
          </div>
          {checkResult && checkResult.violations.length > 0 ? (
            <Alert variant="destructive" data-testid="rod-violations">
              <AlertTitle>Нарушения согласованности СОЭП</AlertTitle>
              <AlertDescription>
                <ul className="list-inside list-disc space-y-1">
                  {checkResult.violations.map((violation, index) => (
                    <li key={index}>{violation.message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          {checkResult && checkResult.violations.length === 0 ? (
            <Alert data-testid="rod-check-ok">
              <AlertTitle>Проверка выполнена</AlertTitle>
              <AlertDescription>
                Состояний: {checkResult.states_count}. Проверено пар монотонности:{' '}
                {checkResult.checked_monotonicity_pairs}, состояний композиции:{' '}
                {checkResult.checked_composition_states}. Нарушений нет.
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Таблица СОЭП и реакций</CardTitle>
          <CardDescription>
            Для каждого состояния z и клетки «функция × фаза» задаются порог, правило сужения,
            режим, допустимость ОА, реакция и требуемое резервное состояние.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={rods}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по СОЭП…"
            searchValue={(row) =>
              [row.state_code, row.function_code, row.phase_code, row.mode, row.required_fallback].join(' ')
            }
            emptyTitle="Оценки СОЭП не заданы"
            emptyDescription="Добавьте правила сужения и пересчитанные пороги для состояний деградации."
            minWidthClassName="min-w-[1500px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить оценку СОЭП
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
                ? `Редактирование СОЭП ${editing.state_code} / ${editing.function_code} × ${editing.phase_code}`
                : 'Новая оценка СОЭП'}
            </DialogTitle>
            <DialogDescription>
              Формы 6.4 и 6.5. Правило сужения записывается как обычное утверждение ОЭП с
              параметром, классом и стратегией удержания.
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
              <FormField label="Состояние z" htmlFor="stage6-rod-state" required>
                <Input
                  id="stage6-rod-state"
                  value={form.state_code}
                  onChange={(event) => update('state_code', event.target.value)}
                  placeholder="z1"
                />
              </FormField>
              <FormField label="Функция" htmlFor="stage6-rod-function" required>
                <Select
                  id="stage6-rod-function"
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
              <FormField label="Фаза" htmlFor="stage6-rod-phase" required>
                <Select
                  id="stage6-rod-phase"
                  value={form.phase_code}
                  onChange={(event) => update('phase_code', event.target.value)}
                >
                  <option value="">– выберите фазу –</option>
                  {phaseOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="События состояния" htmlFor="stage6-rod-events">
              <MultiSelect
                options={eventOptions}
                value={form.event_codes}
                onChange={(next) => update('event_codes', next)}
                emptyText="События деградации не заданы"
              />
            </FormField>
            <FormField label="Правило сужения (утверждение ОЭП)" htmlFor="stage6-rod-rule">
              <ConditionBuilder
                value={form.rule_expression}
                onChange={(next) => update('rule_expression', next)}
                parameters={parameters}
                disabled={!canEdit}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Пересчитанный порог" htmlFor="stage6-rod-threshold">
                <Input
                  id="stage6-rod-threshold"
                  value={form.recalculated_threshold}
                  onChange={(event) => update('recalculated_threshold', event.target.value)}
                />
              </FormField>
              <FormField label="Режим" htmlFor="stage6-rod-mode">
                <Select
                  id="stage6-rod-mode"
                  value={form.mode}
                  onChange={(event) => update('mode', event.target.value)}
                >
                  {MODE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Класс границы" htmlFor="stage6-rod-class">
                <Select
                  id="stage6-rod-class"
                  value={form.boundary_class}
                  onChange={(event) => update('boundary_class', event.target.value)}
                >
                  <option value="">– не задан –</option>
                  {BOUNDARY_CLASS_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Стратегия удержания" htmlFor="stage6-rod-strategy">
                <Input
                  id="stage6-rod-strategy"
                  value={form.strategy}
                  onChange={(event) => update('strategy', event.target.value)}
                  placeholder="I, IV"
                />
              </FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Реакция" htmlFor="stage6-rod-reaction">
                <Select
                  id="stage6-rod-reaction"
                  value={form.reaction}
                  onChange={(event) => update('reaction', event.target.value)}
                >
                  {REACTION_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {REACTION_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Требуемое резервное состояние" htmlFor="stage6-rod-fallback">
                <Input
                  id="stage6-rod-fallback"
                  value={form.required_fallback}
                  onChange={(event) => update('required_fallback', event.target.value)}
                />
              </FormField>
            </div>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.ooa_in_rod}
                  onChange={(event) => update('ooa_in_rod', event.target.checked)}
                />
                ООА в СОЭП
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.rod_empty}
                  onChange={(event) => update('rod_empty', event.target.checked)}
                />
                СОЭП пуста
              </label>
            </div>
            <FormField label="Исправные функции" htmlFor="stage6-rod-functioning">
              <MultiSelect
                options={functionOptions}
                value={form.functioning_functions}
                onChange={(next) => update('functioning_functions', next)}
                emptyText="Функции этапа 4 не заданы"
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Требование (этап 4 или 7)" htmlFor="stage6-rod-requirement">
                <Input
                  id="stage6-rod-requirement"
                  value={form.requirement_ref}
                  onChange={(event) => update('requirement_ref', event.target.value)}
                />
              </FormField>
              <FormField label="Примечание" htmlFor="stage6-rod-notes">
                <Input
                  id="stage6-rod-notes"
                  value={form.notes}
                  onChange={(event) => update('notes', event.target.value)}
                />
              </FormField>
            </div>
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
                Сохранить оценку СОЭП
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
        title="Удалить оценку СОЭП?"
        description={
          deleteTarget
            ? `Оценка ${deleteTarget.state_code} / ${deleteTarget.function_code} × ${deleteTarget.phase_code} будет удалена.`
            : ''
        }
        confirmLabel="Удалить оценку"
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
