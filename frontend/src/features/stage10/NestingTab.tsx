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
import type { Stage10NestingCheck, Stage10NestingEvaluate } from '@/types'

import {
  ELEMENT_TYPE_LABELS,
  ELEMENT_TYPE_OPTIONS,
  formatJson,
  parseJsonObject,
} from './stage10'

interface NestingFormState {
  element_type: string
  element_code: string
  key_attributes: string
  approved_parameters: string
  notes: string
}

function formFromRecord(record: Stage10NestingCheck | null): NestingFormState {
  return {
    element_type: record?.element_type ?? 'section',
    element_code: record?.element_code ?? '',
    key_attributes: record ? formatJson(record.key_attributes) : '{\n  "speed": 50\n}',
    approved_parameters: record ? formatJson(record.approved_parameters) : '{\n  "speed": { "min": 0, "max": 60 }\n}',
    notes: record?.notes ?? '',
  }
}

export function NestingTab({ projectId, canEdit }: { projectId: number; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage10NestingCheck | null>(null)
  const [deleting, setDeleting] = useState<Stage10NestingCheck | null>(null)
  const [form, setForm] = useState<NestingFormState>(() => formFromRecord(null))
  const [error, setError] = useState<string | null>(null)
  const [evaluation, setEvaluation] = useState<Stage10NestingEvaluate | null>(null)

  const listQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'nesting-checks'],
    queryFn: () => api.get<Stage10NestingCheck[]>(`/projects/${projectId}/stage10/nesting-checks`),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage10'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(formFromRecord(null))
    setError(null)
    setEvaluation(null)
    setDialogOpen(true)
  }

  const openEdit = (record: Stage10NestingCheck) => {
    setEditing(record)
    setForm(formFromRecord(record))
    setError(null)
    setEvaluation(null)
    setDialogOpen(true)
  }

  const buildPayload = () => {
    const keyAttributes = parseJsonObject(form.key_attributes)
    const approvedParameters = parseJsonObject(form.approved_parameters)
    if (keyAttributes === null) throw new Error('Ключевые атрибуты должны быть корректным JSON-объектом')
    if (approvedParameters === null) throw new Error('Одобренные параметры должны быть корректным JSON-объектом')
    return {
      element_type: form.element_type,
      element_code: form.element_code.trim(),
      key_attributes: keyAttributes,
      approved_parameters: approvedParameters,
      notes: form.notes.trim(),
    }
  }

  const evaluateMutation = useMutation({
    mutationFn: () => api.post<Stage10NestingEvaluate>(`/projects/${projectId}/stage10/nesting-checks/evaluate`, buildPayload()),
    onSuccess: (result) => {
      setEvaluation(result)
      setError(null)
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось оценить вложенность'
      setError(message)
      toast.error(message)
    },
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = buildPayload()
      if (editing) {
        return api.patch<Stage10NestingCheck>(`/projects/${projectId}/stage10/nesting-checks/${editing.id}`, payload)
      }
      return api.post<Stage10NestingCheck>(`/projects/${projectId}/stage10/nesting-checks`, payload)
    },
    onSuccess: () => {
      invalidate()
      setDialogOpen(false)
      toast.success(editing ? 'Проверка вложенности обновлена' : 'Проверка вложенности добавлена')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить проверку'
      setError(message)
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (record: Stage10NestingCheck) =>
      api.delete(`/projects/${projectId}/stage10/nesting-checks/${record.id}`),
    onSuccess: () => {
      invalidate()
      setDeleting(null)
      toast.success('Проверка вложенности удалена')
    },
    onError: (cause) => {
      setDeleting(null)
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось удалить проверку')
    },
  })

  const update = <K extends keyof NestingFormState>(key: K, value: NestingFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
    setEvaluation(null)
  }

  const columns = useMemo<DataTableColumn<Stage10NestingCheck>[]>(() => {
    const base: DataTableColumn<Stage10NestingCheck>[] = [
      {
        key: 'element',
        header: 'Элемент новой эксплуатации',
        render: (row) => (
          <div>
            <span className="font-mono">{row.element_code}</span>
            <div className="text-xs text-muted-foreground">
              {row.element_type_label || ELEMENT_TYPE_LABELS[row.element_type] || row.element_type}
            </div>
          </div>
        ),
        sortValue: (row) => row.element_code,
      },
      {
        key: 'key',
        header: 'Ключевые атрибуты',
        render: (row) => <code className="text-xs">{formatJson(row.key_attributes)}</code>,
      },
      {
        key: 'approved',
        header: 'Одобренные параметры',
        render: (row) => <code className="text-xs">{formatJson(row.approved_parameters)}</code>,
      },
      {
        key: 'nested',
        header: 'Вложен',
        render: (row) =>
          row.nested ? (
            <Badge className="bg-emerald-100 text-emerald-800">Да</Badge>
          ) : (
            <Badge variant="destructive">Нет</Badge>
          ),
        sortValue: (row) => (row.nested ? 1 : 0),
      },
      { key: 'reason', header: 'Причина', render: (row) => row.reason || '–' },
      {
        key: 'stages',
        header: 'Повторяемые этапы',
        render: (row) => (row.repeated_stages.length ? row.repeated_stages.join(', ') : '–'),
      },
    ]
    if (!canEdit) return base
    base.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label={`Редактировать ${row.element_code}`} onClick={() => openEdit(row)}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" aria-label={`Удалить ${row.element_code}`} onClick={() => setDeleting(row)}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    })
    return base
  }, [canEdit])

  if (listQuery.isLoading) return <Skeleton className="h-64 w-full" />
  if (listQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить проверки вложенности</AlertTitle>
        <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Повторное одобрение по вложенности (форма 10.6)</CardTitle>
            <CardDescription>
              Новая эксплуатация одобряется без повторения этапов 5–9, если каждый участок, узел и организация контроля
              лежат внутри одобренных параметров. Элементы вне вложенности образуют Δ.
            </CardDescription>
          </div>
          {canEdit ? (
            <Button onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" />
              Добавить проверку
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          <DataTable
            data={listQuery.data ?? []}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по элементам…"
            searchValue={(row) => `${row.element_code} ${row.element_type} ${row.reason}`}
            emptyTitle="Проверки вложенности не выполнялись"
            emptyDescription="Добавьте элемент новой эксплуатации и оцените его вложенность."
            minWidthClassName="min-w-[1000px]"
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Редактирование проверки вложенности' : 'Новая проверка вложенности'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Тип элемента" htmlFor="nest-type" required>
              <Select
                id="nest-type"
                value={form.element_type}
                onChange={(event) => update('element_type', event.target.value)}
              >
                {ELEMENT_TYPE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {ELEMENT_TYPE_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Код элемента" htmlFor="nest-code" required>
              <Input id="nest-code" value={form.element_code} onChange={(event) => update('element_code', event.target.value)} />
            </FormField>
            <FormField
              label="Ключевые атрибуты (JSON)"
              htmlFor="nest-key"
              hint='Например: {"speed": 50} или {"speed": {"min": 10, "max": 50}}'
              className="sm:col-span-2"
            >
              <Textarea
                id="nest-key"
                rows={3}
                value={form.key_attributes}
                onChange={(event) => update('key_attributes', event.target.value)}
              />
            </FormField>
            <FormField
              label="Одобренные параметры (JSON)"
              htmlFor="nest-approved"
              hint='Например: {"speed": {"min": 0, "max": 60}}'
              className="sm:col-span-2"
            >
              <Textarea
                id="nest-approved"
                rows={3}
                value={form.approved_parameters}
                onChange={(event) => update('approved_parameters', event.target.value)}
              />
            </FormField>
            <FormField label="Примечания" htmlFor="nest-notes" className="sm:col-span-2">
              <Textarea id="nest-notes" rows={2} value={form.notes} onChange={(event) => update('notes', event.target.value)} />
            </FormField>
          </div>
          {evaluation ? (
            <Alert>
              <AlertTitle>
                {evaluation.nested ? 'Элемент вложен' : evaluation.manual ? 'Требуется ручная проверка' : 'Элемент вне вложенности'}
              </AlertTitle>
              <AlertDescription>
                {evaluation.reason}
                {evaluation.repeated_stages.length
                  ? ` Повторяемые этапы: ${evaluation.repeated_stages.join(', ')}.`
                  : ''}
              </AlertDescription>
            </Alert>
          ) : null}
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Отмена
            </Button>
            <Button variant="outline" onClick={() => evaluateMutation.mutate()} disabled={evaluateMutation.isPending}>
              {evaluateMutation.isPending ? 'Оценка…' : 'Оценить вложенность'}
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || !form.element_code.trim()}>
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
        title="Удалить проверку вложенности?"
        description={deleting ? `Проверка элемента ${deleting.element_code} будет удалена.` : ''}
        confirmLabel="Удалить"
        onConfirm={async () => {
          if (deleting) await deleteMutation.mutateAsync(deleting)
        }}
      />
    </div>
  )
}
