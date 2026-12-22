import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Play, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import type {
  GroupingComputeResult,
  RouteSection,
  SectionGrouping,
} from '@/types'

import { formatNumber, parseNumberList, parseStringList } from './stage3'

interface GroupingTabProps {
  projectId: number
  canEdit: boolean
}

export function GroupingTab({ projectId, canEdit }: GroupingTabProps) {
  const queryClient = useQueryClient()
  const [k, setK] = useState('2')
  const [featuresText, setFeaturesText] = useState('width_rel, depth_rel')
  const [weightsText, setWeightsText] = useState('0.5, 0.5')
  const [result, setResult] = useState<GroupingComputeResult | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SectionGrouping | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const sectionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'sections'],
    queryFn: () => api.get<RouteSection[]>(`/projects/${projectId}/stage3/sections`),
  })
  const groupingsQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'section-groupings'],
    queryFn: () =>
      api.get<SectionGrouping[]>(`/projects/${projectId}/stage3/section-groupings`),
  })

  const sections = useMemo(() => sectionsQuery.data ?? [], [sectionsQuery.data])
  const groupings = useMemo(() => groupingsQuery.data ?? [], [groupingsQuery.data])

  const computeMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<GroupingComputeResult>(
        `/projects/${projectId}/stage3/section-groupings/compute`,
        body,
      ),
    onSuccess: (computed) => {
      setResult(computed)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(
        `Средний силуэт: ${formatNumber(computed.mean_silhouette, 3)}. Типы ${computed.type_mixing ? 'смешаны' : 'не смешаны'}.`,
      )
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось выполнить обобщение участков',
      )
    },
  })

  const saveMutation = useMutation({
    mutationFn: ({ payload, selected }: { payload: Record<string, unknown>; selected: boolean }) =>
      api.post<SectionGrouping>(`/projects/${projectId}/stage3/section-groupings`, {
        ...payload,
        selected,
      }),
    onSuccess: (_saved, variables) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(
        variables.selected ? 'Вариант сохранён и выбран' : 'Вариант обобщения сохранён',
      )
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось сохранить вариант обобщения',
      )
    },
  })

  const selectMutation = useMutation({
    mutationFn: (groupingId: number) =>
      api.patch<SectionGrouping>(`/stage3/section-groupings/${groupingId}`, {
        selected: true,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success('Вариант обобщения выбран')
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось выбрать вариант обобщения',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (groupingId: number) => api.delete(`/stage3/section-groupings/${groupingId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success('Вариант обобщения удалён')
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить вариант обобщения',
      )
    },
  })

  const handleCompute = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    const features = parseStringList(featuresText)
    const weightsList = parseNumberList(weightsText)
    if (features.length === 0) {
      setFormError('Укажите хотя бы один признак')
      return
    }
    if (features.length !== weightsList.length) {
      setFormError('Число весов должно совпадать с числом признаков')
      return
    }
    if (weightsList.some((value) => Number.isNaN(value) || value < 0)) {
      setFormError('Веса признаков должны быть неотрицательными числами')
      return
    }
    const total = weightsList.reduce((sum, value) => sum + value, 0)
    if (Math.abs(total - 1) > 1e-6) {
      setFormError(`Сумма весов признаков должна быть равна 1, сейчас ${total}`)
      return
    }
    const weights: Record<string, number> = {}
    features.forEach((feature, index) => {
      weights[feature] = weightsList[index]
    })
    computeMutation.mutate({
      k: Number(k) || 0,
      features,
      weights,
      save: false,
      selected: false,
    })
  }

  const saveResult = (selected: boolean) => {
    if (!result) return
    saveMutation.mutate({
      selected,
      payload: {
        k: result.k,
        labels: result.labels,
        mean_silhouette: result.mean_silhouette,
        type_mixing: result.type_mixing,
        stability_interval: result.stability_interval,
        details: result.details,
      },
    })
  }

  const columns: DataTableColumn<SectionGrouping>[] = [
    {
      key: 'k',
      header: 'Число групп k',
      render: (row) => row.k,
      sortValue: (row) => row.k,
    },
    {
      key: 'labels',
      header: 'Метки групп участков',
      render: (row) => {
        const codes = row.details.section_codes
        const objects = row.details.objects
        if (objects && objects.length > 0) {
          return (
            <span className="text-xs">
              {objects.map((item) => `${item.code ?? item.index + 1}→${item.cluster + 1}`).join(', ')}
            </span>
          )
        }
        if (Array.isArray(codes) && codes.length === row.labels.length) {
          return (
            <span className="text-xs">
              {row.labels.map((label, index) => `${String(codes[index])}→${label + 1}`).join(', ')}
            </span>
          )
        }
        return <span className="text-xs">{row.labels.join(', ')}</span>
      },
    },
    {
      key: 'silhouette',
      header: 'Средний силуэт',
      render: (row) => formatNumber(row.mean_silhouette, 3),
      sortValue: (row) => row.mean_silhouette,
    },
    {
      key: 'mixing',
      header: 'Смешение типов',
      render: (row) => (row.type_mixing ? <Badge variant="destructive">Да</Badge> : 'Нет'),
      sortValue: (row) => (row.type_mixing ? 1 : 0),
    },
    {
      key: 'stability',
      header: 'Интервал устойчивости',
      render: (row) => row.stability_interval || '–',
      sortValue: (row) => row.stability_interval,
    },
    {
      key: 'selected',
      header: 'Выбрано',
      render: (row) =>
        row.selected ? <Badge>Выбрано</Badge> : <Badge variant="muted">Нет</Badge>,
      sortValue: (row) => (row.selected ? 1 : 0),
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          {!row.selected ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => selectMutation.mutate(row.id)}
              disabled={selectMutation.isPending}
            >
              <CheckCircle2 className="h-4 w-4" />
              Выбрать
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить вариант k = ${row.k}`}
            onClick={() => setDeleteTarget(row)}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    })
  }

  if (sectionsQuery.isLoading) {
    return <div className="text-sm text-muted-foreground">Загрузка…</div>
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold">Обобщение участков (форма 3.7)</h2>
        <p className="text-sm text-muted-foreground">
          Нормируйте безразмерные признаки, задайте веса (сумма 1) и число групп k. Штраф за
          различие типов ω = 2. Выбор числа групп выполняется по максимальному среднему силуэту.
        </p>
      </div>

      {sections.length === 0 ? (
        <Alert>
          <AlertTitle>Участки не заданы</AlertTitle>
          <AlertDescription>
            Сначала создайте однородные участки на вкладке «Участки и граф».
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Расчёт обобщения</CardTitle>
            <CardDescription>
              Признаки берутся из атрибутов участков (например, width_rel, depth_rel). Тип
              участка определяется атрибутом type.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {canEdit ? (
              <form onSubmit={handleCompute} className="space-y-4" noValidate>
                {formError ? (
                  <Alert variant="destructive">
                    <AlertDescription>{formError}</AlertDescription>
                  </Alert>
                ) : null}
                <div className="grid gap-4 md:grid-cols-3">
                  <FormField label="Число групп k" htmlFor="grouping-k" required>
                    <Input
                      id="grouping-k"
                      type="number"
                      min={1}
                      max={Math.max(sections.length, 1)}
                      value={k}
                      onChange={(event) => setK(event.target.value)}
                    />
                  </FormField>
                  <FormField
                    label="Признаки (через запятую)"
                    htmlFor="grouping-features"
                    required
                  >
                    <Input
                      id="grouping-features"
                      value={featuresText}
                      onChange={(event) => setFeaturesText(event.target.value)}
                    />
                  </FormField>
                  <FormField
                    label="Веса признаков (через запятую)"
                    htmlFor="grouping-weights"
                    required
                    hint="Веса задаются пользователем и в сумме равны 1."
                  >
                    <Input
                      id="grouping-weights"
                      value={weightsText}
                      onChange={(event) => setWeightsText(event.target.value)}
                    />
                  </FormField>
                </div>
                <Button type="submit" disabled={computeMutation.isPending}>
                  {computeMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Рассчитать обобщение
                </Button>
              </form>
            ) : (
              <p className="text-sm text-muted-foreground">
                Расчёт доступен владельцу, руководителю и аналитику проекта.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {result ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Результат расчёта для k = {result.k}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">
                Средний силуэт: {formatNumber(result.mean_silhouette, 3)}
              </Badge>
              <Badge variant={result.type_mixing ? 'destructive' : 'default'}>
                {result.type_mixing ? 'Типы смешаны' : 'Типы не смешаны'}
              </Badge>
              <Badge variant="outline">
                Интервал устойчивости: {result.stability_interval || '–'}
              </Badge>
            </div>

            {result.details.objects && result.details.objects.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Участок</th>
                      <th className="px-3 py-2 font-medium">Тип</th>
                      <th className="px-3 py-2 font-medium">Группа</th>
                      <th className="px-3 py-2 font-medium">Силуэт</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.details.objects.map((item) => (
                      <tr key={item.index} className="border-b last:border-0">
                        <td className="px-3 py-2 font-mono text-xs">
                          {item.code || item.index + 1}
                        </td>
                        <td className="px-3 py-2">{item.type || '–'}</td>
                        <td className="px-3 py-2">{item.cluster + 1}</td>
                        <td className="px-3 py-2">{formatNumber(item.silhouette, 3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {result.variants.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Число групп k</th>
                      <th className="px-3 py-2 font-medium">Средний силуэт</th>
                      <th className="px-3 py-2 font-medium">Смешение типов</th>
                      <th className="px-3 py-2 font-medium">Интервал устойчивости</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.variants.map((variant) => (
                      <tr key={variant.k} className="border-b last:border-0">
                        <td className="px-3 py-2">{variant.k}</td>
                        <td className="px-3 py-2">{formatNumber(variant.mean_silhouette, 3)}</td>
                        <td className="px-3 py-2">{variant.type_mixing ? 'Да' : 'Нет'}</td>
                        <td className="px-3 py-2">{variant.stability_interval || '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => saveResult(false)}
                  disabled={saveMutation.isPending}
                >
                  Сохранить вариант
                </Button>
                <Button
                  type="button"
                  onClick={() => saveResult(true)}
                  disabled={saveMutation.isPending}
                >
                  Сохранить и выбрать
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-base font-semibold">Сохранённые варианты обобщения</h3>
        <DataTable
          data={groupings}
          columns={columns}
          getRowKey={(row) => row.id}
          searchPlaceholder="Поиск по вариантам…"
          searchValue={(row) => `${row.k} ${row.stability_interval}`}
          emptyTitle="Варианты обобщения не сохранены"
          emptyDescription="Выполните расчёт и сохраните вариант."
          minWidthClassName="min-w-[1000px]"
        />
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить вариант обобщения?"
        description={
          deleteTarget ? `Вариант с k = ${deleteTarget.k} будет удалён.` : ''
        }
        confirmLabel="Удалить вариант"
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await deleteMutation.mutateAsync(deleteTarget.id)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
