import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage5GenerateResult, Stage5Pair, Stage5Summary } from '@/types'

import { MODE_OPTIONS, PRIORITY_LABELS } from './stage5'

interface PairsTabProps {
  projectId: number
  canEdit: boolean
  onOpenCriterion: (pairId: number, criterion: 'normative' | 'dynamic') => void
}

function priorityBadgeVariant(priority: number) {
  if (priority === 1) return 'destructive' as const
  if (priority === 2) return 'default' as const
  if (priority === 3) return 'secondary' as const
  return 'outline' as const
}

export function PairsTab({ projectId, canEdit, onOpenCriterion }: PairsTabProps) {
  const queryClient = useQueryClient()
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [modeFilter, setModeFilter] = useState('all')
  const [deleteTarget, setDeleteTarget] = useState<Stage5Pair | null>(null)

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })
  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'summary'],
    queryFn: () => api.get<Stage5Summary>(`/projects/${projectId}/stage5/summary`),
  })

  const generateMutation = useMutation({
    mutationFn: () =>
      api.post<Stage5GenerateResult>(`/projects/${projectId}/stage5/pairs/generate`),
    onSuccess: (result) => {
      toast.success(
        `Пары сформированы: создано ${result.created}, обновлено ${result.updated}, всего ${result.total}`,
      )
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сформировать пары')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (pairId: number) =>
      api.delete(`/projects/${projectId}/stage5/pairs/${pairId}`),
    onSuccess: () => {
      toast.success('Пара удалена')
      setDeleteTarget(null)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить пару')
    },
  })

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const filtered = useMemo(
    () =>
      pairs.filter((pair) => {
        if (priorityFilter !== 'all' && String(pair.priority) !== priorityFilter) return false
        if (modeFilter !== 'all' && pair.fo_mode !== modeFilter) return false
        return true
      }),
    [pairs, priorityFilter, modeFilter],
  )
  const summary = summaryQuery.data

  const columns: DataTableColumn<Stage5Pair>[] = [
    {
      key: 'code',
      header: '№',
      render: (row) => <span className="font-mono text-xs">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'function',
      header: 'Функция',
      render: (row) => (
        <div>
          <p className="font-medium">{row.function_name || row.function_code}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.function_code}</p>
        </div>
      ),
      sortValue: (row) => row.function_name || row.function_code,
    },
    {
      key: 'phase',
      header: 'Фаза',
      render: (row) => (
        <div>
          <p>{row.phase_name || row.phase_code}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.phase_code}</p>
        </div>
      ),
      sortValue: (row) => row.phase_name || row.phase_code,
    },
    {
      key: 'mode',
      header: 'Режим в ФО₀ (код исправления)',
      render: (row) => (
        <div className="space-y-1">
          <Badge variant="secondary">{row.fo_mode}</Badge>
          {row.correction_code ? (
            <p className="text-xs text-muted-foreground">{row.correction_code}</p>
          ) : null}
        </div>
      ),
      sortValue: (row) => row.fo_mode,
    },
    {
      key: 'critical',
      header: 'Критичная',
      render: (row) => (row.is_critical ? 'да' : 'нет'),
      sortValue: (row) => (row.is_critical ? 1 : 0),
    },
    {
      key: 'priority',
      header: 'Приоритет',
      render: (row) => (
        <Badge variant={priorityBadgeVariant(row.priority)}>
          {row.priority}. {row.priority_label || PRIORITY_LABELS[row.priority]}
        </Badge>
      ),
      sortValue: (row) => row.priority,
    },
    {
      key: 'attributes',
      header: 'Значимые атрибуты',
      render: (row) =>
        row.significant_attributes.length ? (
          <div className="flex flex-wrap gap-1">
            {row.significant_attributes.map((code) => (
              <Badge key={code} variant="outline" className="font-mono text-xs">
                {code}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-muted-foreground">–</span>
        ),
      sortValue: (row) => row.significant_attributes.join(', '),
    },
    {
      key: 'conditions',
      header: 'Нормативные граничные условия',
      render: (row) =>
        row.normative_condition_codes.length ? (
          <div className="flex flex-wrap gap-1">
            {row.normative_condition_codes.map((code) => (
              <Badge key={code} variant="secondary" className="font-mono text-xs">
                {code}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-muted-foreground">–</span>
        ),
      sortValue: (row) => row.normative_condition_codes.join(', '),
    },
    {
      key: 'criteria',
      header: 'Критерии',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <Badge variant={row.criteria.normative?.status === 'done' ? 'default' : 'outline'}>
            Норма: {row.criteria.normative?.status === 'done' ? 'готово' : 'нет'}
          </Badge>
          <Badge variant={row.criteria.dynamic?.status === 'done' ? 'default' : 'outline'}>
            Динам: {row.criteria.dynamic?.status === 'done' ? 'готово' : 'нет'}
          </Badge>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenCriterion(row.id, 'normative')}
          >
            Нормативный
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenCriterion(row.id, 'dynamic')}
          >
            Динамический
          </Button>
          {canEdit ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={`Удалить пару ${row.code}`}
              onClick={() => setDeleteTarget(row)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ]

  if (pairsQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-6">
      {pairsQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить перечень пар</AlertTitle>
          <AlertDescription>
            <p>Проверьте соединение с сервером и повторите попытку.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => pairsQuery.refetch()}>
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Перечень пар «функция × фаза» (форма 5.1)</CardTitle>
          <CardDescription>
            Пары формируются из матрицы ФО₀ по клеткам с режимом не ВЫКЛ. Приоритет: 1 – ОА, 2 –
            критичная функция, 3 – исправленная клетка, 4 – прочие, 5 – НУ.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((priority) => (
              <Badge
                key={priority}
                variant={priorityBadgeVariant(priority)}
                data-testid={`priority-count-${priority}`}
              >
                {priority}. {PRIORITY_LABELS[priority]}: {summary?.priority_counts[String(priority)] ?? 0}
              </Badge>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-56 space-y-1">
              <label htmlFor="stage5-priority-filter" className="text-xs text-muted-foreground">
                Приоритет
              </label>
              <Select
                id="stage5-priority-filter"
                value={priorityFilter}
                onChange={(event) => setPriorityFilter(event.target.value)}
              >
                <option value="all">Все приоритеты</option>
                {[1, 2, 3, 4, 5].map((priority) => (
                  <option key={priority} value={String(priority)}>
                    {priority}. {PRIORITY_LABELS[priority]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-56 space-y-1">
              <label htmlFor="stage5-mode-filter" className="text-xs text-muted-foreground">
                Режим ФО₀
              </label>
              <Select
                id="stage5-mode-filter"
                value={modeFilter}
                onChange={(event) => setModeFilter(event.target.value)}
              >
                <option value="all">Все режимы</option>
                {MODE_OPTIONS.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="button"
              onClick={() => generateMutation.mutate()}
              disabled={!canEdit || generateMutation.isPending}
            >
              {generateMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Сформировать пары из ФО₀
            </Button>
          </div>
          {!canEdit ? (
            <p className="text-xs text-muted-foreground">
              Формировать и изменять пары могут владелец, руководитель и аналитик.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <DataTable
        data={filtered}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Поиск по паре, функции, фазе…"
        initialSort={{ key: 'priority', direction: 'asc' }}
        emptyTitle="Пары не сформированы"
        emptyDescription="Нажмите «Сформировать пары из ФО₀», чтобы построить перечень по матрице ФО₀."
        minWidthClassName="min-w-[1400px]"
      />

      {summary?.errors.length ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Незаполненные критерии</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
              {summary.errors.slice(0, 20).map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить пару?"
        description={
          deleteTarget
            ? `Пара ${deleteTarget.code} (${deleteTarget.function_code} / ${deleteTarget.phase_code}) будет удалена.`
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
