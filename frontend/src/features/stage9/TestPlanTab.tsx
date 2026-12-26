import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage9Level, Stage9TestPlanItem } from '@/types'

import { LEVEL_LABELS, LEVEL_OPTIONS } from './stage9'

interface TestPlanTabProps {
  projectId: number
  canEdit: boolean
}

interface PlanFormState {
  family_or_point: string
  level: Stage9Level
  test_environment: string
  models_calibration: string
  tests_count: string
  due_date: string
  responsible: string
  notes: string
}

function formFromItem(item: Stage9TestPlanItem | null): PlanFormState {
  return {
    family_or_point: item?.family_or_point ?? '',
    level: item?.level ?? 'digital_twin',
    test_environment: item?.test_environment ?? '',
    models_calibration: item?.models_calibration ?? '',
    tests_count: String(item?.tests_count ?? 0),
    due_date: item?.due_date ?? '',
    responsible: item?.responsible ?? '',
    notes: item?.notes ?? '',
  }
}

interface PlanDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  editing: Stage9TestPlanItem | null
  onSaved: () => void
}

export function PlanItemDialog({ open, onOpenChange, projectId, editing, onSaved }: PlanDialogProps) {
  const [form, setForm] = useState<PlanFormState>(() => formFromItem(editing))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setForm(formFromItem(editing))
      setError(null)
    }
  }, [open, editing])

  const update = <K extends keyof PlanFormState>(key: K, value: PlanFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        family_or_point: form.family_or_point.trim(),
        level: form.level,
        test_environment: form.test_environment.trim(),
        models_calibration: form.models_calibration.trim(),
        tests_count: Number(form.tests_count || 0),
        due_date: form.due_date.trim() || null,
        responsible: form.responsible.trim(),
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage9TestPlanItem>(`/projects/${projectId}/stage9/plan-items/${editing.id}`, payload)
      }
      return api.post<Stage9TestPlanItem>(`/projects/${projectId}/stage9/plan-items`, payload)
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success('Пункт плана испытаний сохранён')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить пункт плана'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Изменение пункта плана' : 'Новый пункт плана испытаний'}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Семейство или точка" htmlFor="plan-target" required>
            <Input
              id="plan-target"
              value={form.family_or_point}
              onChange={(event) => update('family_or_point', event.target.value)}
            />
          </FormField>
          <FormField label="Ступень" htmlFor="plan-level" required>
            <Select
              id="plan-level"
              value={form.level}
              onChange={(event) => update('level', event.target.value as Stage9Level)}
            >
              {LEVEL_OPTIONS.map((level) => (
                <option key={level} value={level}>
                  {LEVEL_LABELS[level]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Среда испытаний" htmlFor="plan-environment" className="sm:col-span-2">
            <Textarea
              id="plan-environment"
              value={form.test_environment}
              onChange={(event) => update('test_environment', event.target.value)}
              rows={2}
            />
          </FormField>
          <FormField label="Модели и их калибровка" htmlFor="plan-models" className="sm:col-span-2">
            <Textarea
              id="plan-models"
              value={form.models_calibration}
              onChange={(event) => update('models_calibration', event.target.value)}
              rows={2}
            />
          </FormField>
          <FormField label="Число испытаний" htmlFor="plan-count">
            <Input
              id="plan-count"
              type="number"
              min={0}
              value={form.tests_count}
              onChange={(event) => update('tests_count', event.target.value)}
            />
          </FormField>
          <FormField label="Срок" htmlFor="plan-due">
            <Input
              id="plan-due"
              type="date"
              value={form.due_date}
              onChange={(event) => update('due_date', event.target.value)}
            />
          </FormField>
          <FormField label="Ответственный" htmlFor="plan-responsible">
            <Input
              id="plan-responsible"
              value={form.responsible}
              onChange={(event) => update('responsible', event.target.value)}
            />
          </FormField>
          <FormField label="Примечание" htmlFor="plan-notes" className="sm:col-span-2">
            <Textarea
              id="plan-notes"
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
            Сохранить пункт
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function TestPlanTab({ projectId, canEdit }: TestPlanTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage9TestPlanItem | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage9TestPlanItem | null>(null)

  const query = useQuery({
    queryKey: ['project', projectId, 'stage9', 'plan-items'],
    queryFn: () => api.get<Stage9TestPlanItem[]>(`/projects/${projectId}/stage9/plan-items`),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage9'] })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage9/plan-items/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Пункт плана удалён')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить пункт плана')
    },
  })

  const rows = useMemo(() => query.data ?? [], [query.data])
  const columns: DataTableColumn<Stage9TestPlanItem>[] = [
    { key: 'target', header: 'Семейство или точка', render: (row) => row.family_or_point, sortValue: (row) => row.family_or_point },
    { key: 'level', header: 'Ступень', render: (row) => row.level_label || LEVEL_LABELS[row.level] || row.level, sortValue: (row) => row.level },
    { key: 'environment', header: 'Среда испытаний', render: (row) => <span className="text-xs">{row.test_environment || '–'}</span> },
    { key: 'models', header: 'Модели и калибровка', render: (row) => <span className="text-xs">{row.models_calibration || '–'}</span> },
    { key: 'count', header: 'Число испытаний', render: (row) => row.tests_count, sortValue: (row) => row.tests_count },
    { key: 'due', header: 'Срок', render: (row) => row.due_date || '–' },
    { key: 'responsible', header: 'Ответственный', render: (row) => row.responsible || '–' },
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
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">План испытаний по ступеням достоверности (шаг 9.3, форма 9.3)</CardTitle>
            <CardDescription>
              Цифровой двойник, бортовой стенд, модельные испытания, натурные испытания, опытная или теневая
              эксплуатация. При расхождении модели и натуры модель перекалибровывается и расчёты повторяются.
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
              Добавить пункт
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
            searchPlaceholder="Поиск по плану испытаний…"
            searchValue={(row) => [row.family_or_point, row.level_label, row.responsible].join(' ')}
            emptyTitle="План испытаний не задан"
            emptyDescription="Добавьте пункты плана по ступеням достоверности."
            minWidthClassName="min-w-[1100px]"
          />
        )}
      </CardContent>

      <PlanItemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        editing={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Удалить пункт плана испытаний?"
        description={deleteTarget ? `Пункт «${deleteTarget.family_or_point}» будет удалён.` : undefined}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </Card>
  )
}
