import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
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
import type { NormativeGap, Stage10GapJustification } from '@/types'

import { GAP_DECISION_LABELS, GAP_DECISION_OPTIONS, formatJson } from './stage10'

interface JustificationFormState {
  gap_id: string
  ml_function_code: string
  decision: string
  criterion: string
  evidence_ref: string
  argument_node_code: string
  regulator_agreed: boolean
  notes: string
}

function formFromRecord(record: Stage10GapJustification | null): JustificationFormState {
  return {
    gap_id: record?.gap_id !== null && record?.gap_id !== undefined ? String(record.gap_id) : '',
    ml_function_code: record?.ml_function_code ?? '',
    decision: record?.decision ?? 'replacement',
    criterion: record?.criterion ?? '',
    evidence_ref: formatJson(record?.evidence_ref),
    argument_node_code: record?.argument_node_code ?? '',
    regulator_agreed: record?.regulator_agreed ?? false,
    notes: record?.notes ?? '',
  }
}

export function EquivalenceTab({ projectId, canEdit }: { projectId: number; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage10GapJustification | null>(null)
  const [deleting, setDeleting] = useState<Stage10GapJustification | null>(null)
  const [form, setForm] = useState<JustificationFormState>(() => formFromRecord(null))
  const [error, setError] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'gap-justifications'],
    queryFn: () => api.get<Stage10GapJustification[]>(`/projects/${projectId}/stage10/gap-justifications`),
  })
  const gapsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'gaps'],
    queryFn: () => api.get<NormativeGap[]>(`/projects/${projectId}/stage2/gaps`),
  })

  const gapsById = useMemo(() => {
    const map = new Map<number, NormativeGap>()
    for (const gap of gapsQuery.data ?? []) map.set(gap.id, gap)
    return map
  }, [gapsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage10'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(formFromRecord(null))
    setError(null)
    setDialogOpen(true)
  }

  const openEdit = (record: Stage10GapJustification) => {
    setEditing(record)
    setForm(formFromRecord(record))
    setError(null)
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      let evidenceRef: unknown = null
      if (form.evidence_ref.trim()) {
        try {
          evidenceRef = JSON.parse(form.evidence_ref)
        } catch {
          evidenceRef = form.evidence_ref.trim()
        }
      }
      const payload = {
        gap_id: form.gap_id.trim() === '' ? null : Number(form.gap_id),
        ml_function_code: form.ml_function_code.trim() || null,
        decision: form.decision,
        criterion: form.criterion.trim(),
        evidence_ref: evidenceRef,
        argument_node_code: form.argument_node_code.trim(),
        regulator_agreed: form.regulator_agreed,
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage10GapJustification>(
          `/projects/${projectId}/stage10/gap-justifications/${editing.id}`,
          payload,
        )
      }
      return api.post<Stage10GapJustification>(`/projects/${projectId}/stage10/gap-justifications`, payload)
    },
    onSuccess: () => {
      invalidate()
      setDialogOpen(false)
      toast.success(editing ? 'Обоснование обновлено' : 'Обоснование добавлено')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить обоснование'
      setError(message)
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (record: Stage10GapJustification) =>
      api.delete(`/projects/${projectId}/stage10/gap-justifications/${record.id}`),
    onSuccess: () => {
      invalidate()
      setDeleting(null)
      toast.success('Обоснование удалено')
    },
    onError: (cause) => {
      setDeleting(null)
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось удалить обоснование')
    },
  })

  const update = <K extends keyof JustificationFormState>(key: K, value: JustificationFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const columns = useMemo<DataTableColumn<Stage10GapJustification>[]>(() => {
    const base: DataTableColumn<Stage10GapJustification>[] = [
      {
        key: 'gap',
        header: 'Запись Р2.4 или функция МО',
        render: (row) => {
          const gap = row.gap_id !== null ? gapsById.get(row.gap_id) : undefined
          if (gap) return <span className="font-mono">{gap.code}</span>
          if (row.ml_function_code) return <span className="font-mono">{row.ml_function_code}</span>
          return row.gap_id !== null ? `Пробел #${row.gap_id}` : '–'
        },
        sortValue: (row) => {
          const gap = row.gap_id !== null ? gapsById.get(row.gap_id) : undefined
          return gap?.code ?? row.ml_function_code ?? String(row.gap_id ?? '')
        },
      },
      {
        key: 'decision',
        header: 'Решение',
        render: (row) => row.decision_label || GAP_DECISION_LABELS[row.decision] || row.decision,
        sortValue: (row) => row.decision,
      },
      {
        key: 'criterion',
        header: 'Критерий эквивалентности или достаточности',
        render: (row) => row.criterion || '–',
      },
      {
        key: 'evidence',
        header: 'Свидетельства',
        render: (row) => (row.evidence_ref ? formatJson(row.evidence_ref) : '–'),
      },
      {
        key: 'node',
        header: 'Вершина аргумента',
        render: (row) => (row.argument_node_code ? <span className="font-mono">{row.argument_node_code}</span> : '–'),
      },
      {
        key: 'regulator',
        header: 'Согласование с регулятором',
        render: (row) =>
          row.regulator_agreed ? (
            <Badge className="bg-emerald-100 text-emerald-800">Согласовано</Badge>
          ) : (
            <Badge variant="muted">Не согласовано</Badge>
          ),
        sortValue: (row) => (row.regulator_agreed ? 1 : 0),
      },
    ]
    if (!canEdit) return base
    base.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label={`Редактировать обоснование ${row.id}`} onClick={() => openEdit(row)}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" aria-label={`Удалить обоснование ${row.id}`} onClick={() => setDeleting(row)}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    })
    return base
  }, [canEdit, gapsById])

  if (listQuery.isLoading) return <Skeleton className="h-64 w-full" />
  if (listQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить обоснования</AlertTitle>
        <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">МО и эквивалентный уровень безопасности (форма 10.4)</CardTitle>
            <CardDescription>
              Каждая запись реестра пробелов Р2.4 и каждая функция МО обосновывается решением: эквивалентная замена,
              ограничение режима, исключение из ЦОЭ или допущение до изменения нормы.
            </CardDescription>
          </div>
          {canEdit ? (
            <Button onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" />
              Добавить обоснование
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          <DataTable
            data={listQuery.data ?? []}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по обоснованиям…"
            searchValue={(row) => `${row.decision} ${row.criterion} ${row.argument_node_code}`}
            emptyTitle="Обоснований нет"
            emptyDescription="Добавьте обоснование для каждого нормативного пробела и функции МО."
            minWidthClassName="min-w-[1100px]"
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Редактирование обоснования' : 'Новое обоснование'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Нормативный пробел" htmlFor="gj-gap" hint="Оставьте пустым для функции МО">
              <Select id="gj-gap" value={form.gap_id} onChange={(event) => update('gap_id', event.target.value)}>
                <option value="">Не выбран</option>
                {(gapsQuery.data ?? []).map((gap) => (
                  <option key={gap.id} value={String(gap.id)}>
                    {gap.code}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Функция МО" htmlFor="gj-ml" hint="Код параметра-функции МО">
              <Input
                id="gj-ml"
                value={form.ml_function_code}
                onChange={(event) => update('ml_function_code', event.target.value)}
              />
            </FormField>
            <FormField label="Решение" htmlFor="gj-decision" required>
              <Select
                id="gj-decision"
                value={form.decision}
                onChange={(event) => update('decision', event.target.value)}
              >
                {GAP_DECISION_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {GAP_DECISION_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Вершина аргумента" htmlFor="gj-node">
              <Input
                id="gj-node"
                value={form.argument_node_code}
                onChange={(event) => update('argument_node_code', event.target.value)}
              />
            </FormField>
            <FormField label="Критерий эквивалентности или достаточности" htmlFor="gj-criterion" className="sm:col-span-2">
              <Textarea
                id="gj-criterion"
                rows={2}
                value={form.criterion}
                onChange={(event) => update('criterion', event.target.value)}
              />
            </FormField>
            <FormField label="Свидетельства (JSON)" htmlFor="gj-evidence" className="sm:col-span-2">
              <Textarea
                id="gj-evidence"
                rows={2}
                value={form.evidence_ref}
                onChange={(event) => update('evidence_ref', event.target.value)}
              />
            </FormField>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={form.regulator_agreed}
                onChange={(event) => update('regulator_agreed', event.target.checked)}
              />
              Согласовано с регулятором
            </label>
            <FormField label="Примечания" htmlFor="gj-notes" className="sm:col-span-2">
              <Textarea
                id="gj-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => update('notes', event.target.value)}
              />
            </FormField>
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Отмена
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Сохранение…' : 'Сохранить'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        title="Удалить обоснование?"
        description="Запись обоснования будет удалена."
        confirmLabel="Удалить"
        onConfirm={async () => {
          if (deleting) await deleteMutation.mutateAsync(deleting)
        }}
      />
    </div>
  )
}
