import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type { ChangelogEntry } from '@/types'

const SOURCE_LABELS: Record<string, string> = {
  audit: 'Действие пользователя',
  classification_version: 'Версия классификации',
  specification: 'Версия спецификации',
  change_log_entry: 'Журнал изменений (этап 9)',
  change_record: 'Запись об изменении (этап 10)',
}

export function ChangelogPage() {
  const project = useProject()
  const query = useQuery({
    queryKey: ['project', project.id, 'changelog'],
    queryFn: () => api.get<ChangelogEntry[]>(`/projects/${project.id}/changelog`),
  })

  const columns = useMemo<DataTableColumn<ChangelogEntry>[]>(
    () => [
      {
        key: 'source',
        header: 'Источник',
        render: (row) => (
          <Badge variant="secondary">{SOURCE_LABELS[row.source] ?? row.source}</Badge>
        ),
        sortValue: (row) => row.source,
      },
      {
        key: 'version',
        header: 'Версия',
        render: (row) => <span className="font-mono text-xs">{row.version ?? '–'}</span>,
        sortValue: (row) => row.version ?? '',
      },
      {
        key: 'title',
        header: 'Событие',
        render: (row) => <span className="font-medium">{row.title}</span>,
        sortValue: (row) => row.title,
      },
      {
        key: 'description',
        header: 'Описание',
        render: (row) => (
          <span className="text-sm text-muted-foreground" title={row.description}>
            {row.description || '–'}
          </span>
        ),
        sortValue: (row) => row.description,
      },
      {
        key: 'date',
        header: 'Дата',
        render: (row) => (
          <span className="text-xs text-muted-foreground">{formatDateTime(row.date) || '–'}</span>
        ),
        sortValue: (row) => row.date ?? '',
      },
      {
        key: 'user',
        header: 'Пользователь',
        render: (row) => row.user ?? '–',
        sortValue: (row) => row.user ?? '',
      },
    ],
    [],
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title="Журнал изменений"
        description="Объединённая лента действий пользователей, версий классификации и спецификации, записей об изменениях этапов 9 и 10."
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Лента изменений проекта</CardTitle>
          <CardDescription>Новые записи сверху. Сортировка по дате.</CardDescription>
        </CardHeader>
        <CardContent>
          {query.isLoading ? <Skeleton className="h-64 w-full" /> : null}
          {query.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось загрузить журнал изменений</AlertTitle>
              <AlertDescription>
                <p>
                  {query.error instanceof ApiError
                    ? query.error.message
                    : 'Проверьте соединение с сервером и повторите попытку.'}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => query.refetch()}
                >
                  Повторить
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          {query.data ? (
            <DataTable
              data={query.data}
              columns={columns}
              getRowKey={(row) => `${row.source}-${row.date ?? ''}-${row.title}-${row.version ?? ''}`}
              searchPlaceholder="Поиск по источнику, событию, описанию…"
              searchValue={(row) =>
                [
                  SOURCE_LABELS[row.source] ?? row.source,
                  row.version ?? '',
                  row.title,
                  row.description,
                  row.user ?? '',
                ].join(' ')
              }
              initialSort={{ key: 'date', direction: 'desc' }}
              emptyTitle="Журнал пуст"
              emptyDescription="Записи появятся после действий в проекте."
              minWidthClassName="min-w-[1100px]"
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
