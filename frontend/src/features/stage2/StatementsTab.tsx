import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { formatCondition, type ConditionParameter } from '@/lib/conditions'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api, ApiError } from '@/lib/api'
import type {
  Classification,
  ClassificationDetail,
  NormativeGroup,
  NormativeRequirement,
  NormativeStatement,
} from '@/types'

import { StatementDialog } from './StatementDialog'
import { BOUNDARY_CLASS_LABELS } from './stage2'

interface StatementsTabProps {
  projectId: number
  canEdit: boolean
}

function thresholdText(row: NormativeStatement): string {
  if (!row.implicit_thresholds.length) return '–'
  return row.implicit_thresholds
    .map((item) => `${item.name} – ${item.meaning} (этап ${item.stage})`)
    .join('; ')
}

export function StatementsTab({ projectId, canEdit }: StatementsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<NormativeStatement | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<NormativeStatement | null>(null)

  const statementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'statements'],
    queryFn: () =>
      api.get<NormativeStatement[]>(`/projects/${projectId}/stage2/statements`),
  })

  const requirementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'requirements'],
    queryFn: () =>
      api.get<NormativeRequirement[]>(`/projects/${projectId}/stage2/requirements`),
  })

  const groupQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'normative-group'],
    queryFn: () =>
      api.get<NormativeGroup>(`/projects/${projectId}/stage2/normative-group`),
  })

  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })

  const activeClassification = useMemo(() => {
    const items = [...(classificationsQuery.data ?? [])]
    items.sort(
      (first, second) =>
        second.updated_at.localeCompare(first.updated_at) || second.id - first.id,
    )
    return items[0] ?? null
  }, [classificationsQuery.data])

  const classificationDetailQuery = useQuery({
    queryKey: [
      'project',
      projectId,
      'stage2',
      'classification',
      activeClassification?.id,
    ],
    queryFn: () =>
      api.get<ClassificationDetail>(`/classifications/${activeClassification?.id}`),
    enabled: Boolean(activeClassification),
  })

  const statements = useMemo(() => statementsQuery.data ?? [], [statementsQuery.data])
  const requirements = useMemo(
    () => requirementsQuery.data ?? [],
    [requirementsQuery.data],
  )
  const parameters = useMemo<ConditionParameter[]>(
    () => classificationDetailQuery.data?.parameters ?? [],
    [classificationDetailQuery.data],
  )
  const allowedModes = groupQuery.data?.allowed_modes ?? []

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage2'] })
  }

  const deleteMutation = useMutation({
    mutationFn: (statementId: number) => api.delete(`/stage2/statements/${statementId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Утверждение удалено')
      invalidate()
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить утверждение',
      )
    },
  })

  const openCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (statement: NormativeStatement) => {
    setEditing(statement)
    setDialogOpen(true)
  }

  const columns: DataTableColumn<NormativeStatement>[] = [
    {
      key: 'code',
      header: 'Код утверждения',
      render: (row) => <span className="font-mono text-sm">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'requirement',
      header: 'Требование-источник',
      render: (row) => (
        <span className="font-mono text-sm">{row.requirement_code || '–'}</span>
      ),
      sortValue: (row) => row.requirement_code ?? '',
    },
    {
      key: 'expression',
      header: 'Выражение условия',
      render: (row) => (
        <span className="text-sm">{formatCondition(row.expression, parameters)}</span>
      ),
      sortValue: (row) => formatCondition(row.expression, parameters),
      className: 'max-w-sm',
    },
    {
      key: 'modes',
      header: 'Режимы управления',
      render: (row) => (
        <span className="text-sm">{row.modes.length ? row.modes.join(', ') : '–'}</span>
      ),
      sortValue: (row) => row.modes.join(', '),
    },
    {
      key: 'scope',
      header: 'Область действия: функции',
      render: (row) => (
        <span className="text-sm">
          {row.scope_functions.length ? row.scope_functions.join(', ') : '–'}
        </span>
      ),
      sortValue: (row) => row.scope_functions.join(', '),
      className: 'max-w-xs',
    },
    {
      key: 'boundary',
      header: 'Класс границы',
      render: (row) => (
        <Badge variant={row.boundary_class === 'жёсткая' ? 'destructive' : 'secondary'}>
          {BOUNDARY_CLASS_LABELS[row.boundary_class] ?? row.boundary_class}
        </Badge>
      ),
      sortValue: (row) => row.boundary_class,
    },
    {
      key: 'thresholds',
      header: 'Параметры неявных порогов',
      render: (row) => <span className="text-sm">{thresholdText(row)}</span>,
      sortValue: (row) => thresholdText(row),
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
            aria-label={`Редактировать утверждение ${row.code}`}
            onClick={() => openEdit(row)}
            disabled={!canEdit}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить утверждение ${row.code}`}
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
        <h2 className="text-lg font-semibold">Нормативные утверждения ОЭП (форма 2.3)</h2>
        <p className="text-sm text-muted-foreground">
          Требования-условия категорий Б и В переводятся в утверждения ОЭП с выражением
          условия, областью действия по режимам и функциям и предварительным классом границы.
        </p>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять утверждения ОЭП могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      {parameters.length === 0 ? (
        <Alert>
          <AlertTitle>В классификации нет параметров</AlertTitle>
          <AlertDescription>
            Для записи выражения условия нужны параметры активной классификации проекта.
            Добавьте параметры в разделе классификации или через реестр требований.
          </AlertDescription>
        </Alert>
      ) : null}

      {statementsQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить утверждения ОЭП</AlertTitle>
          <AlertDescription>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => statementsQuery.refetch()}
            >
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <DataTable
              data={statements}
              pageSize={20}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по утверждениям…"
              searchValue={(row) =>
                [
                  row.code,
                  row.requirement_code ?? '',
                  formatCondition(row.expression, parameters),
                  row.modes.join(' '),
                  row.scope_functions.join(' '),
                  BOUNDARY_CLASS_LABELS[row.boundary_class] ?? row.boundary_class,
                  thresholdText(row),
                  row.notes,
                ].join(' ')
              }
              emptyTitle="Утверждения ОЭП не созданы"
              emptyDescription="Создайте утверждение из требования-условия категории Б или В."
              minWidthClassName="min-w-[1300px]"
              toolbar={
                <Button type="button" size="sm" onClick={openCreate} disabled={!canEdit}>
                  <Plus className="h-4 w-4" />
                  Добавить утверждение
                </Button>
              }
            />
          </CardContent>
        </Card>
      )}

      <StatementDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setEditing(null)
        }}
        projectId={projectId}
        requirements={requirements}
        parameters={parameters}
        allowedModes={allowedModes}
        initial={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить утверждение ОЭП?"
        description={
          deleteTarget
            ? `Утверждение ${deleteTarget.code} будет удалено. Связанное требование вернётся в состояние «Не обработано».`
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
