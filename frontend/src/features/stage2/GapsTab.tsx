import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api, ApiError } from '@/lib/api'
import type { NormativeGap, NormativeRequirement } from '@/types'

import { GapDialog } from './GapDialog'
import { GAP_DECISION_LABELS, GAP_STATUS_LABELS } from './stage2'

interface GapsTabProps {
  projectId: number
  canEdit: boolean
}

function exclusionsText(row: NormativeGap): string {
  if (!row.tod_exclusions.length) return '–'
  return row.tod_exclusions
    .map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
    .join('; ')
}

export function GapsTab({ projectId, canEdit }: GapsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<NormativeGap | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<NormativeGap | null>(null)

  const gapsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'gaps'],
    queryFn: () => api.get<NormativeGap[]>(`/projects/${projectId}/stage2/gaps`),
  })

  const requirementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'requirements'],
    queryFn: () =>
      api.get<NormativeRequirement[]>(`/projects/${projectId}/stage2/requirements`),
  })

  const gaps = useMemo(() => gapsQuery.data ?? [], [gapsQuery.data])
  const requirements = useMemo(
    () => requirementsQuery.data ?? [],
    [requirementsQuery.data],
  )
  const excludedTotal = useMemo(
    () => gaps.reduce((total, gap) => total + gap.tod_exclusions.length, 0),
    [gaps],
  )

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage2'] })
  }

  const deleteMutation = useMutation({
    mutationFn: (gapId: number) => api.delete(`/stage2/gaps/${gapId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Пробел удалён')
      invalidate()
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить пробел')
    },
  })

  const openCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (gap: NormativeGap) => {
    setEditing(gap)
    setDialogOpen(true)
  }

  const columns: DataTableColumn<NormativeGap>[] = [
    {
      key: 'code',
      header: 'Код пробела',
      render: (row) => <span className="font-mono text-sm">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'requirement',
      header: 'Требование',
      render: (row) => (
        <span className="font-mono text-sm">{row.requirement_code || '–'}</span>
      ),
      sortValue: (row) => row.requirement_code ?? '',
    },
    {
      key: 'obstacle',
      header: 'Суть препятствия',
      render: (row) => <span className="text-sm">{row.obstacle || '–'}</span>,
      sortValue: (row) => row.obstacle,
      className: 'max-w-xs',
    },
    {
      key: 'assumption',
      header: 'Допущение',
      render: (row) => (
        <div className="space-y-1">
          <span className="text-sm">{row.assumption || '–'}</span>
          {row.assumption ? (
            <Badge variant={row.assumption_agreed ? 'default' : 'secondary'}>
              {row.assumption_agreed ? 'Согласовано' : 'Предварительно'}
            </Badge>
          ) : null}
        </div>
      ),
      sortValue: (row) => row.assumption,
      className: 'max-w-xs',
    },
    {
      key: 'impact',
      header: 'Влияние',
      render: (row) => <span className="text-sm">{row.impact || '–'}</span>,
      sortValue: (row) => row.impact,
      className: 'max-w-xs',
    },
    {
      key: 'decision',
      header: 'Решение',
      render: (row) => (
        <span className="text-sm">
          {row.decision_title || GAP_DECISION_LABELS[row.decision] || row.decision}
        </span>
      ),
      sortValue: (row) => row.decision,
    },
    {
      key: 'proposal',
      header: 'Предложение по изменению нормы',
      render: (row) => <span className="text-sm">{row.proposal || '–'}</span>,
      sortValue: (row) => row.proposal,
      className: 'max-w-xs',
    },
    {
      key: 'exclusions',
      header: 'Исключаемые условия ЦОЭ′',
      render: (row) => <span className="text-sm">{exclusionsText(row)}</span>,
      sortValue: (row) => exclusionsText(row),
      className: 'max-w-xs',
    },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => (
        <Badge variant={row.status === 'open' ? 'secondary' : 'muted'}>
          {GAP_STATUS_LABELS[row.status] ?? row.status}
        </Badge>
      ),
      sortValue: (row) => row.status,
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
            aria-label={`Редактировать пробел ${row.code}`}
            onClick={() => openEdit(row)}
            disabled={!canEdit}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить пробел ${row.code}`}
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
        <h2 className="text-lg font-semibold">Пробелы и допущения (форма 2.5)</h2>
        <p className="text-sm text-muted-foreground">
          Препятствия, решения, влияние на ЦОЭ, функции и режимы, предложения по изменению
          нормы и исключаемые условия ЦОЭ′.
        </p>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять реестр пробелов могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-4 pt-4 text-sm">
          <span className="font-medium">ЦОЭ′: исключено условий {excludedTotal}.</span>
          <span className="text-muted-foreground">
            Формула: ЦОЭ′ = ЦОЭ \ условия препятствия. Исключения передаются на этап 3.
          </span>
        </CardContent>
      </Card>

      {gapsQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить реестр пробелов</AlertTitle>
          <AlertDescription>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => gapsQuery.refetch()}
            >
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <DataTable
              data={gaps}
              pageSize={20}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по пробелам и допущениям…"
              searchValue={(row) =>
                [
                  row.code,
                  row.requirement_code ?? '',
                  row.obstacle,
                  row.assumption,
                  row.assumption_agreed ? 'согласовано' : 'предварительно',
                  row.impact,
                  row.decision_title ?? GAP_DECISION_LABELS[row.decision] ?? row.decision,
                  row.proposal,
                  exclusionsText(row),
                  GAP_STATUS_LABELS[row.status] ?? row.status,
                ].join(' ')
              }
              emptyTitle="Реестр пробелов пуст"
              emptyDescription="Зафиксируйте препятствия, допущения и решения по требованиям категорий А и В."
              minWidthClassName="min-w-[1500px]"
              toolbar={
                <Button type="button" size="sm" onClick={openCreate} disabled={!canEdit}>
                  <Plus className="h-4 w-4" />
                  Добавить пробел
                </Button>
              }
            />
          </CardContent>
        </Card>
      )}

      <GapDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setEditing(null)
        }}
        projectId={projectId}
        requirements={requirements}
        initial={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить запись о пробеле?"
        description={
          deleteTarget ? `Пробел ${deleteTarget.code} будет удалён из реестра.` : undefined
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
