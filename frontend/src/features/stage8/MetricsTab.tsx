import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calculator, GitCompare, Loader2, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type {
  Stage8CompareMetrics,
  Stage8MeasureEffect,
  Stage8Metric,
  Stage8Specification,
} from '@/types'

import { formatNumber, formatPercent, measurePaybackLabel } from './stage8'

function toNumber(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (!text) return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

interface MeasureEffectPanelProps {
  projectId: number
  specId: number | null
  canEdit: boolean
  conditions?: string[]
}

export function MeasureEffectPanel({
  projectId,
  specId,
  canEdit,
  conditions = [],
}: MeasureEffectPanelProps) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [conditionKey, setConditionKey] = useState('')
  const [deltaRho, setDeltaRho] = useState('')
  const [tYear, setTYear] = useState('')
  const [cHour, setCHour] = useState('')
  const [kCosts, setKCosts] = useState('')
  const [criterion, setCriterion] = useState('')
  const [error, setError] = useState<string | null>(null)

  const effectsQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'measure-effects'],
    queryFn: () => api.get<Stage8MeasureEffect[]>(`/projects/${projectId}/stage8/measure-effects`),
  })
  const effects = useMemo(() => effectsQuery.data ?? [], [effectsQuery.data])

  const delta = toNumber(deltaRho)
  const tYearValue = toNumber(tYear)
  const cHourValue = toNumber(cHour)
  const kValue = toNumber(kCosts)
  const eta =
    delta !== null && tYearValue !== null && cHourValue !== null && kValue !== null && kValue > 0
      ? (delta * tYearValue * cHourValue) / kValue
      : null

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        condition_key: conditionKey.trim(),
        delta_rho: delta ?? 0,
        t_year_hours: tYearValue ?? 0,
        c_hour: cHourValue ?? 0,
        k_costs: kValue ?? 0,
        determining_criterion: criterion.trim() || null,
      }
      return api.post<Stage8MeasureEffect>(
        `/projects/${projectId}/stage8/specification/${specId}/measure-effects`,
        payload,
      )
    },
    onSuccess: () => {
      setError(null)
      invalidate()
      toast.success('Мера сохранена')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить меру'
      setError(message)
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage8/measure-effects/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Мера удалена')
    },
    onError: (cause) => {
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось удалить меру')
    },
  })

  const columns: DataTableColumn<Stage8MeasureEffect>[] = [
    { key: 'name', header: 'Мера', render: (row) => row.name },
    { key: 'condition', header: 'Условие', render: (row) => row.condition_key || '–' },
    { key: 'delta', header: 'Δρ', render: (row) => formatNumber(row.delta_rho) },
    { key: 't', header: 'T_год, ч', render: (row) => formatNumber(row.t_year_hours) },
    { key: 'c', header: 'c_ч', render: (row) => formatNumber(row.c_hour) },
    { key: 'k', header: 'K', render: (row) => formatNumber(row.k_costs) },
    { key: 'eta', header: 'η', render: (row) => formatNumber(row.eta, 4) },
    {
      key: 'payback',
      header: 'Вывод',
      render: (row) => (
        <span className={row.paid_back ? 'font-medium text-emerald-700' : 'text-muted-foreground'}>
          {measurePaybackLabel(row.eta)}
        </span>
      ),
    },
    {
      key: 'criterion',
      header: 'Определяющий критерий',
      render: (row) => row.determining_criterion || '–',
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => deleteMutation.mutate(row.id)}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Удалить
        </Button>
      ),
    })
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Эффект мер (шаг 8.8, проверка 8.8а)</CardTitle>
        <CardDescription>
          Эффективность меры η = Δρ · T_год · c_ч / K. При η &gt; 1 мера окупается. Мера должна
          воздействовать на определяющий критерий.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="Наименование меры" htmlFor="effect-name" className="sm:col-span-2">
            <Input id="effect-name" value={name} onChange={(event) => setName(event.target.value)} />
          </FormField>
          <FormField label="Расчётное условие" htmlFor="effect-condition">
            {conditions.length > 0 ? (
              <Select
                id="effect-condition"
                value={conditionKey}
                onChange={(event) => setConditionKey(event.target.value)}
              >
                <option value="">– все условия –</option>
                {conditions.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                id="effect-condition"
                value={conditionKey}
                onChange={(event) => setConditionKey(event.target.value)}
                placeholder="основной"
              />
            )}
          </FormField>
          <FormField label="Δρ (прирост доли ОА)" htmlFor="effect-delta">
            <Input id="effect-delta" value={deltaRho} onChange={(event) => setDeltaRho(event.target.value)} placeholder="0,05" />
          </FormField>
          <FormField label="T_год, ч" htmlFor="effect-t">
            <Input id="effect-t" value={tYear} onChange={(event) => setTYear(event.target.value)} placeholder="2000" />
          </FormField>
          <FormField label="c_ч, стоимость часа" htmlFor="effect-c">
            <Input id="effect-c" value={cHour} onChange={(event) => setCHour(event.target.value)} placeholder="1500" />
          </FormField>
          <FormField label="K, приведённые затраты" htmlFor="effect-k">
            <Input id="effect-k" value={kCosts} onChange={(event) => setKCosts(event.target.value)} placeholder="50000" />
          </FormField>
          <FormField label="Определяющий критерий" htmlFor="effect-criterion">
            <Input
              id="effect-criterion"
              value={criterion}
              onChange={(event) => setCriterion(event.target.value)}
              placeholder="dynamic"
            />
          </FormField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3" data-testid="measure-effect-result">
          <div className="text-sm">
            <span className="font-mono">η = </span>
            {eta === null ? (
              <span>–</span>
            ) : (
              <>
                <span className="font-mono font-medium">{formatNumber(eta, 4)}</span>
                <span
                  className={
                    eta > 1
                      ? 'ml-2 inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800'
                      : 'ml-2 inline-flex rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground'
                  }
                >
                  {measurePaybackLabel(eta)}
                </span>
              </>
            )}
          </div>
          {canEdit && specId ? (
            <Button
              type="button"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending || !name.trim() || eta === null}
            >
              {saveMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Сохранить меру
            </Button>
          ) : null}
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Ошибка сохранения меры</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <DataTable
          data={effects}
          columns={columns}
          getRowKey={(row) => row.id}
          searchPlaceholder="Поиск по мерам…"
          searchValue={(row) => [row.name, row.condition_key, row.determining_criterion].join(' ')}
          emptyTitle="Меры не рассчитаны"
          emptyDescription="Введите Δρ, T_год, c_ч и K, чтобы оценить окупаемость меры."
          minWidthClassName="min-w-[1000px]"
        />
      </CardContent>
    </Card>
  )
}

