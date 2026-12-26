import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, XCircle } from 'lucide-react'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { TraceabilityRow } from '@/types'

type LinkKey = 'norm_ref' | 'boundary_ref' | 'justification' | 'test_refs' | 'evidence_refs' | 'argument_goals'

const LINKS: { key: LinkKey; label: string }[] = [
  { key: 'norm_ref', label: 'Норма' },
  { key: 'boundary_ref', label: 'Граница' },
  { key: 'justification', label: 'Обоснование' },
  { key: 'test_refs', label: 'Испытания' },
  { key: 'evidence_refs', label: 'Свидетельства' },
  { key: 'argument_goals', label: 'Цели аргумента' },
]

function hasLink(row: TraceabilityRow, key: LinkKey): boolean {
  const value = row[key]
  if (Array.isArray(value)) return value.length > 0
  return Boolean(value)
}

function linkText(row: TraceabilityRow, key: LinkKey): string {
  const value = row[key]
  if (Array.isArray(value)) return value.join(', ') || 'не заполнено'
  return value || 'не заполнено'
}

export function TraceabilityPage() {
  const project = useProject()
  const query = useQuery({
    queryKey: ['project', project.id, 'traceability'],
    queryFn: () => api.get<TraceabilityRow[]>(`/projects/${project.id}/traceability`),
  })

  const columns = useMemo<DataTableColumn<TraceabilityRow>[]>(
    () => [
      {
        key: 'statement',
        header: 'Утверждение',
        render: (row) => <span className="font-mono">{row.statement_code}</span>,
        sortValue: (row) => row.statement_code,
      },
      {
        key: 'pair',
        header: 'Пара',
        render: (row) => <span className="font-mono text-xs">{row.pair ?? '–'}</span>,
        sortValue: (row) => row.pair ?? '',
      },
      {
        key: 'scope',
        header: 'Функция / фаза',
        render: (row) => (
          <span className="font-mono text-xs">
            {row.function_code} / {row.phase_code}
          </span>
        ),
        sortValue: (row) => `${row.function_code}-${row.phase_code}`,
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
            {LINKS.map((link) => {
              const filled = hasLink(row, link.key)
              return (
                <Badge
                  key={link.key}
                  variant={filled ? 'secondary' : 'destructive'}
                  className="text-[10px]"
                  title={`${link.label}: ${linkText(row, link.key)}`}
                >
                  {filled ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <XCircle className="h-3 w-3" />
                  )}
                  {link.label}
                </Badge>
              )
            })}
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
        <AlertDescription>
          <p>
            {query.error instanceof ApiError
              ? query.error.message
              : 'Проверьте соединение с сервером и повторите попытку.'}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => query.refetch()}>
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  const rows = query.data ?? []
  const total = rows.length
  const completeCount = rows.filter((row) => row.complete).length
  const share = total > 0 ? Math.round((completeCount / total) * 1000) / 10 : 0

  return (
    <div className="space-y-6">
      <PageHeader
        title="Трассировка"
        description="Матрица связей «норма → граница → обоснование → испытания → свидетельства → цели аргумента» по утверждениям последней спецификации."
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Матрица трассировки</CardTitle>
          <CardDescription>
            Полная цепочка засчитывается, когда заполнены все шесть звеньев.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Доля полных цепочек
              </p>
              <p className="text-2xl font-semibold" data-testid="traceability-share">
                {share}%
              </p>
            </div>
            <div className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Полных цепочек
              </p>
              <p className="text-2xl font-semibold">
                {completeCount} из {total}
              </p>
            </div>
            <div className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Утверждений в матрице
              </p>
              <p className="text-2xl font-semibold">{total}</p>
            </div>
          </div>
          <DataTable
            data={rows}
            columns={columns}
            getRowKey={(row) => row.statement_code}
            searchPlaceholder="Поиск по утверждениям, параметрам, ссылкам…"
            searchValue={(row) =>
              [
                row.statement_code,
                row.pair ?? '',
                row.function_code,
                row.phase_code,
                row.parameter_codes.join(' '),
                row.norm_ref ?? '',
                row.boundary_ref ?? '',
                row.justification ?? '',
                row.test_refs.join(' '),
                row.evidence_refs.join(' '),
                row.argument_goals.join(' '),
              ].join(' ')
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
