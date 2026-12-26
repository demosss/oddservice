import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Plus, XCircle } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { MultiSelect } from '@/features/stage6/MultiSelect'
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
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage7CommCheck, Stage7Requirement, TripPhase } from '@/types'

import {
  COMM_LEVELS,
  COMM_LEVEL_LABELS,
  REQUIREMENT_GROUPS,
  REQUIREMENT_GROUP_LABELS,
} from './stage7'

interface RequirementsTabProps {
  projectId: number
  canEdit: boolean
}

interface RequirementForm {
  group: string
  requirement: string
  justification: string
  comm_quality_level: string
  allowed_phases: string[]
  alternative: string
  notes: string
}

const EMPTY_FORM: RequirementForm = {
  group: 'control_center',
  requirement: '',
  justification: '',
  comm_quality_level: '',
  allowed_phases: [],
  alternative: '',
  notes: '',
}

const SOURCE_LABELS: Record<string, string> = {
  requirements: 'требования группы «Связь»',
  rod_assessments: 'СОЭП этапа 6',
}

export function RequirementsTab({ projectId, canEdit }: RequirementsTabProps) {
  const queryClient = useQueryClient()
  const [groupFilter, setGroupFilter] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage7Requirement | null>(null)
  const [form, setForm] = useState<RequirementForm>(EMPTY_FORM)
  const [errors, setErrors] = useState<string[]>([])
  const [deleteTarget, setDeleteTarget] = useState<Stage7Requirement | null>(null)

  const requirementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'requirements'],
    queryFn: () => api.get<Stage7Requirement[]>(`/projects/${projectId}/stage7/requirements`),
  })
  const checkQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'comm-check'],
    queryFn: () => api.get<Stage7CommCheck>(`/projects/${projectId}/stage7/comm-check`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })
  const requirements = useMemo(() => requirementsQuery.data ?? [], [requirementsQuery.data])
  const phases = useMemo(() => phasesQuery.data ?? [], [phasesQuery.data])
  const visible = groupFilter
    ? requirements.filter((item) => item.group === groupFilter)
    : requirements
  const phaseOptions = phases.map((phase) => ({
    value: phase.code,
    label: `${phase.code} ${phase.name}`,
  }))

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage7Requirement>(
            `/projects/${projectId}/stage7/requirements/${editing.id}`,
            body,
          )
        : api.post<Stage7Requirement>(`/projects/${projectId}/stage7/requirements`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Требование обновлено' : 'Требование добавлено')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить требование'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage7/requirements/${id}`),
    onSuccess: () => {
      invalidate()
      setDeleteTarget(null)
      toast.success('Требование удалено')
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить требование')
    },
  })

  const openCreate = (preset?: Partial<RequirementForm>) => {
    setEditing(null)
    setForm({ ...EMPTY_FORM, ...preset })
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage7Requirement) => {
    setEditing(record)
    setForm({
      group: record.group,
      requirement: record.requirement,
      justification: record.justification,
      comm_quality_level:
        record.comm_quality_level === null ? '' : String(record.comm_quality_level),
      allowed_phases: record.allowed_phases,
      alternative: record.alternative,
      notes: record.notes,
    })
    setErrors([])
    setDialogOpen(true)
  }

  const patch = (changes: Partial<RequirementForm>) =>
    setForm((current) => ({ ...current, ...changes }))

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const problems: string[] = []
    if (!form.requirement.trim()) problems.push('Сформулируйте требование')
    if (!form.justification.trim()) {
      problems.push('Укажите обоснование: нагрузка, эксперимент, автомат или требование канала')
    }
    if (form.group === 'communication' && !form.comm_quality_level) {
      problems.push('Для группы «Связь» выберите уровень качества связи')
    }
    if (problems.length > 0) {
      setErrors(problems)
      return
    }
    const isComm = form.group === 'communication'
    saveMutation.mutate({
      group: form.group,
      requirement: form.requirement.trim(),
      justification: form.justification.trim(),
      comm_quality_level: isComm ? Number(form.comm_quality_level) : null,
      allowed_phases: isComm ? form.allowed_phases : [],
      alternative: isComm ? form.alternative.trim() : '',
      notes: form.notes.trim(),
    })
  }

  const columns: DataTableColumn<Stage7Requirement>[] = [
    { key: 'number', header: '№', render: (row) => row.number, sortValue: (row) => row.number },
    {
      key: 'group',
      header: 'Группа',
      render: (row) => row.group_label,
      sortValue: (row) => row.group_label,
    },
    { key: 'requirement', header: 'Требование', render: (row) => row.requirement },
    { key: 'justification', header: 'Обоснование', render: (row) => row.justification },
    {
      key: 'level',
      header: 'Уровень качества связи',
      render: (row) => row.comm_quality_level ?? '–',
      sortValue: (row) => row.comm_quality_level,
    },
    {
      key: 'phases',
      header: 'Допустимые фазы',
      render: (row) => (row.allowed_phases.length > 0 ? row.allowed_phases.join(', ') : '–'),
    },
    { key: 'alternative', header: 'Альтернатива', render: (row) => row.alternative || '–' },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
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

  if (requirementsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const check = checkQuery.data

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Требования к центру управления, ЧМИ и связи (форма 7.9)</h2>
        <p className="text-sm text-muted-foreground">
          Нагрузка оператора и правило не более одного транспортного средства в режиме полного
          внимания, оповещение, ВВО, причина запроса, выбранное резервное состояние, агрегация
          статуса «индикаторы → функции → группы → система». Ухудшение связи сужает ПУЭ, а не
          вызывает немедленную остановку.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Правила сужения ПУЭ по уровням качества связи</CardTitle>
          <CardDescription>
            Для каждого из трёх уровней должны быть заданы допустимые фазы или альтернатива
            (персонал на борту, ожидание в резервном состоянии). Критерий К8.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {check ? (
            <div className="grid gap-3 md:grid-cols-3" data-testid="comm-check">
              {check.levels.map((level) => (
                <div key={level.level} className="rounded-md border p-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium">{COMM_LEVEL_LABELS[level.level] ?? level.label}</p>
                    {level.has_rule ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" aria-label="Правило задано" />
                    ) : (
                      <XCircle className="h-4 w-4 shrink-0 text-destructive" aria-label="Правила нет" />
                    )}
                  </div>
                  {level.has_rule ? (
                    <>
                      <p className="mt-1 text-muted-foreground">
                        Источник: {level.source ? SOURCE_LABELS[level.source] : '–'}
                      </p>
                      <p className="text-muted-foreground">
                        Допустимые фазы:{' '}
                        {level.allowed_phases.length > 0 ? level.allowed_phases.join(', ') : '–'}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-destructive">Правило сужения не задано</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <Skeleton className="h-20 w-full" />
          )}
          {check && !check.ok ? (
            <Alert variant="destructive">
              <AlertDescription>
                <ul className="list-inside list-disc">
                  {check.messages.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Требования (форма 7.9)</CardTitle>
          <CardDescription>
            У каждого требования есть обоснование, связанное с нагрузкой, экспериментом, автоматом
            или требованием канала.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <FormField label="Группа" htmlFor="requirements-group-filter">
              <Select
                id="requirements-group-filter"
                value={groupFilter}
                onChange={(event) => setGroupFilter(event.target.value)}
              >
                <option value="">Все группы</option>
                {REQUIREMENT_GROUPS.map((group) => (
                  <option key={group} value={group}>
                    {REQUIREMENT_GROUP_LABELS[group]}
                  </option>
                ))}
              </Select>
            </FormField>
            <Badge variant="secondary">Требований: {visible.length}</Badge>
          </div>
          <DataTable
            data={visible}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по требованиям…"
            searchValue={(row) =>
              [row.group_label, row.requirement, row.justification, row.alternative].join(' ')
            }
            emptyTitle="Требования не заданы"
            emptyDescription="Добавьте требования центра управления, ЧМИ и связи."
            minWidthClassName="min-w-[1100px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={() => openCreate()}>
                  <Plus className="h-4 w-4" />
                  Добавить требование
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
              {editing ? `Требование № ${editing.number}` : 'Новое требование'}
            </DialogTitle>
            <DialogDescription>
              Форма 7.9. Для группы «Связь» укажите уровень качества, допустимые фазы и альтернативу.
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
            <FormField label="Группа" htmlFor="requirement-group" required>
              <Select
                id="requirement-group"
                value={form.group}
                onChange={(event) => patch({ group: event.target.value })}
              >
                {REQUIREMENT_GROUPS.map((group) => (
                  <option key={group} value={group}>
                    {REQUIREMENT_GROUP_LABELS[group]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Требование" htmlFor="requirement-text" required>
              <Textarea
                id="requirement-text"
                rows={3}
                value={form.requirement}
                onChange={(event) => patch({ requirement: event.target.value })}
              />
            </FormField>
            <FormField label="Обоснование" htmlFor="requirement-justification" required>
              <Textarea
                id="requirement-justification"
                rows={2}
                value={form.justification}
                onChange={(event) => patch({ justification: event.target.value })}
              />
            </FormField>
            {form.group === 'communication' ? (
              <>
                <FormField label="Уровень качества связи" htmlFor="requirement-level" required>
                  <Select
                    id="requirement-level"
                    value={form.comm_quality_level}
                    onChange={(event) => patch({ comm_quality_level: event.target.value })}
                  >
                    <option value="">– выберите уровень –</option>
                    {COMM_LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {COMM_LEVEL_LABELS[level]}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Допустимые фазы" htmlFor="requirement-phases">
                  <MultiSelect
                    options={phaseOptions}
                    value={form.allowed_phases}
                    onChange={(next) => patch({ allowed_phases: next })}
                    emptyText="Фазы этапа 3 не заданы"
                  />
                </FormField>
                <FormField
                  label="Альтернатива (персонал на борту, ожидание в резервном состоянии)"
                  htmlFor="requirement-alternative"
                >
                  <Textarea
                    id="requirement-alternative"
                    rows={2}
                    value={form.alternative}
                    onChange={(event) => patch({ alternative: event.target.value })}
                  />
                </FormField>
              </>
            ) : null}
            <FormField label="Примечание" htmlFor="requirement-notes">
              <Textarea
                id="requirement-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => patch({ notes: event.target.value })}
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
                Сохранить требование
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
        title="Удалить требование?"
        description={deleteTarget ? `№ ${deleteTarget.number}: ${deleteTarget.requirement}` : ''}
        confirmLabel="Удалить"
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await deleteMutation.mutateAsync(deleteTarget.id)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
