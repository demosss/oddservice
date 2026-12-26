import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import type { Stage9Cause, Stage9ChangeLogEntry, Stage9Convergence } from '@/types'

import { CAUSE_LABELS, CAUSE_OPTIONS, computeConvergenceLocal, formatNumber } from './stage9'

interface ChangesConvergenceTabProps {
  projectId: number
  canEdit: boolean
  convergence: Stage9Convergence | undefined
}

interface ChangeFormState {
  iteration: string
  cause: Stage9Cause
  change_description: string
  scenarios: string
  return_stage: string
  new_version: string
  entry_date: string
  notes: string
}

function formFromEntry(entry: Stage9ChangeLogEntry | null): ChangeFormState {
  return {
    iteration: String(entry?.iteration ?? 1),
    cause: entry?.cause ?? 'system_defect',
    change_description: entry?.change_description ?? '',
    scenarios: (entry?.scenarios ?? [])
      .map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
      .join('\n'),
    return_stage: entry?.return_stage ?? '',
    new_version: entry?.new_version ?? '',
    entry_date: entry?.entry_date ?? '',
    notes: entry?.notes ?? '',
  }
}

interface ChangeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  editing: Stage9ChangeLogEntry | null
  onSaved: () => void
}

export function ChangeLogDialog({ open, onOpenChange, projectId, editing, onSaved }: ChangeDialogProps) {
  const [form, setForm] = useState<ChangeFormState>(() => formFromEntry(editing))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setForm(formFromEntry(editing))
      setError(null)
    }
  }, [open, editing])

  const update = <K extends keyof ChangeFormState>(key: K, value: ChangeFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const scenarios = form.scenarios
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
      const payload = {
        iteration: Number(form.iteration || 1),
        cause: form.cause,
        change_description: form.change_description.trim(),
        scenarios,
        return_stage: form.return_stage.trim(),
        new_version: form.new_version.trim(),
        entry_date: form.entry_date.trim() || null,
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage9ChangeLogEntry>(`/projects/${projectId}/stage9/change-log/${editing.id}`, payload)
      }
      return api.post<Stage9ChangeLogEntry>(`/projects/${projectId}/stage9/change-log`, payload)
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success('Запись журнала изменений сохранена')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить запись'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Изменение записи журнала' : 'Новая запись журнала изменений'}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Итерация" htmlFor="change-iteration" required>
            <Input
              id="change-iteration"
              type="number"
              min={1}
              value={form.iteration}
              onChange={(event) => update('iteration', event.target.value)}
            />
          </FormField>
          <FormField label="Причина" htmlFor="change-cause" required>
            <Select
              id="change-cause"
              value={form.cause}
              onChange={(event) => update('cause', event.target.value as Stage9Cause)}
            >
              {CAUSE_OPTIONS.map((cause) => (
                <option key={cause} value={cause}>
                  {CAUSE_LABELS[cause]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Изменение ОЭП или таксономии" htmlFor="change-description" className="sm:col-span-2" required>
            <Textarea
              id="change-description"
              value={form.change_description}
              onChange={(event) => update('change_description', event.target.value)}
              rows={3}
            />
          </FormField>
          <FormField label="Сценарии, выявившие проблему" htmlFor="change-scenarios" className="sm:col-span-2" hint="По одному в строке">
            <Textarea
              id="change-scenarios"
              value={form.scenarios}
              onChange={(event) => update('scenarios', event.target.value)}
              rows={3}
            />
          </FormField>
          <FormField label="Этап возврата" htmlFor="change-return" hint="Для пробела классификации укажите 1">
            <Input
              id="change-return"
              value={form.return_stage}
              onChange={(event) => update('return_stage', event.target.value)}
            />
          </FormField>
          <FormField label="Новая версия" htmlFor="change-version">
            <Input
              id="change-version"
              value={form.new_version}
              onChange={(event) => update('new_version', event.target.value)}
              placeholder="1.0.1"
            />
          </FormField>
          <FormField label="Дата" htmlFor="change-date">
            <Input
              id="change-date"
              type="date"
              value={form.entry_date}
              onChange={(event) => update('entry_date', event.target.value)}
            />
          </FormField>
          <FormField label="Примечание" htmlFor="change-notes" className="sm:col-span-2">
            <Textarea
              id="change-notes"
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
            Сохранить запись
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface ConvergencePanelProps {
  projectId?: number
  canEdit?: boolean
  initial?: Partial<Stage9Convergence>
  onComputed?: (value: Stage9Convergence) => void
}

export function ConvergencePanel({ projectId, canEdit = false, initial, onComputed }: ConvergencePanelProps) {
  const queryClient = useQueryClient()
  const [N, setN] = useState(String(initial?.N ?? 0))
  const [deltaK, setDeltaK] = useState(String(initial?.delta_k ?? 0))
  const [f1, setF1] = useState(String(initial?.f1 ?? 0))
  const [pMax, setPMax] = useState(String(initial?.p_unseen_max ?? 0.001))
  const [unseen, setUnseen] = useState(String(initial?.unseen_situations ?? 0))
  const [serverStatus, setServerStatus] = useState<string | null>(null)

  const initialKey = `${initial?.N ?? ''}|${initial?.delta_k ?? ''}|${initial?.f1 ?? ''}|${initial?.p_unseen_max ?? ''}|${initial?.unseen_situations ?? ''}`
  useEffect(() => {
    if (initial?.N !== undefined) setN(String(initial.N))
    if (initial?.delta_k !== undefined) setDeltaK(String(initial.delta_k))
    if (initial?.f1 !== undefined) setF1(String(initial.f1))
    if (initial?.p_unseen_max !== undefined) setPMax(String(initial.p_unseen_max))
    if (initial?.unseen_situations !== undefined) setUnseen(String(initial.unseen_situations))
  }, [initialKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const numeric = {
    N: Number(N.replace(',', '.')) || 0,
    delta_k: Number(deltaK.replace(',', '.')) || 0,
    f1: Number(f1.replace(',', '.')) || 0,
    p_unseen_max: Number(pMax.replace(',', '.')) || 0,
    unseen_situations: Number(unseen.replace(',', '.')) || 0,
  }
  const local = useMemo(() => computeConvergenceLocal(numeric), [numeric.N, numeric.delta_k, numeric.f1, numeric.p_unseen_max, numeric.unseen_situations]) // eslint-disable-line react-hooks/exhaustive-deps

  const computeMutation = useMutation({
    mutationFn: () =>
      api.post<Stage9Convergence>(`/projects/${projectId}/stage9/convergence/compute`, numeric),
    onSuccess: (result) => {
      setN(String(result.N))
      setDeltaK(String(result.delta_k))
      setF1(String(result.f1))
      setPMax(String(result.p_unseen_max))
      setUnseen(String(result.unseen_situations ?? 0))
      setServerStatus(result.converged ? 'Сходимость достигнута' : 'Сходимость не достигнута')
      onComputed?.(result)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage9'] })
      toast.success('Сходимость рассчитана')
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось рассчитать сходимость')
    },
  })

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Сходимость итераций (шаг 9.9, проверка 9.9а)</CardTitle>
        <CardDescription>
          Для итерации k: Nk – новые сценарии, Δk – число изменений ОЭП, f1 – число классов условий, встреченных
          ровно один раз, N – все накопленные наблюдения. Punseen = f1 / N. Сходимость только при Δk = 0 и
          Punseen ≤ P*u.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <FormField label="N – наблюдения" htmlFor="conv-n">
            <Input id="conv-n" value={N} onChange={(event) => setN(event.target.value)} />
          </FormField>
          <FormField label="Δk – изменения ОЭП" htmlFor="conv-delta">
            <Input id="conv-delta" value={deltaK} onChange={(event) => setDeltaK(event.target.value)} />
          </FormField>
          <FormField label="f1 – встречены один раз" htmlFor="conv-f1">
            <Input id="conv-f1" value={f1} onChange={(event) => setF1(event.target.value)} />
          </FormField>
          <FormField label="P*u – порог" htmlFor="conv-pmax">
            <Input id="conv-pmax" value={pMax} onChange={(event) => setPMax(event.target.value)} />
          </FormField>
          <FormField label="Неописуемые ситуации" htmlFor="conv-unseen">
            <Input id="conv-unseen" value={unseen} onChange={(event) => setUnseen(event.target.value)} />
          </FormField>
        </div>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5">
          <Badge
            variant="outline"
            data-testid="convergence-status"
            className={
              local.converged
                ? 'border-transparent bg-emerald-100 text-emerald-800'
                : 'border-transparent bg-red-100 text-red-800'
            }
          >
            {local.converged ? 'Сходимость достигнута' : 'Сходимость не достигнута'}
          </Badge>
          <span className="text-sm" data-testid="convergence-p-unseen">
            Punseen = {formatNumber(local.p_unseen, 6)}
          </span>
          <span className="text-sm text-muted-foreground" data-testid="convergence-calculation">
            {local.reason}
          </span>
        </div>
        {serverStatus ? <p className="text-xs text-muted-foreground">Результат сервера: {serverStatus}.</p> : null}
        {projectId && canEdit ? (
          <Button type="button" onClick={() => computeMutation.mutate()} disabled={computeMutation.isPending}>
            {computeMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Рассчитать сходимость
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function ChangesConvergenceTab({
  projectId,
  canEdit,
  convergence,
}: ChangesConvergenceTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage9ChangeLogEntry | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage9ChangeLogEntry | null>(null)

  const query = useQuery({
    queryKey: ['project', projectId, 'stage9', 'change-log'],
    queryFn: () => api.get<Stage9ChangeLogEntry[]>(`/projects/${projectId}/stage9/change-log`),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage9'] })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage9/change-log/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Запись журнала удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить запись')
    },
  })

  const rows = useMemo(() => query.data ?? [], [query.data])
  const columns: DataTableColumn<Stage9ChangeLogEntry>[] = [
    { key: 'id', header: '№', render: (row) => row.id, sortValue: (row) => row.id },
    { key: 'iteration', header: 'Итерация', render: (row) => row.iteration, sortValue: (row) => row.iteration },
    { key: 'cause', header: 'Причина', render: (row) => row.cause_label || CAUSE_LABELS[row.cause] || row.cause },
    { key: 'description', header: 'Изменение ОЭП или таксономии', render: (row) => <span className="text-xs">{row.change_description}</span> },
    {
      key: 'scenarios',
      header: 'Сценарии, выявившие проблему',
      render: (row) => (
        <span className="text-xs">
          {row.scenarios
            .map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
            .join(', ') || '–'}
        </span>
      ),
    },
    { key: 'return', header: 'Этап возврата', render: (row) => row.return_stage || '–' },
    { key: 'version', header: 'Новая версия', render: (row) => <span className="font-mono text-xs">{row.new_version || '–'}</span> },
    { key: 'date', header: 'Дата', render: (row) => row.entry_date || '–' },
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
              <CardTitle className="text-base">Журнал изменений (шаг 9.5, форма 9.5)</CardTitle>
              <CardDescription>
                Причины изменений: завышенная граница, дефект системы, ошибка модели, ошибка критерия, пробел
                классификации. Неописуемая ситуация – пробел языка, а не автоматически дефект, и передаётся на
                этап 1.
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
                Добавить запись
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
              searchPlaceholder="Поиск по журналу изменений…"
              searchValue={(row) => [row.change_description, row.cause_label, row.new_version].join(' ')}
              emptyTitle="Журнал изменений пуст"
              emptyDescription="Каждое изменение ОЭП или таксономии записывается с версией и сценариями."
              minWidthClassName="min-w-[1200px]"
            />
          )}
        </CardContent>
      </Card>

      <ConvergencePanel
        projectId={projectId}
        canEdit={canEdit}
        initial={convergence}
      />

      <ChangeLogDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        editing={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Удалить запись журнала изменений?"
        description={deleteTarget ? `Запись № ${deleteTarget.id} будет удалена.` : undefined}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}
