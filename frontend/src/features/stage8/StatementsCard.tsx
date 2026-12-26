import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api, ApiError } from '@/lib/api'
import { formatCondition, type ConditionParameter } from '@/lib/conditions'
import type { Stage5Pair, Stage8Specification, Stage8Statement } from '@/types'

import { StatementDialog } from './StatementDialog'
import { KIND_LABELS, formatSourceRef } from './stage8'

interface StatementsCardProps {
  projectId: number
  specification: Stage8Specification
  pairs: Stage5Pair[]
  parameters: ConditionParameter[]
  canEdit: boolean
  /** Код утверждения, которое нужно открыть для исправления (переход из отчёта проверок). */
  editCode: string | null
  onEditHandled: () => void
}

export function StatementsCard({
  projectId,
  specification,
  pairs,
  parameters,
  canEdit,
  editCode,
  onEditHandled,
}: StatementsCardProps) {
  const queryClient = useQueryClient()
  const statements = useMemo(() => specification.statements ?? [], [specification.statements])
  const editable = canEdit && specification.status === 'draft'
  const [dialogOpen, setDialogOpen] = useState(false)
  const [dialogKey, setDialogKey] = useState(0)
  const [editing, setEditing] = useState<Stage8Statement | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage8Statement | null>(null)

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
  }

  const openDialog = useCallback((statement: Stage8Statement | null) => {
    setEditing(statement)
    setDialogKey((value) => value + 1)
    setDialogOpen(true)
  }, [])

  useEffect(() => {
    if (!editCode) return
    const target = statements.find((item) => item.code === editCode)
    if (target && editable) {
      openDialog(target)
    }
    onEditHandled()
  }, [editCode, statements, editable, openDialog, onEditHandled])

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage8/spec-statements/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Утверждение удалено')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить утверждение')
    },
  })

  const columns: DataTableColumn<Stage8Statement>[] = [
    {
      key: 'pair',
      header: 'Пара (функция × фаза)',
      render: (row) => `${row.function_code} × ${row.phase_code}`,
      sortValue: (row) => `${row.function_code} ${row.phase_code}`,
    },
    { key: 'code', header: 'Код', render: (row) => row.code, sortValue: (row) => row.code },
    {
      key: 'expression',
      header: 'Утверждение',
      render: (row) => (
        <span className="text-sm">{formatCondition(row.expression, parameters)}</span>
      ),
    },
    {
      key: 'kind',
      header: 'Вид',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <span>{KIND_LABELS[row.kind] ?? row.kind}</span>
          {row.mode ? <Badge variant="secondary">{row.mode}</Badge> : null}
        </div>
      ),
      sortValue: (row) => row.kind,
    },
    {
      key: 'class',
      header: 'Класс',
      render: (row) => row.boundary_class || '–',
      sortValue: (row) => row.boundary_class,
    },
    {
      key: 'strategy',
      header: 'Стратегия',
      render: (row) => row.strategy || '–',
      sortValue: (row) => row.strategy,
    },
    {
      key: 'control',
      header: 'Способ контроля',
      render: (row) => row.control_method || '–',
      sortValue: (row) => row.control_method,
    },
    {
      key: 'source',
      header: 'Источник обоснования',
      render: (row) =>
        row.source_ref ? (
          formatSourceRef(row.source_ref)
        ) : (
          <span className="text-destructive">Не указан</span>
        ),
      sortValue: (row) => formatSourceRef(row.source_ref),
    },
  ]
  if (editable) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => openDialog(row)}>
            Изменить
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setDeleteTarget(row)}>
            Удалить
          </Button>
        </div>
      ),
    })
  }

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Утверждения спецификации (форма 8.2)</CardTitle>
          <CardDescription>
            Для каждой пары «функция × фаза» заданы принимающие и отвергающие утверждения, правила
            режимов ОА и КУ, правила сужения, переходы в резервные состояния и плановые выходы. У
            каждого утверждения есть источник обоснования.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={statements}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по утверждениям…"
            searchValue={(row) =>
              [
                row.code,
                row.function_code,
                row.phase_code,
                KIND_LABELS[row.kind],
                formatCondition(row.expression, parameters),
                formatSourceRef(row.source_ref),
              ].join(' ')
            }
            initialSort={{ key: 'pair', direction: 'asc' }}
            emptyTitle="Утверждений пока нет"
            emptyDescription={
              specification.status === 'draft'
                ? 'Добавьте утверждение или создайте черновик, собранный из этапов 5–7.'
                : 'В этой версии нет утверждений.'
            }
            minWidthClassName="min-w-[1250px]"
            toolbar={
              editable ? (
                <Button type="button" size="sm" onClick={() => openDialog(null)}>
                  <Plus className="h-4 w-4" />
                  Добавить утверждение
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <StatementDialog
        key={dialogKey}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        specId={specification.id}
        editing={editing}
        pairs={pairs}
        parameters={parameters}
        onSaved={() => {
          invalidate()
          setDialogOpen(false)
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить утверждение?"
        description={deleteTarget ? `Утверждение ${deleteTarget.code} будет удалено из черновика.` : ''}
        confirmLabel="Удалить утверждение"
        onConfirm={async () => {
          if (deleteTarget) {
            try {
              await deleteMutation.mutateAsync(deleteTarget.id)
            } catch {
              // Текст ошибки показывает обработчик onError.
            }
          }
        }}
      />
    </>
  )
}
