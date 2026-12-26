import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, XCircle } from 'lucide-react'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import type { Stage10Traceability, Stage10TraceabilityStatement } from '@/types'

import { TRACE_LINK_KEYS, TRACE_LINK_LABELS, formatNumber } from './stage10'

export function TraceabilityTab({ projectId }: { projectId: number }) {
  const query = useQuery({
    queryKey: ['project', projectId, 'stage10', 'traceability'],
    queryFn: () => api.get<Stage10Traceability>(`/projects/${projectId}/stage10/traceability`),
  })

  const columns = useMemo<DataTableColumn<Stage10TraceabilityStatement>[]>(
    () => [
      {
        key: 'code',
        header: 'Утверждение',
        render: (row) => <span className="font-mono">{row.code}</span>,
        sortValue: (row) => row.code,
      },
      {
        key: 'pair',
        header: 'Функция / фаза',
        render: (row) => (
          <span className="font-mono text-xs">
            {row.function_code} / {row.phase_code}
          </span>
        ),
        sortValue: (row) => `${row.function_code}-${row.phase_code}`,
      },
      {
        key: 'kind',
        header: 'Вид',
        render: (row) => (row.kind === 'accepting' ? 'Принцип допустимости' : 'Принцип недопустимости'),
        sortValue: (row) => row.kind,
      },
      {
        key: 'parameters',
        header: 'Параметры',
        render: (row) => (row.parameter_codes.length ? row.parameter_codes.join(', ') : '–'),
        sortValue: (row) => row.parameter_codes.join(','),
      },
      {
        key: 'links',
        header: 'Звенья цепочки',
        render: (row) => (
          <div className="flex flex-wrap gap-1">
            {TRACE_LINK_KEYS.map((key) => (
              <Badge
                key={key}
                variant={row.links[key] ? 'secondary' : 'destructive'}
                className="text-[10px]"
                title={`${TRACE_LINK_LABELS[key]}: ${row.links[key] ? 'выполнено' : 'не выполнено'}`}
              >
                {TRACE_LINK_LABELS[key]}
              </Badge>
            ))}
          </div>
        ),
      },
      {
        key: 'complete',
        header: 'Цепочка',
        render: (row) =>
          row.complete ? (
            <span className="flex items-center gap-1 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Полная
            </span>
          ) : (
            <span className="flex items-center gap-1 text-destructive">
              <XCircle className="h-4 w-4" /> Неполная
            </span>
          ),
        sortValue: (row) => (row.complete ? 1 : 0),
      },
    ],
    [],
  )

  if (query.isLoading) return <Skeleton className="h-64 w-full" />
  if (query.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить трассировку</AlertTitle>
        <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
      </Alert>
    )
  }
  const data = query.data
  if (!data) return null

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Прослеживаемость утверждений (шаг 10.3)</CardTitle>
          <CardDescription>
            Цепочка «требование нормы → фаза → функция → параметр → утверждение ОЭП → обоснование → сценарий →
            свидетельство → цель аргумента». Аргумент принимается при τtr = 1.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">τtr</p>
              <p className="text-2xl font-semibold" data-testid="tau-tr">
                {formatNumber(data.tau_tr, 3)}
              </p>
            </div>
            <div className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Полных цепочек</p>
              <p className="text-2xl font-semibold">
                {data.complete} из {data.total}
              </p>
            </div>
            <div className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Спецификация</p>
              <p className="text-2xl font-semibold">{data.specification_version ? `v${data.specification_version}` : '–'}</p>
            </div>
          </div>
          <DataTable
            data={data.statements}
            columns={columns}
            getRowKey={(row) => row.statement_id}
            searchPlaceholder="Поиск по утверждениям…"
            searchValue={(row) =>
              `${row.code} ${row.function_code} ${row.phase_code} ${row.parameter_codes.join(' ')}`
            }
            emptyTitle="Утверждений нет"
            emptyDescription="Утверждения вида accepting или rejecting появятся после формирования спецификации этапа 8."
            minWidthClassName="min-w-[1100px]"
          />
        </CardContent>
      </Card>
    </div>
  )
}
