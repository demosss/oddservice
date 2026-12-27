import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'

import { WorkflowCriterionDialog } from './WorkflowCriterionDialog'
import {
  CRITERION_LABELS,
  type CriterionKey,
  type WorkflowBoundaryRow,
  type WorkflowBoundaryWorkspace,
  type WorkflowSyncResult,
} from './types'

const CRITERIA: CriterionKey[] = ['normative', 'dynamic', 'technical', 'risk']
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 6 })

function formatValue(value: number | null) {
  return value === null ? '—' : numberFormat.format(value)
}

export function WorkflowBoundariesPage() {
  const project = useProject()
  const projectId = project.id
  const canEdit = ['owner', 'manager', 'analyst'].includes(project.role)
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [selectedRow, setSelectedRow] = useState<WorkflowBoundaryRow | null>(null)
  const [selectedCriterion, setSelectedCriterion] = useState<CriterionKey>('normative')

  const workspaceQuery = useQuery({
    queryKey: ['project', projectId, 'workflow', 'boundaries'],
    queryFn: () => api.get<WorkflowBoundaryWorkspace>(`/projects/${projectId}/workflow/boundaries`),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
  const syncMutation = useMutation({
    mutationFn: () => api.post<WorkflowSyncResult>(`/projects/${projectId}/workflow/boundaries/sync`),
    onSuccess: (result) => {
      invalidate()
      toast.success(`Пары синхронизированы: ${result.total}`)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Не удалось обновить пары'),
  })
  const operatorMutation = useMutation({
    mutationFn: ({ rowId, operator }: { rowId: number; operator: string }) =>
      api.patch<WorkflowBoundaryRow>(`/projects/${projectId}/workflow/boundaries/${rowId}`, {
        condition_operator: operator,
      }),
    onSuccess: invalidate,
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Не удалось изменить условие'),
  })

  const activePairs = useMemo(
    () => (workspaceQuery.data?.pairs ?? []).filter((pair) => pair.is_active),
    [workspaceQuery.data],
  )
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return activePairs.flatMap((pair) =>
      pair.rows
        .filter((row) => {
          if (!needle) return true
          return [pair.phase_name, pair.function_name, pair.system_name, row.parameter_name, row.parameter_code]
            .join(' ')
            .toLowerCase()
            .includes(needle)
        })
        .map((row) => ({ pair, row })),
    )
  }, [activePairs, search])
  const metrics = workspaceQuery.data?.metrics

  const openCriterion = (row: WorkflowBoundaryRow, criterion: CriterionKey) => {
    if (!canEdit) return
    setSelectedRow(row)
    setSelectedCriterion(criterion)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Шаг 4. Граничные значения"
        description="Для каждой пары «фаза × функция» заполните четыре критерия каждого применимого параметра."
      >
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to={`/projects/${projectId}/export`}><Download className="h-4 w-4" />Экспорт</Link>
          </Button>
          {canEdit ? (
            <Button variant="outline" onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending}>
              <RefreshCw className="h-4 w-4" />Обновить пары
            </Button>
          ) : null}
        </div>
      </PageHeader>

      {metrics ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border p-4"><p className="text-sm text-muted-foreground">Активные пары</p><p className="text-2xl font-semibold">{metrics.pairs}</p></div>
          <div className="rounded-lg border p-4"><p className="text-sm text-muted-foreground">Строки параметров</p><p className="text-2xl font-semibold">{metrics.parameters}</p></div>
          <div className="rounded-lg border p-4"><p className="text-sm text-muted-foreground">Полностью заполнено</p><p className="text-2xl font-semibold">{metrics.complete} из {metrics.parameters}</p></div>
        </div>
      ) : null}
      {(metrics?.stale_pairs ?? 0) > 0 ? (
        <Alert>
          <AlertTitle>Есть неактуальные пары</AlertTitle>
          <AlertDescription>Они сохранены в базе, но не участвуют в расчёте готовности и экспорте.</AlertDescription>
        </Alert>
      ) : null}
      {workspaceQuery.isLoading ? <Skeleton className="h-72 w-full" /> : null}
      {workspaceQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить границы</AlertTitle>
          <AlertDescription><Button variant="outline" size="sm" onClick={() => workspaceQuery.refetch()}>Повторить</Button></AlertDescription>
        </Alert>
      ) : null}
      {!workspaceQuery.isLoading && activePairs.length === 0 ? (
        <Alert>
          <AlertTitle>Пары ещё не сформированы</AlertTitle>
          <AlertDescription>
            На шаге 3 добавьте функцию и свяжите её с фазами и параметрами, затем обновите пары.
            <Button asChild variant="outline" size="sm" className="ml-3"><Link to={`/projects/${projectId}/systems`}>К системам и функциям</Link></Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {activePairs.length > 0 ? (
        <>
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Поиск по фазе, функции, системе или параметру"
            className="max-w-xl"
            aria-label="Поиск границ"
          />
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[1450px] text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-3 font-medium">Фаза / функция</th>
                  <th className="px-3 py-3 font-medium">Параметр</th>
                  <th className="px-3 py-3 font-medium">Условие</th>
                  {CRITERIA.map((criterion) => <th key={criterion} className="px-3 py-3 font-medium">{CRITERION_LABELS[criterion]}</th>)}
                  <th className="px-3 py-3 font-medium">Итоговая</th>
                  <th className="px-3 py-3 font-medium">Статус</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ pair, row }) => (
                  <tr key={row.id} className="border-t align-top">
                    <td className="px-3 py-3">
                      <p className="font-medium">{pair.phase_name}</p>
                      <p className="mt-1">{pair.function_name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{pair.system_name}</p>
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-medium">{row.parameter_name}</p>
                      <p className="font-mono text-xs text-muted-foreground">{row.parameter_code}{row.unit ? `, ${row.unit}` : ''}</p>
                    </td>
                    <td className="px-3 py-3">
                      <Select
                        aria-label={`Условие для ${row.parameter_name}`}
                        value={row.condition_operator}
                        disabled={!canEdit || operatorMutation.isPending}
                        onChange={(event) => operatorMutation.mutate({ rowId: row.id, operator: event.target.value })}
                      >
                        <option value="<=">≤</option>
                        <option value="<">&lt;</option>
                        <option value=">=">≥</option>
                        <option value=">">&gt;</option>
                      </Select>
                    </td>
                    {CRITERIA.map((criterion) => (
                      <td key={criterion} className="px-3 py-3">
                        <Button
                          type="button"
                          variant={row[criterion].value === null ? 'outline' : 'ghost'}
                          size="sm"
                          className="min-w-24 justify-start"
                          disabled={!canEdit}
                          title={row[criterion].source || 'Заполнить значение'}
                          onClick={() => openCriterion(row, criterion)}
                        >
                          {row[criterion].value === null ? 'Заполнить' : formatValue(row[criterion].value)}
                        </Button>
                        {row[criterion].method === 'calculated' ? <p className="mt-1 text-xs text-muted-foreground">расчёт</p> : null}
                      </td>
                    ))}
                    <td className="px-3 py-3">
                      <p className="font-semibold">{formatValue(row.final_value)}</p>
                      {row.determining_criterion ? <p className="mt-1 text-xs text-muted-foreground">k*: {CRITERION_LABELS[row.determining_criterion]}</p> : null}
                    </td>
                    <td className="px-3 py-3">
                      <Badge variant={row.complete ? 'default' : 'secondary'}>{row.complete ? 'Готово' : 'В работе'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 ? <p className="text-sm text-muted-foreground">По заданному поиску строки не найдены.</p> : null}
        </>
      ) : null}

      <WorkflowCriterionDialog
        projectId={projectId}
        row={selectedRow}
        criterion={selectedCriterion}
        models={workspaceQuery.data?.dynamic_models ?? []}
        defaultModel={workspaceQuery.data?.default_dynamic_model ?? 'quadratic_generic'}
        open={selectedRow !== null}
        onOpenChange={(open) => !open && setSelectedRow(null)}
      />
    </div>
  )
}
