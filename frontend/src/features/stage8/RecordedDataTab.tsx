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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage8RecordedData, Stage8Specification } from '@/types'

import { RECORDED_GROUP_LABELS, RECORDED_GROUP_OPTIONS } from './stage8'

interface RecordedDataTabProps {
  projectId: number
  canEdit: boolean
}

interface RecordedFormState {
  group: string
  composition: string
  frequency: string
  spec_version: string
  monitor_version: string
  purpose: string
  retention: string
  notes: string
}

function formFromRecord(row: Stage8RecordedData | null, specVersion: string): RecordedFormState {
  return {
    group: row?.group ?? 'toe',
    composition: row?.composition ?? '',
    frequency: row?.frequency ?? '1 Гц',
    spec_version: row?.spec_version ?? specVersion,
    monitor_version: row?.monitor_version ?? specVersion,
    purpose: row?.purpose ?? 'свидетельство',
    retention: row?.retention ?? 'Срок эксплуатации',
    notes: row?.notes ?? '',
  }
}

interface RecordedDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  specId: number
  specVersion: string
  editing: Stage8RecordedData | null
  onSaved: () => void
}

export function RecordedDialog({
  open,
  onOpenChange,
  projectId,
  specId,
  specVersion,
  editing,
  onSaved,
}: RecordedDialogProps) {
  const [form, setForm] = useState<RecordedFormState>(() => formFromRecord(editing, specVersion))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setForm(formFromRecord(editing, specVersion))
      setError(null)
    }
  }, [open, editing, specVersion])

  const update = <K extends keyof RecordedFormState>(key: K, value: RecordedFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        group: form.group,
        composition: form.composition.trim(),
        frequency: form.frequency.trim(),
        spec_version: form.spec_version.trim(),
        monitor_version: form.monitor_version.trim(),
        purpose: form.purpose.trim(),
        retention: form.retention.trim(),
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage8RecordedData>(
          `/projects/${projectId}/stage8/recorded-data/${editing.id}`,
          payload,
        )
      }
      return api.post<Stage8RecordedData>(
        `/projects/${projectId}/stage8/specification/${specId}/recorded-data`,
        payload,
      )
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success('Группа данных сохранена')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить группу данных'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Изменение группы данных' : 'Новая группа данных'}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Группа данных" htmlFor="recorded-group" required>
            <Select
              id="recorded-group"
              value={form.group}
              onChange={(event) => update('group', event.target.value)}
              disabled={Boolean(editing)}
            >
              {RECORDED_GROUP_OPTIONS.map((group) => (
                <option key={group} value={group}>
                  {RECORDED_GROUP_LABELS[group]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Частота" htmlFor="recorded-frequency" required>
            <Input
              id="recorded-frequency"
              value={form.frequency}
              onChange={(event) => update('frequency', event.target.value)}
            />
          </FormField>
          <FormField label="Состав" htmlFor="recorded-composition" className="sm:col-span-2" required>
            <Textarea
              id="recorded-composition"
              value={form.composition}
              onChange={(event) => update('composition', event.target.value)}
              rows={2}
            />
          </FormField>
          <FormField label="Версия спецификации" htmlFor="recorded-spec-version">
            <Input
              id="recorded-spec-version"
              value={form.spec_version}
              onChange={(event) => update('spec_version', event.target.value)}
            />
          </FormField>
          <FormField label="Версия монитора" htmlFor="recorded-monitor-version">
            <Input
              id="recorded-monitor-version"
              value={form.monitor_version}
              onChange={(event) => update('monitor_version', event.target.value)}
            />
          </FormField>
          <FormField label="Назначение" htmlFor="recorded-purpose" hint="свидетельство, калибровка, датасет МО">
            <Input
              id="recorded-purpose"
              value={form.purpose}
              onChange={(event) => update('purpose', event.target.value)}
            />
          </FormField>
          <FormField label="Срок хранения" htmlFor="recorded-retention">
            <Input
              id="recorded-retention"
              value={form.retention}
              onChange={(event) => update('retention', event.target.value)}
            />
          </FormField>
          <FormField label="Примечание" htmlFor="recorded-notes" className="sm:col-span-2">
            <Textarea
              id="recorded-notes"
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
            Сохранить группу
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function RecordedDataTab({ projectId, canEdit }: RecordedDataTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage8RecordedData | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage8RecordedData | null>(null)

  const specQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'specification'],
    queryFn: () => api.get<Stage8Specification | null>(`/projects/${projectId}/stage8/specification`),
  })
  const specification = specQuery.data ?? null
  const specId = specification?.id

  const recordedQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'recorded-data', specId],
    queryFn: () =>
      api.get<Stage8RecordedData[]>(
        `/projects/${projectId}/stage8/specification/${specId}/recorded-data`,
      ),
    enabled: Boolean(specId),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
  }

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage8/recorded-data/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Группа данных удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить группу данных')
    },
  })

  const rows = useMemo(() => recordedQuery.data ?? [], [recordedQuery.data])

  const columns: DataTableColumn<Stage8RecordedData>[] = [
    {
      key: 'group',
      header: 'Группа данных',
      render: (row) => row.group_label || RECORDED_GROUP_LABELS[row.group] || row.group,
      sortValue: (row) => row.group,
    },
    { key: 'composition', header: 'Состав', render: (row) => <span className="text-xs">{row.composition}</span> },
    { key: 'frequency', header: 'Частота', render: (row) => row.frequency },
    {
      key: 'versions',
      header: 'Версии (спецификация, монитор)',
      render: (row) => (
        <span className="font-mono text-xs">
          {row.spec_version || '–'} / {row.monitor_version || '–'}
        </span>
      ),
    },
    { key: 'purpose', header: 'Назначение', render: (row) => row.purpose || '–' },
    { key: 'retention', header: 'Срок хранения', render: (row) => row.retention || '–' },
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
            <CardTitle className="text-base">Регистрация данных (шаг 8.5, форма 8.5)</CardTitle>
            <CardDescription>
              Состав и частота регистрируемых данных по группам ТОЭ, монитор, события, оператор и
              система. Версии спецификации и монитора фиксируются с каждым набором данных.
            </CardDescription>
          </div>
          {canEdit && specification ? (
            <Button
              type="button"
              onClick={() => {
                setEditing(null)
                setDialogOpen(true)
              }}
            >
              <Plus className="h-4 w-4" />
              Добавить группу
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {specQuery.isLoading || recordedQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : !specification ? (
          <Alert>
            <AlertTitle>Спецификация не создана</AlertTitle>
            <AlertDescription>
              Создайте черновик на вкладке «Спецификация», чтобы задать состав регистрируемых данных.
            </AlertDescription>
          </Alert>
        ) : (
          <DataTable
            data={rows}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по группам данных…"
            searchValue={(row) => [row.group_label, row.composition, row.purpose].join(' ')}
            emptyTitle="Состав регистрируемых данных не задан"
            emptyDescription="Добавьте группы ТОЭ, монитора, событий, оператора и системы."
            minWidthClassName="min-w-[1000px]"
          />
        )}
      </CardContent>

      {specification ? (
        <RecordedDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          projectId={projectId}
          specId={specification.id}
          specVersion={specification.version}
          editing={editing}
          onSaved={invalidate}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Удалить группу данных?"
        description={
          deleteTarget
            ? `Группа «${deleteTarget.group_label}» будет удалена из состава регистрируемых данных.`
            : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </Card>
  )
}
