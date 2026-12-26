import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, FileJson, FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError, download } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type { ExportRegistryInfo, Stage8GeneratedView, Stage8Specification } from '@/types'

export function ExportPage() {
  const project = useProject()
  const [registry, setRegistry] = useState('parameters')
  const [pendingKey, setPendingKey] = useState<string | null>(null)

  const registriesQuery = useQuery({
    queryKey: ['project', project.id, 'export', 'registries'],
    queryFn: () => api.get<ExportRegistryInfo[]>(`/projects/${project.id}/export/registries`),
  })

  const specQuery = useQuery({
    queryKey: ['project', project.id, 'stage8', 'specification'],
    queryFn: () => api.get<Stage8Specification | null>(`/projects/${project.id}/stage8/specification`),
  })
  const specId = specQuery.data?.id
  const viewsQuery = useQuery({
    queryKey: ['project', project.id, 'stage8', 'views', specId],
    queryFn: () =>
      api.get<Stage8GeneratedView[]>(
        `/projects/${project.id}/stage8/specification/${specId}/views`,
      ),
    enabled: Boolean(specId),
  })

  useEffect(() => {
    if (!registriesQuery.data?.length) return
    if (!registriesQuery.data.some((item) => item.key === registry)) {
      setRegistry(registriesQuery.data[0].key)
    }
  }, [registriesQuery.data, registry])

  const handleDownload = async (path: string, fallbackName: string, key: string) => {
    setPendingKey(key)
    try {
      await download(path, fallbackName)
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось скачать файл',
      )
    } finally {
      setPendingKey(null)
    }
  }

  const viewsColumns: DataTableColumn<Stage8GeneratedView>[] = [
    {
      key: 'view',
      header: 'Представление',
      render: (row) => row.view_type_label || row.view_type,
      sortValue: (row) => row.view_type,
    },
    {
      key: 'spec_version',
      header: 'Версия спецификации',
      render: (row) => <span className="font-mono">{row.spec_version}</span>,
      sortValue: (row) => row.spec_version,
    },
    {
      key: 'generated_at',
      header: 'Дата генерации',
      render: (row) => formatDateTime(row.generated_at) || '–',
      sortValue: (row) => row.generated_at ?? '',
    },
    {
      key: 'actions',
      header: 'Скачать',
      render: (row) => (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pendingKey !== null}
            onClick={() =>
              handleDownload(
                `/projects/${project.id}/views/${row.id}/file?format=md`,
                `view_${row.id}_${row.view_type}.md`,
                `view-md-${row.id}`,
              )
            }
          >
            {pendingKey === `view-md-${row.id}` ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            Markdown
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pendingKey !== null}
            onClick={() =>
              handleDownload(
                `/projects/${project.id}/views/${row.id}/file?format=html`,
                `view_${row.id}_${row.view_type}.html`,
                `view-html-${row.id}`,
              )
            }
          >
            {pendingKey === `view-html-${row.id}` ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            HTML
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Экспорт"
        description="Выгрузка реестров проекта в JSON, XLSX и CSV, а также представлений этапа 8 в Markdown и HTML."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Реестры проекта</CardTitle>
          <CardDescription>
            JSON-архив содержит все реестры, классификацию, статусы этапов и обратные связи.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {registriesQuery.isLoading ? <Skeleton className="h-24 w-full" /> : null}
          {registriesQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось загрузить список реестров</AlertTitle>
              <AlertDescription>
                {registriesQuery.error instanceof ApiError
                  ? registriesQuery.error.message
                  : 'Проверьте соединение с сервером и повторите попытку.'}
              </AlertDescription>
            </Alert>
          ) : null}
          {registriesQuery.data ? (
            <>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-2">
                  <label htmlFor="export-registry" className="text-sm font-medium">
                    Реестр
                  </label>
                  <Select
                    id="export-registry"
                    value={registry}
                    onChange={(event) => setRegistry(event.target.value)}
                  >
                    {registriesQuery.data.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.title} ({item.count})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pendingKey !== null}
                    onClick={() =>
                      handleDownload(
                        `/projects/${project.id}/export/json`,
                        `project_${project.id}.json`,
                        'json',
                      )
                    }
                  >
                    {pendingKey === 'json' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileJson className="h-4 w-4" />
                    )}
                    JSON проекта
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pendingKey !== null}
                    onClick={() =>
                      handleDownload(
                        `/projects/${project.id}/export/xlsx?registry=${registry}`,
                        `project_${project.id}_${registry}.xlsx`,
                        'xlsx',
                      )
                    }
                  >
                    {pendingKey === 'xlsx' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4" />
                    )}
                    XLSX
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pendingKey !== null}
                    onClick={() =>
                      handleDownload(
                        `/projects/${project.id}/export/xlsx?registry=all`,
                        `project_${project.id}_all.xlsx`,
                        'xlsx-all',
                      )
                    }
                  >
                    {pendingKey === 'xlsx-all' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    XLSX все реестры
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pendingKey !== null}
                    onClick={() =>
                      handleDownload(
                        `/projects/${project.id}/export/csv?registry=${registry}`,
                        `project_${project.id}_${registry}.csv`,
                        'csv',
                      )
                    }
                  >
                    {pendingKey === 'csv' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileText className="h-4 w-4" />
                    )}
                    CSV
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Представления этапа 8</CardTitle>
          <CardDescription>
            Сгенерированные представления спецификации можно скачать в Markdown или HTML.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {specQuery.isLoading || viewsQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : null}
          {!specQuery.isLoading && !specQuery.data ? (
            <Alert>
              <AlertTitle>Спецификация не создана</AlertTitle>
              <AlertDescription>
                Представления появятся после формирования и генерации представлений на этапе 8.
              </AlertDescription>
            </Alert>
          ) : null}
          {viewsQuery.data ? (
            <DataTable
              data={viewsQuery.data}
              columns={viewsColumns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по представлениям…"
              searchValue={(row) =>
                `${row.view_type_label} ${row.view_type} ${row.spec_version}`
              }
              emptyTitle="Представлений нет"
              emptyDescription="Сгенерируйте представления на вкладке «Представления» этапа 8."
              minWidthClassName="min-w-[700px]"
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
