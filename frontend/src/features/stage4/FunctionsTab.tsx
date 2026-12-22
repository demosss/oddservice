import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import type { ExecutorValue, ImplementationStages, Stage4Function, TripPhase } from '@/types'

import {
  EXECUTOR_LABELS,
  EXECUTOR_OPTIONS,
  FUNCTION_MODE_OPTIONS,
  IMPLEMENTATION_STAGE_KEYS,
  IMPLEMENTATION_STAGE_LABELS,
} from './stage4'

interface FunctionsTabProps {
  projectId: number
  canEdit: boolean
  typicalFunctions: string[]
}

interface FunctionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: Stage4Function | null
  phases: TripPhase[]
  functions: Stage4Function[]
  typicalFunctions: string[]
}

const DEFAULT_STAGES: ImplementationStages = {
  obtain: 'А',
  analyze: 'А',
  decide: 'А',
  execute: 'А',
}

function FunctionDialog({
  open,
  onOpenChange,
  projectId,
  initial,
  phases,
  functions,
  typicalFunctions,
}: FunctionDialogProps) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [tasks, setTasks] = useState('')
  const [normCode, setNormCode] = useState('')
  const [isCritical, setIsCritical] = useState(false)
  const [phaseCodes, setPhaseCodes] = useState<string[]>([])
  const [stages, setStages] = useState<ImplementationStages>(DEFAULT_STAGES)
  const [supervision, setSupervision] = useState('')
  const [mode, setMode] = useState('ВЫКЛ')
  const [dependsOn, setDependsOn] = useState<string[]>([])
  const [typicalFunction, setTypicalFunction] = useState('')
  const [notes, setNotes] = useState('')
  const [sortOrder, setSortOrder] = useState('0')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setName(initial.name)
      setTasks(initial.tasks)
      setNormCode(initial.norm_requirement_code ?? '')
      setIsCritical(initial.is_critical)
      setPhaseCodes(initial.phase_codes ?? [])
      setStages({ ...DEFAULT_STAGES, ...initial.implementation_stages })
      setSupervision(initial.supervision)
      setMode(initial.mode)
      setDependsOn(initial.depends_on ?? [])
      setTypicalFunction(initial.typical_function)
      setNotes(initial.notes)
      setSortOrder(String(initial.sort_order))
    } else {
      setName('')
      setTasks('')
      setNormCode('')
      setIsCritical(false)
      setPhaseCodes([])
      setStages(DEFAULT_STAGES)
      setSupervision('')
      setMode('ВЫКЛ')
      setDependsOn([])
      setTypicalFunction('')
      setNotes('')
      setSortOrder('0')
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<Stage4Function>(`/stage4/functions/${initial.id}`, body)
        : api.post<Stage4Function>(`/projects/${projectId}/stage4/functions`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
      toast.success(initial ? `Функция ${saved.code} обновлена` : `Функция ${saved.code} добавлена`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить функцию'
      setErrors([message])
      toast.error(message)
    },
  })

  const toggle = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value]

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim()) {
      setErrors(['Укажите наименование функции'])
      return
    }
    saveMutation.mutate({
      name: name.trim(),
      tasks: tasks.trim(),
      norm_requirement_code: normCode.trim() || null,
      is_critical: isCritical,
      phase_codes: phaseCodes,
      implementation_stages: stages,
      supervision: supervision.trim(),
      mode,
      depends_on: dependsOn,
      typical_function: typicalFunction.trim(),
      notes: notes.trim(),
      sort_order: Number(sortOrder) || 0,
    })
  }

  const dependencyOptions = functions.filter((item) => item.code !== initial?.code)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование функции ${initial.code}` : 'Новая функция'}
          </DialogTitle>
          <DialogDescription>
            Форма 4.1. Функциональная архитектура строится от процессов эксплуатации, а не от
            оборудования. Укажите задачи управления и исполнителей этапов.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>Проверьте форму</AlertTitle>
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
            <FormField label="Наименование функции" htmlFor="function-name" required>
              <Input
                id="function-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Удержание на траектории"
              />
            </FormField>
            <FormField
              label="Типовая функция из профиля"
              htmlFor="function-typical"
              hint="Заполняет наименование по шаблону вида транспорта"
            >
              <Select
                id="function-typical"
                value={typicalFunction}
                onChange={(event) => {
                  const value = event.target.value
                  setTypicalFunction(value)
                  if (value && !name.trim()) setName(value)
                }}
              >
                <option value="">Не выбрана</option>
                {typicalFunctions.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
                {typicalFunction && !typicalFunctions.includes(typicalFunction) ? (
                  <option value={typicalFunction}>{typicalFunction}</option>
                ) : null}
              </Select>
            </FormField>
          </div>

          <FormField label="Функция и задачи управления" htmlFor="function-tasks">
            <Textarea
              id="function-tasks"
              rows={2}
              value={tasks}
              onChange={(event) => setTasks(event.target.value)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Код требования нормы" htmlFor="function-norm">
              <Input
                id="function-norm"
                value={normCode}
                onChange={(event) => setNormCode(event.target.value)}
                placeholder="Тр-001"
              />
            </FormField>
            <FormField label="Надзор" htmlFor="function-supervision">
              <Input
                id="function-supervision"
                value={supervision}
                onChange={(event) => setSupervision(event.target.value)}
              />
            </FormField>
            <FormField label="Режим" htmlFor="function-mode">
              <Select
                id="function-mode"
                value={mode}
                onChange={(event) => setMode(event.target.value)}
              >
                {FUNCTION_MODE_OPTIONS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={isCritical}
                onChange={(event) => setIsCritical(event.target.checked)}
              />
              Критичная функция
            </label>
            <FormField label="Порядок" htmlFor="function-order" className="w-28">
              <Input
                id="function-order"
                type="number"
                min={0}
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)}
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Фазы</p>
            {phases.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Фазы этапа 3 не заданы.
              </p>
            ) : (
              <div className="flex flex-wrap gap-3">
                {phases.map((phase) => (
                  <label key={phase.code} className="inline-flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-input"
                      checked={phaseCodes.includes(phase.code)}
                      onChange={() => setPhaseCodes((previous) => toggle(previous, phase.code))}
                    />
                    {phase.code} – {phase.name}
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Исполнители этапов</p>
            <div className="grid gap-3 sm:grid-cols-4">
              {IMPLEMENTATION_STAGE_KEYS.map((key) => (
                <FormField
                  key={key}
                  label={IMPLEMENTATION_STAGE_LABELS[key]}
                  htmlFor={`function-stage-${key}`}
                >
                  <Select
                    id={`function-stage-${key}`}
                    value={stages[key]}
                    onChange={(event) =>
                      setStages((previous) => ({
                        ...previous,
                        [key]: event.target.value as ExecutorValue,
                      }))
                    }
                  >
                    {EXECUTOR_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {EXECUTOR_LABELS[option]}
                      </option>
                    ))}
                  </Select>
                </FormField>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Зависит от функций</p>
            {dependencyOptions.length === 0 ? (
              <p className="text-sm text-muted-foreground">Других функций пока нет.</p>
            ) : (
              <div className="flex flex-wrap gap-3">
                {dependencyOptions.map((item) => (
                  <label key={item.code} className="inline-flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-input"
                      checked={dependsOn.includes(item.code)}
                      onChange={() => setDependsOn((previous) => toggle(previous, item.code))}
                    />
                    {item.code} – {item.name}
                  </label>
                ))}
              </div>
            )}
          </div>

          <FormField label="Примечания" htmlFor="function-notes">
            <Textarea
              id="function-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saveMutation.isPending}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить функцию
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function FunctionsTab({ projectId, canEdit, typicalFunctions }: FunctionsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage4Function | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage4Function | null>(null)

  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })

  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage4/functions/${id}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Функция удалена')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить функцию')
    },
  })

  const functions = functionsQuery.data ?? []
  const phases = phasesQuery.data ?? []

  const columns: DataTableColumn<Stage4Function>[] = [
    {
      key: 'code',
      header: 'Код',
      render: (row) => <span className="font-mono text-xs">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'name',
      header: 'Функция и задачи управления',
      render: (row) => (
        <div className="space-y-0.5">
          <p className="text-sm font-medium">{row.name}</p>
          {row.tasks ? <p className="text-xs text-muted-foreground">{row.tasks}</p> : null}
          {row.typical_function ? (
            <p className="text-xs text-muted-foreground">Типовая: {row.typical_function}</p>
          ) : null}
        </div>
      ),
      sortValue: (row) => row.name,
    },
    {
      key: 'norm',
      header: 'Требуется нормой',
      render: (row) => row.norm_requirement_code || '–',
      sortValue: (row) => row.norm_requirement_code ?? '',
    },
    {
      key: 'critical',
      header: 'Критичная',
      render: (row) =>
        row.is_critical ? <Badge variant="destructive">Да</Badge> : <Badge variant="muted">Нет</Badge>,
      sortValue: (row) => (row.is_critical ? 1 : 0),
    },
    {
      key: 'phases',
      header: 'Фаза',
      render: (row) => (row.phase_codes.length > 0 ? row.phase_codes.join(', ') : '–'),
      sortValue: (row) => row.phase_codes.join(', '),
    },
    {
      key: 'stages',
      header: 'Исполнители этапов',
      render: (row) => (
        <div className="space-y-0.5 text-xs">
          {IMPLEMENTATION_STAGE_KEYS.map((key) => (
            <p key={key}>
              <span className="text-muted-foreground">{IMPLEMENTATION_STAGE_LABELS[key]}:</span>{' '}
              {row.implementation_stages?.[key] ?? '–'}
            </p>
          ))}
        </div>
      ),
    },
    {
      key: 'supervision',
      header: 'Надзор',
      render: (row) => row.supervision || '–',
    },
    {
      key: 'mode',
      header: 'Режим',
      render: (row) => <Badge variant="outline">{row.mode}</Badge>,
      sortValue: (row) => row.mode,
    },
    {
      key: 'depends',
      header: 'Зависит от функций',
      render: (row) => (row.depends_on.length > 0 ? row.depends_on.join(', ') : '–'),
    },
    {
      key: 'actions',
      header: '',
      render: (row) =>
        canEdit ? (
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Редактировать функцию ${row.code}`}
              onClick={() => {
                setEditing(row)
                setDialogOpen(true)
              }}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Удалить функцию ${row.code}`}
              onClick={() => setDeleteTarget(row)}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        ) : null,
    },
  ]

  return (
    <div className="space-y-4">
      {functionsQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить функции</AlertTitle>
          <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
        </Alert>
      ) : (
        <DataTable
          data={functions}
          columns={columns}
          getRowKey={(row) => row.id}
          searchPlaceholder="Поиск по функциям"
          emptyTitle="Функции не заданы"
          emptyDescription="Добавьте первую функцию формы 4.1."
          minWidthClassName="min-w-[1200px]"
          toolbar={
            canEdit ? (
              <Button
                type="button"
                onClick={() => {
                  setEditing(null)
                  setDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Добавить функцию
              </Button>
            ) : null
          }
        />
      )}

      <FunctionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        initial={editing}
        phases={phases}
        functions={functions}
        typicalFunctions={typicalFunctions}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить функцию?"
        description={
          deleteTarget
            ? `Функция ${deleteTarget.code} «${deleteTarget.name}» и её наборы путей будут удалены.`
            : ''
        }
        confirmLabel="Удалить"
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}
