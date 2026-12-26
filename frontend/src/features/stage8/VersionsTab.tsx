import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { GitCompare, Loader2 } from 'lucide-react'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { StatusBadge } from '@/components/common/StatusBadge'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type { Stage8Compare, Stage8Specification } from '@/types'

import { CHANGE_KIND_LABELS } from './stage8'

interface VersionsTabProps {
  projectId: number
}

export function VersionsTab({ projectId }: VersionsTabProps) {
  const [viewTarget, setViewTarget] = useState<Stage8Specification | null>(null)
  const [fromVersion, setFromVersion] = useState('')
  const [toVersion, setToVersion] = useState('')

  const versionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'versions'],
    queryFn: () => api.get<Stage8Specification[]>(`/projects/${projectId}/stage8/specifications`),
  })
  const versions = useMemo(() => versionsQuery.data ?? [], [versionsQuery.data])

  const contentQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'content', viewTarget?.id],
    queryFn: () =>
      api.get<Record<string, unknown>>(
        `/projects/${projectId}/stage8/specification/${viewTarget?.id}/content`,
      ),
    enabled: viewTarget !== null,
  })

  const compareMutation = useMutation({
    mutationFn: () =>
      api.get<Stage8Compare>(
        `/projects/${projectId}/stage8/specifications/compare?from_version=${encodeURIComponent(fromVersion)}&to_version=${encodeURIComponent(toVersion)}`,
      ),
  })

  const columns: DataTableColumn<Stage8Specification>[] = [
    {
      key: 'version',
      header: 'Версия',
      render: (row) => <span className="font-mono">{row.version}</span>,
      sortValue: (row) => row.version,
    },
    {
      key: 'ontology',
      header: 'Онтология',
      render: (row) => <span className="font-mono">{row.ontology_version}</span>,
      sortValue: (row) => row.ontology_version,
    },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => <StatusBadge status={row.status} label={row.status_label} />,
      sortValue: (row) => row.status,
    },
    {
      key: 'kind',
      header: 'Тип изменения',
      render: (row) => CHANGE_KIND_LABELS[row.change_kind]?.split(':')[0] ?? row.change_kind,
      sortValue: (row) => row.change_kind,
    },
    { key: 'note', header: 'Примечание', render: (row) => row.change_note || '–' },
    {
      key: 'date',
      header: 'Дата',
      render: (row) => formatDateTime(row.published_at ?? row.created_at) || '–',
      sortValue: (row) => row.published_at ?? row.created_at,
    },
    {
      key: 'author',
      header: 'Автор',
      render: (row) => row.created_by_name ?? '–',
      sortValue: (row) => row.created_by_name,
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <Button type="button" variant="ghost" size="sm" onClick={() => setViewTarget(row)}>
          Просмотр JSON
        </Button>
      ),
    },
  ]

  if (versionsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  const compareError =
    compareMutation.error instanceof ApiError
      ? compareMutation.error.message
      : compareMutation.isError
        ? 'Не удалось сравнить версии'
        : null
  const compareResult = compareMutation.data

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">История версий спецификации</CardTitle>
          <CardDescription>
            Каждая опубликованная версия хранит документ формата oep.specification. Версия со статусом
            «Ожидает одобрения этапом 10» введена старшим номером и не заменяет действующую.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={versions}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по версиям…"
            searchValue={(row) => [row.version, row.ontology_version, row.status_label, row.change_note].join(' ')}
            emptyTitle="Версий спецификации пока нет"
            emptyDescription="Создайте черновик на вкладке «Спецификация»."
            minWidthClassName="min-w-[1000px]"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Сравнение версий</CardTitle>
          <CardDescription>
            Сравнение возможно только в пределах одной версии онтологии. При смене онтологии оно
            недоступно.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <FormField label="Исходная версия" htmlFor="stage8-compare-from">
              <Select
                id="stage8-compare-from"
                value={fromVersion}
                onChange={(event) => setFromVersion(event.target.value)}
              >
                <option value="">– выберите версию –</option>
                {versions.map((item) => (
                  <option key={item.id} value={item.version}>
                    {item.version} ({item.status_label})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Новая версия" htmlFor="stage8-compare-to">
              <Select
                id="stage8-compare-to"
                value={toVersion}
                onChange={(event) => setToVersion(event.target.value)}
              >
                <option value="">– выберите версию –</option>
                {versions.map((item) => (
                  <option key={item.id} value={item.version}>
                    {item.version} ({item.status_label})
                  </option>
                ))}
              </Select>
            </FormField>
            <Button
              type="button"
              variant="outline"
              disabled={!fromVersion || !toVersion || compareMutation.isPending}
              onClick={() => compareMutation.mutate()}
            >
              {compareMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <GitCompare className="h-4 w-4" />
              )}
              Сравнить
            </Button>
          </div>
          {compareError ? (
            <Alert variant="destructive">
              <AlertTitle>Сравнение недоступно</AlertTitle>
              <AlertDescription>{compareError}</AlertDescription>
            </Alert>
          ) : null}
          {compareResult ? (
            <div className="space-y-2 rounded-md border p-3 text-sm" data-testid="compare-result">
              <p className="font-medium">
                {compareResult.from_version} → {compareResult.to_version} (онтология{' '}
                {compareResult.ontology_version})
              </p>
              <p>Добавлено: {compareResult.added.length ? compareResult.added.join(', ') : 'нет'}</p>
              <p>Удалено: {compareResult.removed.length ? compareResult.removed.join(', ') : 'нет'}</p>
              <p>
                Изменено:{' '}
                {compareResult.changed.length
                  ? compareResult.changed
                      .map((item) => `${item.code} (${item.fields.join(', ')})`)
                      .join('; ')
                  : 'нет'}
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Dialog open={viewTarget !== null} onOpenChange={(open) => !open && setViewTarget(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Документ спецификации {viewTarget?.version}</DialogTitle>
            <DialogDescription>Формат oep.specification, формат версии 1.</DialogDescription>
          </DialogHeader>
          {contentQuery.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <pre className="max-h-[60vh] overflow-auto rounded-md bg-muted/50 p-3 text-xs">
              {JSON.stringify(contentQuery.data ?? {}, null, 2)}
            </pre>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
