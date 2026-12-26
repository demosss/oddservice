import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type { Stage8GeneratedView, Stage8Specification, Stage8ViewType } from '@/types'

import { VIEW_TYPE_LABELS, VIEW_TYPE_OPTIONS } from './stage8'

interface ViewsTabProps {
  projectId: number
  canEdit: boolean
}

export function ViewsTab({ projectId, canEdit }: ViewsTabProps) {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<Stage8GeneratedView | null>(null)
  const [previewMode, setPreviewMode] = useState<'md' | 'json'>('md')

  const specQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'specification'],
    queryFn: () => api.get<Stage8Specification | null>(`/projects/${projectId}/stage8/specification`),
  })
  const specification = specQuery.data ?? null
  const specId = specification?.id

  const viewsQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'views', specId],
    queryFn: () =>
      api.get<Stage8GeneratedView[]>(`/projects/${projectId}/stage8/specification/${specId}/views`),
    enabled: Boolean(specId),
  })

  const generateMutation = useMutation({
    mutationFn: (viewType: Stage8ViewType) =>
      api.post<Stage8GeneratedView>(
        `/projects/${projectId}/stage8/specification/${specId}/views/generate`,
        { view_type: viewType },
      ),
    onSuccess: (view) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
      setSelected(view)
      toast.success(`Представление «${view.view_type_label}» сгенерировано`)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сгенерировать представление')
    },
  })

  const views = useMemo(() => viewsQuery.data ?? [], [viewsQuery.data])

  const columns: DataTableColumn<Stage8GeneratedView>[] = [
    {
      key: 'view',
      header: 'Представление',
      render: (row) => row.view_type_label || VIEW_TYPE_LABELS[row.view_type] || row.view_type,
      sortValue: (row) => row.view_type,
    },
    {
      key: 'side',
      header: 'Сторона (Р2.5)',
      render: (row) => row.side_label || row.side,
      sortValue: (row) => row.side,
    },
    {
      key: 'template',
      header: 'Шаблон генерации, версия',
      render: (row) => (
        <span className="font-mono text-xs">
          {row.template} / {row.template_version}
        </span>
      ),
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
      sortValue: (row) => row.generated_at,
    },
    { key: 'note', header: 'Примечание', render: (row) => row.note || '–' },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(row)}>
          Предпросмотр
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Представления (шаг 8.6, форма 8.6)</CardTitle>
          <CardDescription>
            Представления генерируются только из текущей спецификации. Ручная правка запрещена:
            замечания к форме устраняются шаблоном и повторной генерацией.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canEdit && specification ? (
            <div className="flex flex-wrap gap-2" data-testid="view-generate-buttons">
              {VIEW_TYPE_OPTIONS.map((viewType) => (
                <Button
                  key={viewType}
                  type="button"
                  variant="outline"
                  onClick={() => generateMutation.mutate(viewType)}
                  disabled={generateMutation.isPending}
                >
                  {generateMutation.isPending && generateMutation.variables === viewType ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {VIEW_TYPE_LABELS[viewType]}
                </Button>
              ))}
            </div>
          ) : null}
          {specQuery.isLoading || viewsQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : !specification ? (
            <Alert>
              <AlertTitle>Спецификация не создана</AlertTitle>
              <AlertDescription>
                Сгенерировать представления можно только из текущей спецификации.
              </AlertDescription>
            </Alert>
          ) : (
            <DataTable
              data={views}
              columns={columns}
              getRowKey={(row) => row.id}
              onRowClick={(row) => setSelected(row)}
              searchPlaceholder="Поиск по представлениям…"
              searchValue={(row) =>
                [row.view_type_label, row.side_label, row.template, row.spec_version].join(' ')
              }
              emptyTitle="Представления не сгенерированы"
              emptyDescription="Нажмите кнопку нужного представления выше."
              minWidthClassName="min-w-[1000px]"
            />
          )}
        </CardContent>
      </Card>

      {selected ? (
        <Card data-testid="view-preview">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base">
                  {selected.view_type_label} – версия спецификации {selected.spec_version}
                </CardTitle>
                <CardDescription>
                  {selected.side_label}. Шаблон {selected.template} ({selected.template_version}),{' '}
                  {formatDateTime(selected.generated_at)}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={previewMode === 'md' ? 'default' : 'secondary'}>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('md')}
                    aria-pressed={previewMode === 'md'}
                  >
                    Markdown
                  </button>
                </Badge>
                <Badge variant={previewMode === 'json' ? 'default' : 'secondary'}>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('json')}
                    aria-pressed={previewMode === 'json'}
                  >
                    JSON
                  </button>
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {previewMode === 'md' ? (
              <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-xs">
                {selected.content_md}
              </pre>
            ) : (
              <pre className="max-h-[60vh] overflow-auto rounded-md bg-muted/50 p-3 text-xs">
                {JSON.stringify(selected.payload, null, 2)}
              </pre>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
