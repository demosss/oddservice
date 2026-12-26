import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileStack, Pencil } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage10SafetyCaseDocument } from '@/types'

interface DocumentFormState {
  number: string
  title: string
  responsible_role: string
  source_stage: string
  version: string
  doc_date: string
  notes: string
}

function formFromDocument(doc: Stage10SafetyCaseDocument | null): DocumentFormState {
  return {
    number: String(doc?.number ?? ''),
    title: doc?.title ?? '',
    responsible_role: doc?.responsible_role ?? '',
    source_stage: doc?.source_stage ?? '',
    version: doc?.version ?? '',
    doc_date: doc?.doc_date ?? '',
    notes: doc?.notes ?? '',
  }
}

export function DocumentsTab({ projectId, canEdit }: { projectId: number; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage10SafetyCaseDocument | null>(null)
  const [form, setForm] = useState<DocumentFormState>(() => formFromDocument(null))
  const [error, setError] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'safety-case-documents'],
    queryFn: () => api.get<Stage10SafetyCaseDocument[]>(`/projects/${projectId}/stage10/safety-case-documents`),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage10'] })
  }

  const generateMutation = useMutation({
    mutationFn: () => api.post<Stage10SafetyCaseDocument[]>(`/projects/${projectId}/stage10/safety-case-documents/generate`),
    onSuccess: () => {
      invalidate()
      toast.success('Перечень разделов комплекта сформирован')
    },
    onError: (cause) => {
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось сформировать перечень')
    },
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        number: Number(form.number),
        title: form.title.trim(),
        responsible_role: form.responsible_role.trim(),
        source_stage: form.source_stage.trim(),
        version: form.version.trim(),
        doc_date: form.doc_date.trim() || null,
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage10SafetyCaseDocument>(
          `/projects/${projectId}/stage10/safety-case-documents/${editing.id}`,
          payload,
        )
      }
      return api.post<Stage10SafetyCaseDocument>(`/projects/${projectId}/stage10/safety-case-documents`, payload)
    },
    onSuccess: () => {
      invalidate()
      setDialogOpen(false)
      toast.success(editing ? 'Документ комплекта обновлён' : 'Документ комплекта добавлен')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить документ'
      setError(message)
      toast.error(message)
    },
  })

  const update = <K extends keyof DocumentFormState>(key: K, value: DocumentFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const openEdit = (doc: Stage10SafetyCaseDocument) => {
    setEditing(doc)
    setForm(formFromDocument(doc))
    setError(null)
    setDialogOpen(true)
  }

  const openCreate = () => {
    setEditing(null)
    setForm(formFromDocument(null))
    setError(null)
    setDialogOpen(true)
  }

  const columns = useMemo<DataTableColumn<Stage10SafetyCaseDocument>[]>(
    () => [
      { key: 'number', header: '№', render: (row) => row.number, sortValue: (row) => row.number },
      {
        key: 'title',
        header: 'Документ',
        render: (row) => <span className="font-medium">{row.title}</span>,
        sortValue: (row) => row.title,
      },
      {
        key: 'responsible',
        header: 'Ответственный',
        render: (row) =>
          row.responsible_role ? row.responsible_role : <Badge variant="muted">Не назначен</Badge>,
        sortValue: (row) => row.responsible_role,
      },
      { key: 'stage', header: 'Источник (этап)', render: (row) => row.source_stage || '–' },
      { key: 'version', header: 'Версия', render: (row) => row.version || '–' },
      { key: 'date', header: 'Дата', render: (row) => row.doc_date || '–', sortValue: (row) => row.doc_date ?? '' },
      {
        key: 'actions',
        header: 'Действия',
        render: (row) =>
          canEdit ? (
            <Button variant="ghost" size="sm" aria-label={`Редактировать раздел ${row.number}`} onClick={() => openEdit(row)}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          ) : (
            '–'
          ),
      },
    ],
    [canEdit],
  )

  if (listQuery.isLoading) return <Skeleton className="h-64 w-full" />
  if (listQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить комплект документов</AlertTitle>
        <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
      </Alert>
    )
  }
  const docs = listQuery.data ?? []
  const ready = docs.filter((doc) => doc.responsible_role && doc.version).length

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Комплект документов безопасности (форма 10.5)</CardTitle>
            <CardDescription>
              Девять разделов комплекта формируются из текущих спецификации и реестров. Руководитель этапа и участники
              проекта заполняют ответственных и версии.
            </CardDescription>
          </div>
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button onClick={openCreate} variant="outline">
                Добавить раздел
              </Button>
              <Button onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending}>
                <FileStack className="mr-1.5 h-4 w-4" />
                {generateMutation.isPending ? 'Формирование…' : 'Сформировать перечень'}
              </Button>
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Разделов комплекта</p>
              <p className="text-2xl font-semibold" data-testid="docs-count">
                {docs.length}
              </p>
            </div>
            <div className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Готово к рассмотрению</p>
              <p className="text-2xl font-semibold" data-testid="docs-ready">
                {ready} из {docs.length}
              </p>
            </div>
          </div>
          <DataTable
            data={docs}
            columns={columns}
            getRowKey={(row) => row.id}
            emptyTitle="Комплект документов не сформирован"
            emptyDescription="Нажмите «Сформировать перечень», чтобы создать 9 разделов комплекта."
            minWidthClassName="min-w-[900px]"
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Редактирование раздела комплекта' : 'Новый раздел комплекта'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Номер раздела" htmlFor="doc-number" required>
              <Input
                id="doc-number"
                type="number"
                min={1}
                value={form.number}
                onChange={(event) => update('number', event.target.value)}
                disabled={Boolean(editing)}
              />
            </FormField>
            <FormField label="Источник (этап)" htmlFor="doc-stage">
              <Input id="doc-stage" value={form.source_stage} onChange={(event) => update('source_stage', event.target.value)} />
            </FormField>
            <FormField label="Документ" htmlFor="doc-title" className="sm:col-span-2">
              <Input id="doc-title" value={form.title} onChange={(event) => update('title', event.target.value)} />
            </FormField>
            <FormField label="Ответственный" htmlFor="doc-role">
              <Input
                id="doc-role"
                value={form.responsible_role}
                onChange={(event) => update('responsible_role', event.target.value)}
              />
            </FormField>
            <FormField label="Версия" htmlFor="doc-version">
              <Input id="doc-version" value={form.version} onChange={(event) => update('version', event.target.value)} />
            </FormField>
            <FormField label="Дата" htmlFor="doc-date" hint="Формат ГГГГ-ММ-ДД">
              <Input
                id="doc-date"
                type="date"
                value={form.doc_date}
                onChange={(event) => update('doc_date', event.target.value)}
              />
            </FormField>
            <FormField label="Примечания" htmlFor="doc-notes" className="sm:col-span-2">
              <Textarea id="doc-notes" rows={2} value={form.notes} onChange={(event) => update('notes', event.target.value)} />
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
    </div>
  )
}
