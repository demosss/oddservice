import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api, ApiError } from '@/lib/api'
import type { Stakeholder } from '@/types'

import { StakeholderClassBadge } from './StakeholderClassBadge'
import { StakeholderDialog } from './StakeholderDialog'
import { STAKEHOLDER_CLASS_LABELS } from './stage2'

interface StakeholdersTabProps {
  projectId: number
  canEdit: boolean
}

export function StakeholdersTab({ projectId, canEdit }: StakeholdersTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stakeholder | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stakeholder | null>(null)

  const stakeholdersQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'stakeholders'],
    queryFn: () => api.get<Stakeholder[]>(`/projects/${projectId}/stage2/stakeholders`),
  })

  const stakeholders = useMemo(
    () => stakeholdersQuery.data ?? [],
    [stakeholdersQuery.data],
  )

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage2'] })
  }

  const deleteMutation = useMutation({
    mutationFn: (stakeholderId: number) =>
      api.delete(`/stage2/stakeholders/${stakeholderId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Заинтересованная сторона удалена')
      invalidate()
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить сторону',
      )
    },
  })

  const openCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (stakeholder: Stakeholder) => {
    setEditing(stakeholder)
    setDialogOpen(true)
  }

  const columns: DataTableColumn<Stakeholder>[] = [
    {
      key: 'name',
      header: 'Сторона',
      render: (row) => <span className="text-sm font-medium">{row.name}</span>,
      sortValue: (row) => row.name,
    },
    {
      key: 'source',
      header: 'Источник',
      render: (row) => <span className="text-sm">{row.source || '–'}</span>,
      sortValue: (row) => row.source,
      className: 'max-w-xs',
    },
    {
      key: 'power',
      header: 'Власть',
      render: (row) => <span className="text-sm">{row.power}</span>,
      sortValue: (row) => row.power,
    },
    {
      key: 'legitimacy',
      header: 'Легитимность',
      render: (row) => <span className="text-sm">{row.legitimacy}</span>,
      sortValue: (row) => row.legitimacy,
    },
    {
      key: 'urgency',
      header: 'Срочность',
      render: (row) => <span className="text-sm">{row.urgency}</span>,
      sortValue: (row) => row.urgency,
    },
    {
      key: 'significance',
      header: 'Значимость',
      render: (row) => <span className="text-sm">{row.significance.toFixed(3)}</span>,
      sortValue: (row) => row.significance,
    },
    {
      key: 'class',
      header: 'Класс',
      render: (row) => <StakeholderClassBadge stakeholderClass={row.stakeholder_class} />,
      sortValue: (row) => STAKEHOLDER_CLASS_LABELS[row.stakeholder_class] ?? row.stakeholder_class,
    },
    {
      key: 'views',
      header: 'Требуемые представления',
      render: (row) => (
        <span className="text-sm">
          {row.required_views.length ? row.required_views.join(', ') : '–'}
        </span>
      ),
      sortValue: (row) => row.required_views.join(', '),
      className: 'max-w-xs',
    },
    {
      key: 'questions',
      header: 'Вопросы',
      render: (row) => <span className="text-sm">{row.questions || '–'}</span>,
      sortValue: (row) => row.questions,
      className: 'max-w-xs',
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
            aria-label={`Редактировать сторону ${row.name}`}
            onClick={() => openEdit(row)}
            disabled={!canEdit}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить сторону ${row.name}`}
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
      <div>
        <h2 className="text-lg font-semibold">Заинтересованные стороны (форма 2.6)</h2>
        <p className="text-sm text-muted-foreground">
          Оценка по модели Митчелла: власть, легитимность и срочность от 0 до 3. Значимость
          равна (власть + легитимность + срочность) / 9, класс определяется по числу
          выраженных признаков.
        </p>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять реестр заинтересованных сторон могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      {stakeholdersQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить заинтересованные стороны</AlertTitle>
          <AlertDescription>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => stakeholdersQuery.refetch()}
            >
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <DataTable
              data={stakeholders}
              pageSize={20}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по заинтересованным сторонам…"
              searchValue={(row) =>
                [
                  row.name,
                  row.source,
                  String(row.power),
                  String(row.legitimacy),
                  String(row.urgency),
                  row.significance.toFixed(3),
                  STAKEHOLDER_CLASS_LABELS[row.stakeholder_class] ?? row.stakeholder_class,
                  row.required_views.join(' '),
                  row.questions,
                ].join(' ')
              }
              emptyTitle="Заинтересованные стороны не добавлены"
              emptyDescription="Добавьте адресатов требований, органы допуска и участников эксплуатации."
              minWidthClassName="min-w-[1200px]"
              toolbar={
                <Button type="button" size="sm" onClick={openCreate} disabled={!canEdit}>
                  <Plus className="h-4 w-4" />
                  Добавить сторону
                </Button>
              }
            />
          </CardContent>
        </Card>
      )}

      <StakeholderDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setEditing(null)
        }}
        projectId={projectId}
        initial={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить заинтересованную сторону?"
        description={
          deleteTarget
            ? `Сторона «${deleteTarget.name}» будет удалена из реестра.`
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
