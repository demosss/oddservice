import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage9CellStatus, Stage9ScenarioFamily } from '@/types'

import {
  CELL_STATUS_LABELS,
  CELL_STATUS_OPTIONS,
  MODE_OPTIONS,
  cellStatusClass,
  modifierNames,
  modifiersToText,
  parseModifiersText,
} from './stage9'

interface ScenariosTabProps {
  projectId: number
  canEdit: boolean
}

interface FamilyFormState {
  name: string
  base_situation: string
  competence: string
  modifiers: string
  mode: string
  phase_code: string
  system_state: string
  scenario_count: string
  notes: string
}

function formFromFamily(family: Stage9ScenarioFamily | null): FamilyFormState {
  return {
    name: family?.name ?? '',
    base_situation: family?.base_situation ?? '',
    competence: family?.competence ?? '',
    modifiers: modifiersToText(family),
    mode: family?.mode ?? 'КУ',
    phase_code: family?.phase_code ?? '',
    system_state: family?.system_state ?? 'healthy',
    scenario_count: String(family?.scenario_count ?? 0),
    notes: family?.notes ?? '',
  }
}

interface FamilyDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  editing: Stage9ScenarioFamily | null
  onSaved: () => void
}

export function FamilyDialog({ open, onOpenChange, projectId, editing, onSaved }: FamilyDialogProps) {
  const [form, setForm] = useState<FamilyFormState>(() => formFromFamily(editing))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setForm(formFromFamily(editing))
      setError(null)
    }
  }, [open, editing])

  const update = <K extends keyof FamilyFormState>(key: K, value: FamilyFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name.trim(),
        base_situation: form.base_situation.trim(),
        competence: form.competence.trim(),
        modifiers: parseModifiersText(form.modifiers),
        mode: form.mode,
        phase_code: form.phase_code.trim(),
        system_state: form.system_state.trim() || 'healthy',
        scenario_count: Number(form.scenario_count || 0),
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage9ScenarioFamily>(
          `/projects/${projectId}/stage9/families/${editing.id}`,
          payload,
        )
      }
      return api.post<Stage9ScenarioFamily>(`/projects/${projectId}/stage9/families`, payload)
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success('Семейство сценариев сохранено')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить семейство'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Изменение семейства сценариев' : 'Новое семейство сценариев'}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Название" htmlFor="family-name" required>
            <Input id="family-name" value={form.name} onChange={(event) => update('name', event.target.value)} />
          </FormField>
          <FormField label="Базовая ситуация" htmlFor="family-base" required>
            <Input
              id="family-base"
              value={form.base_situation}
              onChange={(event) => update('base_situation', event.target.value)}
            />
          </FormField>
          <FormField label="Поведенческая компетенция" htmlFor="family-competence" className="sm:col-span-2" required>
            <Textarea
              id="family-competence"
              value={form.competence}
              onChange={(event) => update('competence', event.target.value)}
              rows={2}
            />
          </FormField>
          <FormField
            label="Модификаторы и диапазоны"
            htmlFor="family-modifiers"
            className="sm:col-span-2"
            hint="По одному в строке: «Название | min | max» или только название"
          >
            <Textarea
              id="family-modifiers"
              value={form.modifiers}
              onChange={(event) => update('modifiers', event.target.value)}
              rows={4}
            />
          </FormField>
          <FormField label="Режим управления" htmlFor="family-mode">
            <Select id="family-mode" value={form.mode} onChange={(event) => update('mode', event.target.value)}>
              {MODE_OPTIONS.map((mode) => (
                <option key={mode} value={mode}>
                  {mode || '–'}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Фаза" htmlFor="family-phase">
            <Input
              id="family-phase"
              value={form.phase_code}
              onChange={(event) => update('phase_code', event.target.value)}
            />
          </FormField>
          <FormField label="Состояние системы" htmlFor="family-state" hint="healthy или код события Z-*">
            <Input
              id="family-state"
              value={form.system_state}
              onChange={(event) => update('system_state', event.target.value)}
            />
          </FormField>
          <FormField label="Число сценариев" htmlFor="family-count">
            <Input
              id="family-count"
              type="number"
              min={0}
              value={form.scenario_count}
              onChange={(event) => update('scenario_count', event.target.value)}
            />
          </FormField>
          <FormField label="Примечание" htmlFor="family-notes" className="sm:col-span-2">
            <Textarea
              id="family-notes"
              value={form.notes}
              onChange={(event) => update('notes', event.target.value)}
              rows={2}
            />
          </FormField>
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Ошибка сохранения</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button type="button" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Сохранить семейство
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function FamilyMatrix({
  projectId,
  family,
  canEdit,
  onSaved,
}: {
  projectId: number
  family: Stage9ScenarioFamily
  canEdit: boolean
  onSaved: () => void
}) {
  const rows = useMemo(() => {
    const keys = Object.keys(family.cell_status ?? {})
    if (keys.length > 0) return keys
    return family.base_situation ? [family.base_situation] : ['Базовая ситуация']
  }, [family])
  const columns = useMemo(() => {
    const names = modifierNames(family)
    for (const row of Object.values(family.cell_status ?? {})) {
      for (const key of Object.keys(row ?? {})) {
        if (!names.includes(key)) names.push(key)
      }
    }
    return names.length > 0 ? names : ['Модификатор']
  }, [family])

  const cellMutation = useMutation({
    mutationFn: (payload: { base: string; modifier: string; status: string }) =>
      api.patch<Stage9ScenarioFamily>(
        `/projects/${projectId}/stage9/families/${family.id}/cells`,
        { cells: { [payload.base]: { [payload.modifier]: payload.status } } },
      ),
    onSuccess: () => {
      onSaved()
      toast.success('Статус клетки обновлён')
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось обновить статус клетки')
    },
  })

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="font-mono">
          {family.code}
        </Badge>
        <span className="text-sm font-medium">{family.name || family.base_situation}</span>
        {family.mode ? <Badge variant="secondary">{family.mode}</Badge> : null}
        {family.phase_code ? <Badge variant="muted">{family.phase_code}</Badge> : null}
        <Badge variant="muted">{family.system_state || 'healthy'}</Badge>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <thead>
            <tr>
              <th className="border px-2 py-1 text-left text-xs font-medium text-muted-foreground">
                Базовая ситуация × модификатор
              </th>
              {columns.map((column) => (
                <th key={column} className="border px-2 py-1 text-left text-xs font-medium">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row}>
                <td className="border px-2 py-1 font-medium">{row}</td>
                {columns.map((column) => {
                  const status = family.cell_status?.[row]?.[column] ?? ''
                  const label =
                    status && status in CELL_STATUS_LABELS
                      ? CELL_STATUS_LABELS[status as Stage9CellStatus]
                      : 'Не задан'
                  return (
                    <td key={column} className="border px-2 py-1" data-testid={`cell-${row}-${column}`}>
                      {canEdit ? (
                        <Select
                          aria-label={`Статус клетки ${row} × ${column}`}
                          value={status}
                          onChange={(event) =>
                            cellMutation.mutate({ base: row, modifier: column, status: event.target.value })
                          }
                          className="h-8 min-w-[160px]"
                        >
                          <option value="">Не задан</option>
                          {CELL_STATUS_OPTIONS.map((option) => (
                            <option key={option} value={option}>
                              {CELL_STATUS_LABELS[option]}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Badge variant="outline" className={cellStatusClass(status)}>
                          {label}
                        </Badge>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function ScenariosTab({ projectId, canEdit }: ScenariosTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage9ScenarioFamily | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage9ScenarioFamily | null>(null)

  const query = useQuery({
    queryKey: ['project', projectId, 'stage9', 'families'],
    queryFn: () => api.get<Stage9ScenarioFamily[]>(`/projects/${projectId}/stage9/families`),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage9'] })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage9/families/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Семейство удалено')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить семейство')
    },
  })

  const rows = useMemo(() => query.data ?? [], [query.data])
  const columns: DataTableColumn<Stage9ScenarioFamily>[] = [
    { key: 'code', header: 'Код', render: (row) => <span className="font-mono text-xs">{row.code}</span>, sortValue: (row) => row.code },
    { key: 'name', header: 'Семейство', render: (row) => row.name || row.base_situation },
    { key: 'base', header: 'Базовая ситуация', render: (row) => row.base_situation || '–' },
    { key: 'competence', header: 'Поведенческая компетенция', render: (row) => <span className="text-xs">{row.competence}</span> },
    {
      key: 'modifiers',
      header: 'Модификаторы и диапазоны',
      render: (row) => (
        <span className="text-xs">{modifierNames(row).join(', ') || '–'}</span>
      ),
    },
    {
      key: 'mode',
      header: 'Режим, фаза',
      render: (row) => (
        <span className="text-xs">
          {row.mode || '–'} / {row.phase_code || '–'}
        </span>
      ),
    },
    { key: 'state', header: 'Состояние системы', render: (row) => row.system_state || 'healthy' },
    { key: 'count', header: 'Сценариев', render: (row) => row.scenario_count, sortValue: (row) => row.scenario_count },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(row)
              setDialogOpen(true)
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
            Изменить
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setDeleteTarget(row)}>
            <Trash2 className="h-3.5 w-3.5" />
            Удалить
          </Button>
        </div>
      ),
    })
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Семейства сценариев (шаг 9.1, форма 9.1)</CardTitle>
              <CardDescription>
                Четыре оси сценарного пространства: базовая ситуация, модификаторы, режим управления и
                состояние системы. Семейство объединяет одну поведенческую компетенцию и находит фактическую
                границу работоспособности.
              </CardDescription>
            </div>
            {canEdit ? (
              <Button
                type="button"
                onClick={() => {
                  setEditing(null)
                  setDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Добавить семейство
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {query.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <DataTable
              data={rows}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по семействам…"
              searchValue={(row) => [row.code, row.name, row.base_situation, row.competence].join(' ')}
              emptyTitle="Семейства сценариев не заданы"
              emptyDescription="Добавьте семейство, затем заполните матрицу статусов клеток."
              minWidthClassName="min-w-[1100px]"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Матрица «базовая ситуация × модификатор»</CardTitle>
          <CardDescription>
            Статусы клеток: пройдено, пройдено частично, не пройдено, не применимо. Клетки вне ОЭП и СОЭП
            получают статус «не применимо».
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {rows.length === 0 ? (
            <Alert>
              <AlertTitle>Матрица не заполнена</AlertTitle>
              <AlertDescription>Сначала добавьте хотя бы одно семейство сценариев.</AlertDescription>
            </Alert>
          ) : (
            rows.map((family) => (
              <FamilyMatrix
                key={family.id}
                projectId={projectId}
                family={family}
                canEdit={canEdit}
                onSaved={invalidate}
              />
            ))
          )}
        </CardContent>
      </Card>

      <FamilyDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        editing={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Удалить семейство сценариев?"
        description={deleteTarget ? `Семейство ${deleteTarget.code} будет удалено.` : undefined}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}
