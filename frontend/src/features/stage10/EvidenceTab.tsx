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
import type {
  Stage10Confidence,
  Stage10EvidenceItem,
  Stage10EvidenceMatrix,
  Stage10EvidenceMatrixRow,
  Stage10Sensitivity,
} from '@/types'

import {
  EVIDENCE_CLASS_LABELS,
  EVIDENCE_CLASS_OPTIONS,
  formatJson,
  formatNumber,
  parseList,
} from './stage10'

export function SensitivityBlock({ sensitivity }: { sensitivity: Stage10Sensitivity }) {
  return (
    <div className="space-y-4" data-testid="sensitivity-block">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border px-3 py-2">
          <p className="text-xs text-muted-foreground">Базовое c(G0)</p>
          <p className="text-lg font-semibold" data-testid="sensitivity-base">
            {formatNumber(sensitivity.base_c_G0, 3)}
          </p>
        </div>
        <div className="rounded-lg border px-3 py-2">
          <p className="text-xs text-muted-foreground">Целевое c*</p>
          <p className="text-lg font-semibold">{formatNumber(sensitivity.c_target, 2)}</p>
        </div>
        <div className="rounded-lg border px-3 py-2">
          <p className="text-xs text-muted-foreground">Предельное равномерное снижение</p>
          <p className="text-lg font-semibold" data-testid="sensitivity-max">
            {formatNumber(sensitivity.max_uniform_decrease, 3)}
          </p>
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Равномерное снижение всех уверенностей</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1.5 pr-3">Снижение</th>
              <th className="py-1.5">c(G0)</th>
            </tr>
          </thead>
          <tbody>
            {sensitivity.uniform_decreases.map((row) => (
              <tr key={row.decrease} className="border-b last:border-0">
                <td className="py-1.5 pr-3">−{formatNumber(row.decrease, 2)}</td>
                <td className="py-1.5" data-testid={`uniform-${row.decrease}`}>
                  {formatNumber(row.c_g0, 3)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Снижение уверенности класса на 0,2</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1.5 pr-3">Класс</th>
              <th className="py-1.5 pr-3">c(G0)</th>
              <th className="py-1.5">Падение ΔE</th>
            </tr>
          </thead>
          <tbody>
            {sensitivity.classes.map((row) => (
              <tr key={row.evidence_class} className="border-b last:border-0">
                <td className="py-1.5 pr-3">
                  <span className="font-mono">{row.evidence_class}</span>
                  {row.label ? ` – ${row.label}` : ''}
                </td>
                <td className="py-1.5 pr-3">{formatNumber(row.c_g0, 3)}</td>
                <td className="py-1.5" data-testid={`delta-${row.evidence_class}`}>
                  {formatNumber(row.delta, 3)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-sm" data-testid="most-influential">
        Наиболее влиятельные классы:{' '}
        {sensitivity.most_influential.length ? (
          <span className="font-medium">{sensitivity.most_influential.join(', ')}</span>
        ) : (
          'не выделены'
        )}
      </p>
    </div>
  )
}

interface EvidenceFormState {
  code: string
  title: string
  evidence_class: string
  source_stage: string
  source_form: string
  source_ref: string
  confidence: string
  confidence_justification: string
  depends_on: string
  notes: string
}

function formFromItem(item: Stage10EvidenceItem | null): EvidenceFormState {
  return {
    code: item?.code ?? '',
    title: item?.title ?? '',
    evidence_class: item?.evidence_class ?? 'E1',
    source_stage: item?.source_stage ?? '',
    source_form: item?.source_form ?? '',
    source_ref: formatJson(item?.source_ref),
    confidence: item?.confidence !== undefined ? String(item.confidence) : '',
    confidence_justification: item?.confidence_justification ?? '',
    depends_on: (item?.depends_on ?? []).join(', '),
    notes: item?.notes ?? '',
  }
}

interface EvidenceTabProps {
  projectId: number
  canEdit: boolean
}

export function EvidenceTab({ projectId, canEdit }: EvidenceTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage10EvidenceItem | null>(null)
  const [deleting, setDeleting] = useState<Stage10EvidenceItem | null>(null)
  const [form, setForm] = useState<EvidenceFormState>(() => formFromItem(null))
  const [error, setError] = useState<string | null>(null)

  const matrixQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'evidence-matrix'],
    queryFn: () => api.get<Stage10EvidenceMatrix>(`/projects/${projectId}/stage10/evidence/matrix`),
  })
  const itemsQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'evidence'],
    queryFn: () => api.get<Stage10EvidenceItem[]>(`/projects/${projectId}/stage10/evidence`),
  })
  const confidenceQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'argument-confidence'],
    queryFn: () => api.get<Stage10Confidence>(`/projects/${projectId}/stage10/argument/confidence`),
  })
  const sensitivityQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'argument-sensitivity'],
    queryFn: () => api.get<Stage10Sensitivity>(`/projects/${projectId}/stage10/argument/sensitivity`),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage10'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(formFromItem(null))
    setError(null)
    setDialogOpen(true)
  }

  const openEdit = (item: Stage10EvidenceItem) => {
    setEditing(item)
    setForm(formFromItem(item))
    setError(null)
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      let sourceRef: unknown = null
      if (form.source_ref.trim()) {
        try {
          sourceRef = JSON.parse(form.source_ref)
        } catch {
          sourceRef = form.source_ref.trim()
        }
      }
      const payload = {
        code: form.code.trim() || null,
        title: form.title.trim(),
        evidence_class: form.evidence_class,
        source_stage: form.source_stage.trim(),
        source_form: form.source_form.trim(),
        source_ref: sourceRef,
        confidence: Number(form.confidence || 0),
        confidence_justification: form.confidence_justification.trim(),
        depends_on: parseList(form.depends_on),
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage10EvidenceItem>(
          `/projects/${projectId}/stage10/evidence/${editing.id}`,
          payload,
        )
      }
      return api.post<Stage10EvidenceItem>(`/projects/${projectId}/stage10/evidence`, payload)
    },
    onSuccess: () => {
      invalidate()
      setDialogOpen(false)
      toast.success(editing ? 'Свидетельство обновлено' : 'Свидетельство добавлено')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить свидетельство'
      setError(message)
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (item: Stage10EvidenceItem) =>
      api.delete(`/projects/${projectId}/stage10/evidence/${item.id}`),
    onSuccess: () => {
      invalidate()
      setDeleting(null)
      toast.success('Свидетельство удалено')
    },
    onError: (cause) => {
      setDeleting(null)
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось удалить свидетельство')
    },
  })

  const update = <K extends keyof EvidenceFormState>(key: K, value: EvidenceFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const columns = useMemo<DataTableColumn<Stage10EvidenceMatrixRow>[]>(() => {
    const base: DataTableColumn<Stage10EvidenceMatrixRow>[] = [
      {
        key: 'goal',
        header: 'Подцель',
        render: (row) => (row.goal_code ? <span className="font-mono">{row.goal_code}</span> : '–'),
        sortValue: (row) => row.goal_code ?? '',
      },
      {
        key: 'evidence',
        header: 'Свидетельство',
        render: (row) => (
          <div>
            <span className="font-mono text-xs">{row.evidence_code}</span>
            {row.title ? <div className="text-xs text-muted-foreground">{row.title}</div> : null}
          </div>
        ),
        sortValue: (row) => row.evidence_code,
      },
      {
        key: 'class',
        header: 'Класс',
        render: (row) => (
          <Badge variant="outline">
            {row.evidence_class}
            {row.evidence_class_label ? ` – ${row.evidence_class_label}` : ''}
          </Badge>
        ),
        sortValue: (row) => row.evidence_class,
      },
      {
        key: 'source',
        header: 'Результат методики',
        render: (row) => `Этап ${row.source_stage || '–'}, форма ${row.source_form || '–'}`,
        sortValue: (row) => `${row.source_stage}-${row.source_form}`,
      },
      {
        key: 'confidence',
        header: 'Уверенность c',
        render: (row) => formatNumber(row.confidence, 3),
        sortValue: (row) => row.confidence ?? 0,
      },
      {
        key: 'justification',
        header: 'Обоснование уверенности',
        render: (row) => row.confidence_justification || '–',
      },
      {
        key: 'depends',
        header: 'Зависит от',
        render: (row) => (row.depends_on.length ? row.depends_on.join(', ') : '–'),
        sortValue: (row) => row.depends_on.join(','),
      },
    ]
    if (!canEdit) return base
    base.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => {
        const item = (itemsQuery.data ?? []).find((entry) => entry.code === row.evidence_code)
        if (!item) return '–'
        return (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" aria-label={`Редактировать ${item.code}`} onClick={() => openEdit(item)}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Удалить ${item.code}`} onClick={() => setDeleting(item)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )
      },
    })
    return base
  }, [canEdit, itemsQuery.data])

  if (matrixQuery.isLoading) return <Skeleton className="h-64 w-full" />
  if (matrixQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить свидетельства</AlertTitle>
        <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
      </Alert>
    )
  }

  const matrix = matrixQuery.data
  const confidence = confidenceQuery.data
  const sensitivity = sensitivityQuery.data

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Матрица «подцель × свидетельство» (форма 10.2)</CardTitle>
            <CardDescription>
              Классы свидетельств E1–E9, результат методики, уверенность и её обоснование. Зависимые свидетельства
              не перемножаются при агрегировании.
            </CardDescription>
          </div>
          {canEdit ? (
            <Button onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" />
              Добавить свидетельство
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <DataTable
            data={matrix?.rows ?? []}
            columns={columns}
            getRowKey={(row) => `${row.goal_code ?? 'none'}-${row.evidence_code}-${row.title}`}
            emptyTitle="Свидетельства не заданы"
            emptyDescription="Добавьте свидетельства и привяжите их к подцелям через вершины аргумента."
          />
          {matrix?.goals_without_evidence.length ? (
            <Alert>
              <AlertDescription>
                Цели без свидетельств: {matrix.goals_without_evidence.join(', ')}.
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Агрегирование уверенности (форма 10.3)</CardTitle>
            <CardDescription>
              Независимые свидетельства: c = 1 − Π(1 − ci). Необходимые подцели: c = Πci.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {confidence ? (
              <>
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="text-3xl font-semibold" data-testid="c-g0">
                    c(G0) = {formatNumber(confidence.c_G0, 3)}
                  </span>
                  <Badge className={confidence.meets_target ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}>
                    {confidence.meets_target ? 'Цель достигнута' : 'Ниже целевого'}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  Целевая уверенность c* = {formatNumber(confidence.c_target, 2)}. Аргумент принимается при c(G0) ≥ c* и
                  τtr = 1.
                </p>
              </>
            ) : confidenceQuery.isError ? (
              <Alert variant="destructive">
                <AlertDescription>
                  {confidenceQuery.error instanceof ApiError
                    ? confidenceQuery.error.message
                    : 'Не удалось рассчитать уверенность'}
                </AlertDescription>
              </Alert>
            ) : (
              <Skeleton className="h-16 w-full" />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Чувствительность c(G0)</CardTitle>
            <CardDescription>
              Снижение всех уверенностей и уверенности каждого класса E1–E9. Результаты включаются в рассмотрение
              регулятора.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {sensitivity ? (
              <SensitivityBlock sensitivity={sensitivity} />
            ) : sensitivityQuery.isError ? (
              <Alert variant="destructive">
                <AlertDescription>
                  {sensitivityQuery.error instanceof ApiError
                    ? sensitivityQuery.error.message
                    : 'Не удалось рассчитать чувствительность'}
                </AlertDescription>
              </Alert>
            ) : (
              <Skeleton className="h-40 w-full" />
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Редактирование свидетельства' : 'Новое свидетельство'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Код" htmlFor="ev-code" hint="Пусто – автоматический код СВ-NN">
              <Input id="ev-code" value={form.code} onChange={(event) => update('code', event.target.value)} />
            </FormField>
            <FormField label="Класс свидетельства" htmlFor="ev-class" required>
              <Select
                id="ev-class"
                value={form.evidence_class}
                onChange={(event) => update('evidence_class', event.target.value)}
              >
                {EVIDENCE_CLASS_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option} – {EVIDENCE_CLASS_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Наименование" htmlFor="ev-title" className="sm:col-span-2">
              <Input id="ev-title" value={form.title} onChange={(event) => update('title', event.target.value)} />
            </FormField>
            <FormField label="Этап-источник" htmlFor="ev-stage">
              <Input id="ev-stage" value={form.source_stage} onChange={(event) => update('source_stage', event.target.value)} />
            </FormField>
            <FormField label="Форма-источник" htmlFor="ev-form">
              <Input id="ev-form" value={form.source_form} onChange={(event) => update('source_form', event.target.value)} />
            </FormField>
            <FormField label="Уверенность c" htmlFor="ev-conf" required hint="Число от 0 до 1">
              <Input
                id="ev-conf"
                type="number"
                step="0.01"
                min={0}
                max={1}
                value={form.confidence}
                onChange={(event) => update('confidence', event.target.value)}
              />
            </FormField>
            <FormField label="Зависит от свидетельств" htmlFor="ev-depends" hint="Коды через запятую">
              <Input id="ev-depends" value={form.depends_on} onChange={(event) => update('depends_on', event.target.value)} />
            </FormField>
            <FormField label="Обоснование уверенности" htmlFor="ev-justification" className="sm:col-span-2">
              <Textarea
                id="ev-justification"
                rows={2}
                value={form.confidence_justification}
                onChange={(event) => update('confidence_justification', event.target.value)}
              />
            </FormField>
            <FormField label="Ссылка на источник (JSON)" htmlFor="ev-source" className="sm:col-span-2">
              <Textarea
                id="ev-source"
                rows={2}
                value={form.source_ref}
                onChange={(event) => update('source_ref', event.target.value)}
                placeholder='{"statement_code": "УТ-001"}'
              />
            </FormField>
            <FormField label="Примечания" htmlFor="ev-notes" className="sm:col-span-2">
              <Textarea id="ev-notes" rows={2} value={form.notes} onChange={(event) => update('notes', event.target.value)} />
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
        title="Удалить свидетельство?"
        description={deleting ? `Свидетельство ${deleting.code} будет удалено.` : ''}
        confirmLabel="Удалить"
        onConfirm={async () => {
          if (deleting) await deleteMutation.mutateAsync(deleting)
        }}
      />
    </div>
  )
}
