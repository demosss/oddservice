import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Loader2, Save, Send, Star } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { StatusBadge } from '@/components/common/StatusBadge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Parameter, PublishResponse, Stage1Overview } from '@/types'

import { formatNumber } from './stage1'

interface SignificantTabProps {
  projectId: number
  classificationId: number
  overview: Stage1Overview
  canEdit: boolean
  onChanged: () => void
}

export function SignificantTab({
  projectId,
  classificationId,
  overview,
  canEdit,
  onChanged,
}: SignificantTabProps) {
  const queryClient = useQueryClient()
  const [extensionRule, setExtensionRule] = useState(overview.extension_rule ?? '')
  const [basis, setBasis] = useState('Этап 1')
  const [note, setNote] = useState('')
  const [publishedVersion, setPublishedVersion] = useState<string | null>(null)

  const parametersQuery = useQuery({
    queryKey: ['classification', classificationId, 'parameters'],
    queryFn: () => api.get<Parameter[]>(`/classifications/${classificationId}/parameters`),
  })

  const significantParameters = useMemo(
    () =>
      (parametersQuery.data ?? [])
        .filter((parameter) => parameter.level > 0 && parameter.is_significant)
        .sort((a, b) => (b.significance_score ?? 0) - (a.significance_score ?? 0) || a.code.localeCompare(b.code)),
    [parametersQuery.data],
  )

  const ruleMutation = useMutation({
    mutationFn: () =>
      api.patch<{ extension_rule: string | null }>(
        `/classifications/${classificationId}/extension-rule`,
        { extension_rule: extensionRule.trim() },
      ),
    onSuccess: () => {
      toast.success('Правило расширения классификации сохранено')
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      onChanged()
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить правило расширения')
    },
  })

  const publishMutation = useMutation({
    mutationFn: () =>
      api.post<PublishResponse>(`/classifications/${classificationId}/publish`, {
        note: note.trim(),
        basis: basis.trim(),
      }),
    onSuccess: (result) => {
      setPublishedVersion(result.version)
      toast.success(`Классификация опубликована. Версия ${result.version}.`)
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId, 'versions'] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      onChanged()
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось опубликовать классификацию')
    },
  })

  const columns: DataTableColumn<Parameter>[] = [
    {
      key: 'code',
      header: 'Идентификатор параметра',
      render: (row) => <span className="font-mono">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'name',
      header: 'Название',
      render: (row) => row.name,
      sortValue: (row) => row.name,
    },
    {
      key: 'layer',
      header: 'Слой',
      render: (row) => <Badge variant="outline">{row.layer_code}</Badge>,
      sortValue: (row) => row.layer_code,
    },
    {
      key: 'score',
      header: 'Средняя оценка',
      render: (row) => (
        <span className="font-medium">{formatNumber(row.significance_score, 2)}</span>
      ),
      sortValue: (row) => row.significance_score ?? 0,
    },
  ]

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Star className="h-4 w-4 text-amber-500" />
                Значимые параметры
              </CardTitle>
              <CardDescription>
                Значимым считается параметр со средней оценкой не ниже порога (по умолчанию 3,5). Все
                параметры сохраняются в классификации, включая незначимые.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to={`/projects/${projectId}/classification?classification=${classificationId}`}>
                <ExternalLink className="h-4 w-4" />
                Перейти к классификации
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {parametersQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : parametersQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось загрузить параметры</AlertTitle>
              <AlertDescription>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => parametersQuery.refetch()}>
                  Повторить
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <DataTable
              data={significantParameters}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по значимым параметрам…"
              searchValue={(row) => `${row.code} ${row.name} ${row.layer_code}`}
              emptyTitle="Значимые параметры не рассчитаны"
              emptyDescription="Проведите и примите тур экспертной оценки, чтобы рассчитать средние оценки и значимые параметры."
              minWidthClassName="min-w-[720px]"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Правило расширения классификации</CardTitle>
          <CardDescription>
            Порядок добавления параметров при последующих этапах и в расширениях области эксплуатации.
            Заполненное правило требуется для критерия К7.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormField
            label="Правило расширения классификации"
            htmlFor="extension-rule"
            hint="Например, новый параметр добавляется через шаг 1.2, затем проходят шаги 1.3–1.6 и при необходимости 1.8."
          >
            <Textarea
              id="extension-rule"
              rows={4}
              value={extensionRule}
              onChange={(event) => setExtensionRule(event.target.value)}
              disabled={!canEdit}
              maxLength={5000}
            />
          </FormField>
        </CardContent>
        <CardFooter className="justify-end">
          <Button
            type="button"
            onClick={() => ruleMutation.mutate()}
            disabled={!canEdit || ruleMutation.isPending}
          >
            {ruleMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Сохранить
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Версия классификации</CardTitle>
              <CardDescription>
                Публикация фиксирует версию классификации и снимок параметров. Основание по умолчанию –
                «Этап 1».
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {overview.classification_version ? (
                <Badge variant="secondary" className="font-mono">
                  v{overview.classification_version}
                </Badge>
              ) : null}
              {overview.classification_status ? (
                <StatusBadge status={overview.classification_status} />
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {publishedVersion ? (
            <Alert>
              <AlertTitle>Классификация опубликована</AlertTitle>
              <AlertDescription>
                Новая версия классификации: <span className="font-mono">v{publishedVersion}</span>.
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Основание" htmlFor="publish-basis">
              <Input
                id="publish-basis"
                value={basis}
                onChange={(event) => setBasis(event.target.value)}
                disabled={!canEdit}
              />
            </FormField>
            <FormField label="Примечание к версии" htmlFor="publish-note">
              <Input
                id="publish-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Необязательно"
                disabled={!canEdit}
              />
            </FormField>
          </div>
        </CardContent>
        <CardFooter className="justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {canEdit
              ? 'После публикации классификация получает статус «Опубликована».'
              : 'Публиковать версию могут владелец, руководитель и аналитик.'}
          </p>
          <Button
            type="button"
            onClick={() => publishMutation.mutate()}
            disabled={!canEdit || publishMutation.isPending}
          >
            {publishMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Опубликовать версию
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
