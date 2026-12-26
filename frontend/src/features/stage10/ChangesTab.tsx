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
import type { Stage10ChangeRecord } from '@/types'

import {
  CHANGE_CLASS_LABELS,
  CHANGE_CLASS_OPTIONS,
  CHANGE_CLASS_STAGES,
  parseList,
} from './stage10'

interface ChangeFormState {
  initiator: string
  changed_elements: string
  impact_down: string
  impact_up: string
  change_class: string
  repeated_stages: string
  repeated_scenarios: string
  version: string
  regulator_decision: string
  notes: string
}

function formFromRecord(record: Stage10ChangeRecord | null): ChangeFormState {
  const changeClass = record?.change_class ?? 'minor'
  return {
    initiator: record?.initiator ?? '',
    changed_elements: record?.changed_elements ?? '',
    impact_down: record?.impact_down ?? '',
    impact_up: record?.impact_up ?? '',
    change_class: changeClass,
    repeated_stages: (record?.repeated_stages ?? CHANGE_CLASS_STAGES[changeClass] ?? []).join(', '),
    repeated_scenarios: (record?.repeated_scenarios ?? []).join(', '),
    version: record?.version ?? '',
    regulator_decision: record?.regulator_decision ?? '',
    notes: record?.notes ?? '',
  }
}