interface MetricsTabProps {
  projectId: number
  canEdit: boolean
}

interface AggregateInfo {
  expected_n_ho: number | null
  expected_oa_time_share: number | null
  p_x: number
}

export function MetricsTab({ projectId, canEdit }: MetricsTabProps) {
  const queryClient = useQueryClient()
  const [conditionKey, setConditionKey] = useState('')
  const [fromSpec, setFromSpec] = useState('')
  const [toSpec, setToSpec] = useState('')
  const [compareResult, setCompareResult] = useState<Stage8CompareMetrics | null>(null)
  const [compareError, setCompareError] = useState<string | null>(null)

  const specQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'specification'],
    queryFn: () => api.get<Stage8Specification | null>(`/projects/${projectId}/stage8/specification`),
  })
  const specification = specQuery.data ?? null
  const specId = specification?.id

  const versionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'versions'],
    queryFn: () => api.get<Stage8Specification[]>(`/projects/${projectId}/stage8/specifications`),
  })
  const versions = useMemo(() => versionsQuery.data ?? [], [versionsQuery.data])

  const metricsQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'metrics', specId],
    queryFn: () => api.get<Stage8Metric[]>(`/projects/${projectId}/stage8/specification/${specId}/metrics`),
    enabled: Boolean(specId),
  })
  const metrics = useMemo(() => metricsQuery.data ?? [], [metricsQuery.data])

  const conditions = useMemo(
    () => Array.from(new Set(metrics.map((item) => item.condition_key))).sort(),
    [metrics],
  )

  const computeMutation = useMutation({
    mutationFn: () =>
      api.post<Stage8Metric[]>(`/projects/${projectId}/stage8/specification/${specId}/metrics/compute`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
      toast.success('Метрики ПУЭ рассчитаны')
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось рассчитать метрики')
    },
  })

  const compareMutation = useMutation({
    mutationFn: () =>
      api.get<Stage8CompareMetrics>(
        `/projects/${projectId}/stage8/specification/${fromSpec}/compare?other=${toSpec}`,
      ),
    onSuccess: (result) => {
      setCompareError(null)
      setCompareResult(result)
    },
    onError: (error) => {
      setCompareResult(null)
      setCompareError(error instanceof ApiError ? error.message : 'Не удалось сравнить версии')
    },
  })

  const aggregate = useMemo<AggregateInfo>(() => {
    const first = metrics[0]
    return {
      expected_n_ho: first?.expected_n_ho ?? null,
      expected_oa_time_share: first?.expected_oa_time_share ?? null,
      p_x: first?.p_x ?? 0,
    }
  }, [metrics])

  const visible = useMemo(
    () => (conditionKey ? metrics.filter((item) => item.condition_key === conditionKey) : metrics),
    [metrics, conditionKey],
  )

  const columns: DataTableColumn<Stage8Metric>[] = [
    { key: 'condition', header: 'Расчётное условие', render: (row) => row.condition_key },
    {
      key: 'share',
      header: 'Доля навигации',
      render: (row) => formatNumber(row.navigation_share),
      sortValue: (row) => row.navigation_share,
    },
    {
      key: 'oa_length',
      header: 'ОА, % длины',
      render: (row) => formatPercent(row.oa_length_pct),
      sortValue: (row) => row.oa_length_pct,
    },
    {
      key: 'oa_time',
      header: 'ОА, % времени',
      render: (row) => formatPercent(row.oa_time_pct),
      sortValue: (row) => row.oa_time_pct,
    },
    { key: 'n_ho', header: 'N_ho', render: (row) => row.n_ho, sortValue: (row) => row.n_ho },
    {
      key: 'max_oa',
      header: 'Наиб. непрерывная ОА, с',
      render: (row) => formatNumber(row.max_continuous_oa_sec),
      sortValue: (row) => row.max_continuous_oa_sec,
    },
    { key: 'p_x', header: 'p×', render: (row) => formatNumber(row.p_x, 4), sortValue: (row) => row.p_x },
    {
      key: 'expected',
      header: 'E[N_ho] | рейс выполним',
      render: (row) => formatNumber(row.expected_n_ho),
      sortValue: (row) => row.expected_n_ho,
    },
    {
      key: 'avg_mu',
      header: 'Средняя μ',
      render: (row) => formatNumber(row.avg_mu),
      sortValue: (row) => row.avg_mu,
    },
    {
      key: 'goals',
      header: 'Цель достигнута',
      render: (row) => (
        <span className={row.condition_goals_met ? 'font-medium text-emerald-700' : 'text-destructive'}>
          {row.condition_goals_met ? 'Да' : 'Нет'}
        </span>
      ),
      sortValue: (row) => (row.condition_goals_met ? 1 : 0),
    },
  ]

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Метрики ПУЭ (шаг 8.7, форма 8.7)</CardTitle>
              <CardDescription>
                Доли режимов по длине и времени рейса, число передач N_ho, наибольшая непрерывная
                длительность ОА, невыполнимые условия p× и ожидания по выполнимым условиям.
              </CardDescription>
            </div>
            {canEdit && specification ? (
              <Button
                type="button"
                onClick={() => computeMutation.mutate()}
                disabled={computeMutation.isPending}
              >
                {computeMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Calculator className="h-4 w-4" />
                )}
                Рассчитать метрики
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {specQuery.isLoading || metricsQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : !specification ? (
            <Alert>
              <AlertTitle>Спецификация не создана</AlertTitle>
              <AlertDescription>
                Метрики ссылаются на версию спецификации и онтологии. Создайте спецификацию.
              </AlertDescription>
            </Alert>
          ) : (
            <>
              {metrics.length > 0 ? (
                <div className="flex flex-wrap items-end gap-4">
                  <FormField label="Расчётное условие" htmlFor="metrics-condition" className="w-64">
                    <Select
                      id="metrics-condition"
                      value={conditionKey}
                      onChange={(event) => setConditionKey(event.target.value)}
                    >
                      <option value="">Все условия</option>
                      {conditions.map((key) => (
                        <option key={key} value={key}>
                          {key}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <div className="pb-1 text-sm text-muted-foreground">
                    <p>
                      Ожидаемая доля ОА по времени:{' '}
                      <span className="font-medium text-foreground">
                        {aggregate.expected_oa_time_share === null
                          ? '–'
                          : formatNumber(aggregate.expected_oa_time_share, 3)}
                      </span>
                      . Ожидаемое N_ho:{' '}
                      <span className="font-medium text-foreground">
                        {aggregate.expected_n_ho === null ? '–' : formatNumber(aggregate.expected_n_ho, 3)}
                      </span>
                      . p×:{' '}
                      <span className="font-medium text-foreground">{formatNumber(aggregate.p_x, 4)}</span>.
                    </p>
                    <p className="font-mono text-xs">
                      J (область ОЭП):{' '}
                      {compareResult?.j_odd === null || compareResult?.j_odd === undefined
                        ? '–'
                        : formatNumber(compareResult.j_odd, 4)}
                      . J (карты):{' '}
                      {compareResult?.j_map === null || compareResult?.j_map === undefined
                        ? '–'
                        : formatNumber(compareResult.j_map, 4)}
                    </p>
                  </div>
                </div>
              ) : null}
              <DataTable
                data={visible}
                columns={columns}
                getRowKey={(row) => row.id}
                searchPlaceholder="Поиск по условиям…"
                searchValue={(row) => row.condition_key}
                emptyTitle="Метрики не рассчитаны"
                emptyDescription="Нажмите «Рассчитать метрики», чтобы рассчитать показатели по всем условиям карты ОЭП."
                minWidthClassName="min-w-[1200px]"
              />
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Сравнение версий (шаг 8.8)</CardTitle>
          <CardDescription>
            Сравнение только над одной онтологией. Для карт J – доля совпадающих ячеек, для ОЭП –
            объём пересечения к объёму объединения.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <FormField label="Базовая спецификация" htmlFor="metrics-compare-from">
              <Select
                id="metrics-compare-from"
                value={fromSpec}
                onChange={(event) => setFromSpec(event.target.value)}
              >
                <option value="">– выберите версию –</option>
                {versions.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.version} ({item.status_label})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Сравниваемая спецификация" htmlFor="metrics-compare-to">
              <Select
                id="metrics-compare-to"
                value={toSpec}
                onChange={(event) => setToSpec(event.target.value)}
              >
                <option value="">– выберите версию –</option>
                {versions.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.version} ({item.status_label})
                  </option>
                ))}
              </Select>
            </FormField>
            <Button
              type="button"
              variant="outline"
              disabled={!fromSpec || !toSpec || compareMutation.isPending}
              onClick={() => compareMutation.mutate()}
            >
              {compareMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <GitCompare className="h-4 w-4" />
              )}
              Сравнить версии
            </Button>
          </div>
          {compareError ? (
            <Alert variant="destructive">
              <AlertTitle>Сравнение недоступно</AlertTitle>
              <AlertDescription>{compareError}</AlertDescription>
            </Alert>
          ) : null}
          {compareResult ? (
            <div className="space-y-1 rounded-md border p-3 text-sm" data-testid="metrics-compare-result">
              <p className="font-medium">
                {compareResult.from_version} → {compareResult.to_version} (онтология{' '}
                {compareResult.ontology_version})
              </p>
              <p>J (область ОЭП): {formatNumber(compareResult.j_odd, 4)}</p>
              <p>J (карта ОЭП): {formatNumber(compareResult.j_map, 4)}</p>
              <p>Добавлено: {compareResult.added.length ? compareResult.added.join(', ') : 'нет'}</p>
              <p>Удалено: {compareResult.removed.length ? compareResult.removed.join(', ') : 'нет'}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <MeasureEffectPanel
        projectId={projectId}
        specId={specId ?? null}
        canEdit={canEdit}
        conditions={conditions}
      />
    </div>
  )
}
