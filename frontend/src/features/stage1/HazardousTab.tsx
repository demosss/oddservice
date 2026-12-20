import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { api, ApiError } from '@/lib/api'
import type { HazardousCondition, Parameter } from '@/types'

import { HazardousConditionDialog } from './HazardousConditionDialog'
import { formatHazardousTerm } from './stage1'

interface HazardousTabProps {
  projectId: number
  classificationId: number
  canEdit: boolean
  onChanged: () => void
}

export function HazardousTab({ classificationId, canEdit, onChanged }: HazardousTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<HazardousCondition | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<HazardousCondition | null>(null)

  const hazardousQuery = useQuery({
    queryKey: ['classification', classificationId, 'hazardous'],
    queryFn: () =>
      api.get<HazardousCondition[]>(`/classifications/${classificationId}/hazardous-conditions`),
  })

  const parametersQuery = useQuery({
    queryKey: ['classification', classificationId, 'parameters'],
    queryFn: () => api.get<Parameter[]>(`/classifications/${classificationId}/parameters`),
  })

  const parameters = useMemo(
    () => (parametersQuery.data ?? []).filter((parameter) => parameter.level > 0),
    [parametersQuery.data],
  )

  const deleteMutation = useMutation({
    mutationFn: (hazardousId: number) => api.delete(`/hazardous-conditions/${hazardousId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Опасное сочетание удалено')
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId, 'hazardous'] })
      onChanged()
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить опасное сочетание')
    },
  })

  const openCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (record: HazardousCondition) => {
    setEditing(record)
    setDialogOpen(true)
  }

  const columns: DataTableColumn<HazardousCondition>[] = [
    {
      key: 'number',
      header: '№',
      render: (row) => <span className="font-mono">{row.number}</span>,
      sortValue: (row) => row.number,
    },
    {
      key: 'conditions',
      header: 'Условие (значения параметров П₁, …, Пk)',
      render: (row) => (
        <span className="text-sm">
          {row.conditions.map((term) => formatHazardousTerm(term)).join(' и ')}
        </span>
      ),
      sortValue: (row) => row.conditions.map((term) => formatHazardousTerm(term)).join(' и '),
      className: 'max-w-sm',
    },
    {
      key: 'constraint',
      header: 'Ограничение',
      render: (row) => <span className="text-sm">{row.constraint_text}</span>,
      sortValue: (row) => row.constraint_text,
    },
    {
      key: 'mechanism',
      header: 'Обоснование (механизм)',
      render: (row) => (
        <div className="space-y-1 text-sm">
          {row.mechanism ? <p>{row.mechanism}</p> : null}
          {row.justification ? (
            <p className={row.mechanism ? 'text-xs text-muted-foreground' : undefined}>{row.justification}</p>
          ) : null}
        </div>
      ),
      sortValue: (row) => `${row.mechanism} ${row.justification}`,
    },
    {
      key: 'source',
      header: 'Источник',
      render: (row) => <span className="text-sm text-muted-foreground">{row.source || '–'}</span>,
      sortValue: (row) => row.source,
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Редактировать опасное сочетание ${row.number}`}
            onClick={() => openEdit(row)}
            disabled={!canEdit}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить опасное сочетание ${row.number}`}
            onClick={() => setDeleteTarget(row)}
            disabled={!canEdit}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Опасные сочетания условий (форма 1.5)</h2>
          <p className="text-sm text-muted-foreground">
            Сочетания, безопасные по отдельности, но опасные вместе. Ограничение без механизма не
            принимается.
          </p>
        </div>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять опасные сочетания могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      {hazardousQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить опасные сочетания</AlertTitle>
          <AlertDescription>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => hazardousQuery.refetch()}>
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <DataTable
          data={hazardousQuery.data ?? []}
          columns={columns}
          getRowKey={(row) => row.id}
          searchPlaceholder="Поиск по опасным сочетаниям…"
          searchValue={(row) =>
            [
              row.number,
              ...row.conditions.map((term) => formatHazardousTerm(term)),
              row.constraint_text,
              row.mechanism,
              row.justification,
              row.source,
            ].join(' ')
          }
          emptyTitle="Опасные сочетания не добавлены"
          emptyDescription="Добавьте сочетания условий с ограничением и обоснованием механизмом."
          toolbar={
            <Button type="button" size="sm" onClick={openCreate} disabled={!canEdit}>
              <Plus className="h-4 w-4" />
              Добавить сочетание
            </Button>
          }
        />
      )}

      <HazardousConditionDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setEditing(null)
        }}
        classificationId={classificationId}
        parameters={parameters}
        initial={editing}
        onSaved={() => {
          onChanged()
          if (hazardousQuery.data === undefined) hazardousQuery.refetch()
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить опасное сочетание?"
        description={
          deleteTarget
            ? `Сочетание № ${deleteTarget.number} будет удалено без возможности восстановления.`
            : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}