export function ChangesTab({ projectId, canEdit }: { projectId: number; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage10ChangeRecord | null>(null)
  const [deleting, setDeleting] = useState<Stage10ChangeRecord | null>(null)
  const [form, setForm] = useState<ChangeFormState>(() => formFromRecord(null))
  const [error, setError] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'change-records'],
    queryFn: () => api.get<Stage10ChangeRecord[]>(`/projects/${projectId}/stage10/change-records`),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage10'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(formFromRecord(null))
    setError(null)
    setDialogOpen(true)
  }

  const openEdit = (record: Stage10ChangeRecord) => {
    setEditing(record)
    setForm(formFromRecord(record))
    setError(null)
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        initiator: form.initiator.trim(),
        changed_elements: form.changed_elements.trim(),
        impact_down: form.impact_down.trim(),
        impact_up: form.impact_up.trim(),
        change_class: form.change_class,
        repeated_stages: parseList(form.repeated_stages),
        repeated_scenarios: parseList(form.repeated_scenarios),
        version: form.version.trim(),
        regulator_decision: form.regulator_decision.trim(),
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage10ChangeRecord>(`/projects/${projectId}/stage10/change-records/${editing.id}`, payload)
      }
      return api.post<Stage10ChangeRecord>(`/projects/${projectId}/stage10/change-records`, payload)
    },
    onSuccess: () => {
      invalidate()
      setDialogOpen(false)
      toast.success(editing ? 'Запись изменения обновлена' : 'Запись изменения добавлена')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить изменение'
      setError(message)
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (record: Stage10ChangeRecord) =>
      api.delete(`/projects/${projectId}/stage10/change-records/${record.id}`),
    onSuccess: () => {
      invalidate()
      setDeleting(null)
      toast.success('Запись изменения удалена')
    },
    onError: (cause) => {
      setDeleting(null)
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось удалить запись')
    },
  })

  const update = <K extends keyof ChangeFormState>(key: K, value: ChangeFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const columns = useMemo<DataTableColumn<Stage10ChangeRecord>[]>(() => {
    const base: DataTableColumn<Stage10ChangeRecord>[] = [
      { key: 'number', header: '№', render: (row) => row.number, sortValue: (row) => row.number },
      { key: 'initiator', header: 'Инициатор', render: (row) => row.initiator || '–' },
      { key: 'changed', header: 'Изменённые элементы', render: (row) => row.changed_elements || '–' },
      {
        key: 'down',
        header: 'Область влияния вниз',
        render: (row) => row.impact_down || '–',
      },
      { key: 'up', header: 'Область влияния вверх', render: (row) => row.impact_up || '–' },
      {
        key: 'class',
        header: 'Класс изменения',
        render: (row) => (
          <Badge variant={row.change_class === 'major' ? 'destructive' : row.change_class === 'medium' ? 'secondary' : 'muted'}>
            {row.change_class_label || CHANGE_CLASS_LABELS[row.change_class] || row.change_class}
          </Badge>
        ),
        sortValue: (row) => row.change_class,
      },
      {
        key: 'stages',
        header: 'Повторённые этапы',
        render: (row) => (row.repeated_stages.length ? row.repeated_stages.join(', ') : '–'),
      },
      {
        key: 'scenarios',
        header: 'Сценарии области влияния',
        render: (row) => (row.repeated_scenarios.length ? row.repeated_scenarios.join(', ') : '–'),
      },
      { key: 'version', header: 'Версия', render: (row) => row.version || '–' },
      { key: 'regulator', header: 'Решение регулятора', render: (row) => row.regulator_decision || '–' },
    ]
    if (!canEdit) return base
    base.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label={`Редактировать изменение ${row.number}`} onClick={() => openEdit(row)}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" aria-label={`Удалить изменение ${row.number}`} onClick={() => setDeleting(row)}>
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
        <AlertTitle>Не удалось загрузить управление изменениями</AlertTitle>
        <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Управление изменениями (форма 10.8)</CardTitle>
            <CardDescription>
              Область влияния определяется по трассировочной матрице: вниз – зависимые утверждения, границы, сценарии,
              карты и представления; вверх – цели аргумента и уверенность. Старший класс требует этапов 5–9 и повторного
              одобрения до ввода.
            </CardDescription>
          </div>
          {canEdit ? (
            <Button onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" />
              Добавить изменение
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          <DataTable
            data={listQuery.data ?? []}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по изменениям…"
            searchValue={(row) => `${row.initiator} ${row.changed_elements} ${row.change_class} ${row.version}`}
            emptyTitle="Изменения не зарегистрированы"
            emptyDescription="Зарегистрируйте инициатор, класс и область влияния изменения."
            minWidthClassName="min-w-[1200px]"
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Редактирование изменения' : 'Новая запись изменения'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Инициатор" htmlFor="chg-initiator">
              <Input
                id="chg-initiator"
                value={form.initiator}
                onChange={(event) => update('initiator', event.target.value)}
                placeholder="Эксплуатационные данные, происшествие, модернизация…"
              />
            </FormField>
            <FormField label="Класс изменения" htmlFor="chg-class" required>
              <Select
                id="chg-class"
                value={form.change_class}
                onChange={(event) => {
                  const next = event.target.value
                  setForm((current) => ({
                    ...current,
                    change_class: next,
                    repeated_stages: (CHANGE_CLASS_STAGES[next] ?? []).join(', '),
                  }))
                }}
              >
                {CHANGE_CLASS_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {CHANGE_CLASS_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Изменённые элементы" htmlFor="chg-elements" className="sm:col-span-2">
              <Textarea
                id="chg-elements"
                rows={2}
                value={form.changed_elements}
                onChange={(event) => update('changed_elements', event.target.value)}
              />
            </FormField>
            <FormField label="Область влияния вниз" htmlFor="chg-down">
              <Textarea
                id="chg-down"
                rows={2}
                value={form.impact_down}
                onChange={(event) => update('impact_down', event.target.value)}
              />
            </FormField>
            <FormField label="Область влияния вверх" htmlFor="chg-up">
              <Textarea
                id="chg-up"
                rows={2}
                value={form.impact_up}
                onChange={(event) => update('impact_up', event.target.value)}
              />
            </FormField>
            <FormField label="Повторённые этапы" htmlFor="chg-stages" hint="Коды через запятую">
              <Input
                id="chg-stages"
                value={form.repeated_stages}
                onChange={(event) => update('repeated_stages', event.target.value)}
              />
            </FormField>
            <FormField label="Сценарии области влияния" htmlFor="chg-scenarios" hint="Коды через запятую">
              <Input
                id="chg-scenarios"
                value={form.repeated_scenarios}
                onChange={(event) => update('repeated_scenarios', event.target.value)}
              />
            </FormField>
            <FormField label="Версия" htmlFor="chg-version">
              <Input id="chg-version" value={form.version} onChange={(event) => update('version', event.target.value)} />
            </FormField>
            <FormField label="Решение регулятора" htmlFor="chg-regulator">
              <Input
                id="chg-regulator"
                value={form.regulator_decision}
                onChange={(event) => update('regulator_decision', event.target.value)}
              />
            </FormField>
            <FormField label="Примечания" htmlFor="chg-notes" className="sm:col-span-2">
              <Textarea id="chg-notes" rows={2} value={form.notes} onChange={(event) => update('notes', event.target.value)} />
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
        title="Удалить запись изменения?"
        description={deleting ? `Изменение № ${deleting.number} будет удалено.` : ''}
        confirmLabel="Удалить"
        onConfirm={async () => {
          if (deleting) await deleteMutation.mutateAsync(deleting)
        }}
      />
    </div>
  )
}
