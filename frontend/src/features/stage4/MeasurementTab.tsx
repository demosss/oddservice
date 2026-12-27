import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Search } from 'lucide-react'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { MeasurementItem, TripPhase } from '@/types'

import { MeasurementForm } from './MeasurementForm'

interface MeasurementTabProps {
  projectId: number
  canEdit: boolean
}

export function MeasurementTab({ projectId, canEdit }: MeasurementTabProps) {
  const [layerFilter, setLayerFilter] = useState('')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const measurementQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'measurement'],
    queryFn: () => api.get<MeasurementItem[]>(`/projects/${projectId}/stage4/measurement`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })

  const significant = useMemo(
    () => (measurementQuery.data ?? []).filter((item) => item.is_significant),
    [measurementQuery.data],
  )
  const layers = useMemo(
    () => Array.from(new Set(significant.map((item) => item.layer_code).filter(Boolean))).sort(),
    [significant],
  )
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return significant.filter((item) => {
      if (layerFilter && item.layer_code !== layerFilter) return false
      if (!query) return true
      return `${item.code} ${item.name}`.toLowerCase().includes(query)
    })
  }, [significant, layerFilter, search])

  const completeCount = significant.filter((item) => item.complete).length
  const selected = significant.find((item) => item.id === selectedId) ?? null
  const phases = (phasesQuery.data ?? []).map((phase) => ({ code: phase.code, name: phase.name }))

  const columns: DataTableColumn<MeasurementItem>[] = [
    {
      key: 'code',
      header: 'Атрибут',
      render: (row) => (
        <div className="space-y-0.5">
          <p className="font-mono text-xs text-muted-foreground">{row.code}</p>
          <p className="text-sm font-medium">{row.name}</p>
        </div>
      ),
      sortValue: (row) => row.code,
    },
    {
      key: 'layer',
      header: 'Слой',
      render: (row) => row.layer_code || '–',
      sortValue: (row) => row.layer_code,
    },
    {
      key: 'sources',
      header: 'Источники данных',
      render: (row) => {
        const sources = row.measurement.sources
        if (!sources || !sources.main) return '–'
        const backup = Array.isArray(sources.backup) && sources.backup.length > 0
          ? ` (резерв: ${sources.backup.join(', ')})`
          : ''
        return `${sources.main}${backup}`
      },
    },
    {
      key: 'accuracy',
      header: 'Погрешность в рабочих условиях',
      render: (row) => row.measurement.accuracy_operating || '–',
    },
    {
      key: 'update',
      header: 'Частота обновления и задержка',
      render: (row) => {
        const rate = row.measurement.update_rate_hz
        const latency = row.measurement.latency_sec
        if (rate === null || rate === undefined) return '–'
        return latency === null || latency === undefined
          ? `${rate} Гц`
          : `${rate} Гц, ${latency} с`
      },
    },
    {
      key: 'receiver',
      header: 'Получатель значения',
      render: (row) => row.measurement.receiver || '–',
    },
    {
      key: 'forecast',
      header: 'Горизонт прогноза',
      render: (row) => {
        const value = row.measurement.forecast_horizon_sec
        return value === null || value === undefined ? '–' : `${value} с`
      },
    },
    {
      key: 'surrogate',
      header: 'Суррогатный атрибут',
      render: (row) => row.measurement.surrogate || '–',
    },
    {
      key: 'control',
      header: 'Способ контроля по фазам',
      render: (row) => {
        const control = row.measurement.control_by_phase ?? {}
        const entries = Object.entries(control)
        if (entries.length === 0) return '–'
        return entries.map(([phase, method]) => `${phase}: ${method}`).join('; ')
      },
    },
    {
      key: 'expansion',
      header: 'Мера расширения ОЭП',
      render: (row) => row.measurement.expansion_measure || '–',
    },
    {
      key: 'completeness',
      header: 'Полнота',
      render: (row) =>
        row.complete ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Заполнено
          </span>
        ) : (
          <span
            className="inline-flex items-center gap-1 text-xs font-medium text-destructive"
            title={row.missing_labels.join(', ')}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            Не заполнено
          </span>
        ),
      sortValue: (row) => (row.complete ? 1 : 0),
    },
  ]

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Форма 4.6. Паспорта параметров и измерения</CardTitle>
              <CardDescription>
                Значимые параметры классификации. Незаполненные паспорта отмечены красным
                индикатором.
              </CardDescription>
            </div>
            <Badge variant={completeCount === significant.length ? 'secondary' : 'destructive'}>
              Заполнено {completeCount} из {significant.length}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Поиск по коду или наименованию"
                aria-label="Поиск по параметрам"
                className="pl-9"
              />
            </div>
            <Select
              aria-label="Фильтр по слою"
              value={layerFilter}
              onChange={(event) => setLayerFilter(event.target.value)}
              className="sm:max-w-[240px]"
            >
              <option value="">Все слои</option>
              {layers.map((layer) => (
                <option key={layer} value={layer}>
                  {layer}
                </option>
              ))}
            </Select>
          </div>
        </CardContent>
      </Card>

      {measurementQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить паспорта измерений</AlertTitle>
          <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
        </Alert>
      ) : (
        <DataTable
          data={filtered}
          columns={columns}
          getRowKey={(row) => row.id}
          onRowClick={(row) => setSelectedId(row.id)}
          searchPlaceholder="Поиск по таблице"
          emptyTitle="Значимые параметры не заданы"
          emptyDescription="Проведите и примите пофункциональную экспертную оценку на вкладке «Оценка значимости»."
          minWidthClassName="min-w-[1300px]"
        />
      )}

      {filtered.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          Выберите строку таблицы, чтобы открыть форму паспорта измерения.
        </p>
      ) : null}

      {selected ? (
        <div className={cn(!selected.complete ? 'rounded-lg ring-1 ring-destructive/30' : undefined)}>
          <MeasurementForm
            key={selected.id}
            projectId={projectId}
            item={selected}
            phases={phases}
            canEdit={canEdit}
          />
        </div>
      ) : null}
    </div>
  )
}
