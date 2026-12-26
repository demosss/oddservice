import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Map as MapIcon, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage7MapBuildResult, Stage7MapCell, Stage7MapSettings } from '@/types'

import { OddMapStrip } from './OddMapStrip'
import {
  MAP_MODES,
  MAP_MODE_LABELS,
  formatNumber,
  formatWhole,
  mapModeColor,
  mergeMapRows,
  parseOptionalNumber,
  type MapRow,
} from './stage7'

interface MapTabProps {
  projectId: number
  canEdit: boolean
}

function ModeBadge({ mode }: { mode: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className="inline-block h-2.5 w-2.5 rounded-sm"
        style={{ backgroundColor: mapModeColor(mode) }}
      />
      {mode}
    </span>
  )
}

export function MapTab({ projectId, canEdit }: MapTabProps) {
  const queryClient = useQueryClient()
  const [condition, setCondition] = useState('')
  const [cellSize, setCellSize] = useState('')
  const [targetInput, setTargetInput] = useState('')
  const [keysInput, setKeysInput] = useState('')
  const [lastBuild, setLastBuild] = useState<Stage7MapBuildResult | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editRow, setEditRow] = useState<{ cell: Stage7MapCell; row: MapRow } | null>(null)
  const [editMode, setEditMode] = useState('')
  const [editSpeed, setEditSpeed] = useState('')
  const [editPoint, setEditPoint] = useState('')
  const [editErrors, setEditErrors] = useState<string[]>([])

  const settingsQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'map-settings'],
    queryFn: () => api.get<Stage7MapSettings>(`/projects/${projectId}/stage7/map/settings`),
  })
  const cellsQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'map'],
    queryFn: () => api.get<Stage7MapCell[]>(`/projects/${projectId}/stage7/map`),
  })
  const settings = settingsQuery.data
  const keys = useMemo(() => settings?.condition_keys ?? [], [settings])

  useEffect(() => {
    if (!settings) return
    setCellSize(String(settings.map_cell_size))
    setTargetInput(
      settings.target_oa_share === null ? '' : String(Number((settings.target_oa_share * 100).toFixed(2))),
    )
    setKeysInput(settings.condition_keys.join(', '))
  }, [settings])

  useEffect(() => {
    if (keys.length > 0 && !keys.includes(condition)) setCondition(keys[0])
  }, [keys, condition])

  const cellsByCondition = useMemo(() => {
    const grouped: Record<string, Stage7MapCell[]> = {}
    for (const cell of cellsQuery.data ?? []) {
      grouped[cell.condition_key] = [...(grouped[cell.condition_key] ?? []), cell]
    }
    return grouped
  }, [cellsQuery.data])
  const selectedCells = cellsByCondition[condition] ?? []
  const rows = useMemo(() => mergeMapRows(cellsByCondition, keys), [cellsByCondition, keys])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }
  const errorText = (error: unknown, fallback: string) =>
    error instanceof ApiError ? error.message : fallback

  const buildMutation = useMutation({
    mutationFn: () => {
      const size = parseOptionalNumber(cellSize)
      return api.post<Stage7MapBuildResult>(`/projects/${projectId}/stage7/map/build`, {
        condition_key: condition,
        cell_size: size,
      })
    },
    onSuccess: (result) => {
      setLastBuild(result)
      invalidate()
      toast.success(`Карта построена: ${result.cells.length} ячеек`)
    },
    onError: (error) => toast.error(errorText(error, 'Не удалось построить карту ОЭП')),
  })

  const deleteMutation = useMutation({
    mutationFn: () =>
      api.delete(`/projects/${projectId}/stage7/map?condition_key=${encodeURIComponent(condition)}`),
    onSuccess: () => {
      setLastBuild(null)
      setConfirmDelete(false)
      invalidate()
      toast.success('Карта условия очищена')
    },
    onError: (error) => toast.error(errorText(error, 'Не удалось очистить карту')),
  })

  const settingsMutation = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {}
      const size = parseOptionalNumber(cellSize)
      if (size !== null) body.map_cell_size = size
      const target = parseOptionalNumber(targetInput)
      body.target_oa_share = target === null ? null : target / 100
      const parsedKeys = keysInput
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
      if (parsedKeys.length > 0 && parsedKeys.join('|') !== keys.join('|')) {
        body.condition_keys = parsedKeys
      }
      return api.put<Stage7MapSettings>(`/projects/${projectId}/stage7/map/settings`, body)
    },
    onSuccess: () => {
      invalidate()
      toast.success('Параметры карты сохранены')
    },
    onError: (error) => toast.error(errorText(error, 'Не удалось сохранить параметры карты')),
  })

  const patchMutation = useMutation({
    mutationFn: (payload: { id: number; body: Record<string, unknown> }) =>
      api.patch<Stage7MapCell>(`/projects/${projectId}/stage7/map/cells/${payload.id}`, payload.body),
    onSuccess: () => {
      invalidate()
      toast.success('Ячейка карты обновлена')
      setEditRow(null)
    },
    onError: (error) => {
      const message = errorText(error, 'Не удалось сохранить ячейку')
      setEditErrors([message])
      toast.error(message)
    },
  })

  const openEdit = (row: MapRow) => {
    const middle = (row.start + row.end) / 2
    const cell = selectedCells.find((item) => item.start_pos <= middle && middle < item.end_pos)
    if (!cell) return
    setEditRow({ cell, row })
    setEditMode(cell.mode)
    setEditSpeed(cell.v_lim === null ? '' : String(cell.v_lim))
    setEditPoint(cell.request_point === null ? '' : String(cell.request_point))
    setEditErrors([])
  }

  const submitEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editRow) return
    const speed = parseOptionalNumber(editSpeed)
    const point = parseOptionalNumber(editPoint)
    if (editSpeed.trim() && speed === null) {
      setEditErrors(['Предельная скорость должна быть числом'])
      return
    }
    if (editPoint.trim() && point === null) {
      setEditErrors(['Точка запроса должна быть числом'])
      return
    }
    patchMutation.mutate({
      id: editRow.cell.id,
      body: { mode: editMode, v_lim: speed, request_point: point },
    })
  }

  const columns: DataTableColumn<MapRow>[] = [
    {
      key: 'start',
      header: 'От',
      render: (row) => formatWhole(row.start),
      sortValue: (row) => row.start,
    },
    {
      key: 'end',
      header: 'До',
      render: (row) => formatWhole(row.end),
      sortValue: (row) => row.end,
    },
    {
      key: 'phase',
      header: 'Фаза или узел',
      render: (row) => (row.node ? `${row.phase} / ${row.node}` : row.phase || '–'),
      sortValue: (row) => row.phase,
    },
  ]
  keys.forEach((key) => {
    columns.push({
      key: `mode-${key}`,
      header: `Режим (${key})`,
      render: (row) => {
        const value = row.conditions[key]
        return value ? <ModeBadge mode={value.mode} /> : '–'
      },
      sortValue: (row) => row.conditions[key]?.mode ?? '',
    })
    columns.push({
      key: `vlim-${key}`,
      header: `v_lim (${key})`,
      render: (row) => formatNumber(row.conditions[key]?.vLim, 2),
      sortValue: (row) => row.conditions[key]?.vLim ?? null,
    })
  })
  columns.push({
    key: 'request',
    header: 'Точка запроса',
    render: (row) => (row.requestPoint === null ? '–' : formatWhole(row.requestPoint)),
    sortValue: (row) => row.requestPoint,
  })
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <Button type="button" variant="ghost" size="sm" onClick={() => openEdit(row)}>
          Изменить
        </Button>
      ),
    })
  }

  if (settingsQuery.isLoading || cellsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Карта ОЭП маршрута (форма 7.7)</h2>
        <p className="text-sm text-muted-foreground">
          Режим ячейки определяется самой ограничивающей функцией фазы: × ≺ НУ ≺ КУ ≺ ОА. Если
          часть функций вне ОЭП, режим ячейки – РС. Позиции заданы в единицах длины маршрута
          этапа 3, расстояния запроса d_req берутся из формы 7.5 в тех же единицах.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Параметры карты</CardTitle>
          <CardDescription>
            Размер ячейки, целевая доля ОА ρ* и расчётные условия. Условия по умолчанию совпадают с
            расчётными факторами участков этапа 3
            {settings?.condition_keys_source === 'settings' ? ' (сейчас заданы вручную)' : ''}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4 md:grid-cols-4"
            onSubmit={(event) => {
              event.preventDefault()
              settingsMutation.mutate()
            }}
            noValidate
          >
            <FormField label="Размер ячейки (map_cell_size)" htmlFor="map-cell-size">
              <Input
                id="map-cell-size"
                inputMode="decimal"
                value={cellSize}
                disabled={!canEdit}
                onChange={(event) => setCellSize(event.target.value)}
              />
            </FormField>
            <FormField label="Целевая доля ОА ρ*, %" htmlFor="map-target">
              <Input
                id="map-target"
                inputMode="decimal"
                placeholder="не задана"
                value={targetInput}
                disabled={!canEdit}
                onChange={(event) => setTargetInput(event.target.value)}
              />
            </FormField>
            <FormField label="Расчётные условия (через запятую)" htmlFor="map-keys">
              <Input
                id="map-keys"
                value={keysInput}
                disabled={!canEdit}
                onChange={(event) => setKeysInput(event.target.value)}
              />
            </FormField>
            <div className="flex items-end">
              <Button type="submit" variant="outline" disabled={!canEdit || settingsMutation.isPending}>
                {settingsMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Сохранить параметры
              </Button>
            </div>
          </form>
          <p className="mt-3 text-xs text-muted-foreground">
            Минимальная длина режимного участка l_min = {formatWhole(settings?.l_min)}. Более
            короткие участки присоединяются к соседнему с более строгим режимом.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Построение карты</CardTitle>
          <CardDescription>
            Выберите расчётное условие и постройте карту по участкам, графу и режимам ПУЭ. Повторное
            построение заменяет карту условия.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <FormField label="Расчётное условие" htmlFor="map-condition">
              <Select
                id="map-condition"
                value={condition}
                onChange={(event) => setCondition(event.target.value)}
              >
                {keys.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </Select>
            </FormField>
            <Button
              type="button"
              disabled={!canEdit || !condition || buildMutation.isPending}
              onClick={() => buildMutation.mutate()}
            >
              {buildMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MapIcon className="h-4 w-4" />
              )}
              Построить карту
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!canEdit || selectedCells.length === 0 || deleteMutation.isPending}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-4 w-4" />
              Очистить карту условия
            </Button>
            <Badge variant="secondary">Ячеек: {selectedCells.length}</Badge>
          </div>

          {buildMutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Карту построить не удалось</AlertTitle>
              <AlertDescription>
                {errorText(buildMutation.error, 'Проверьте данные этапов 3–5 и композицию ПУЭ.')}
              </AlertDescription>
            </Alert>
          ) : null}

          {lastBuild && lastBuild.condition_key === condition ? (
            <div className="space-y-2" data-testid="map-build-report">
              <p className="text-sm">
                Размер ячейки: {formatWhole(lastBuild.cell_size)}, l_min = {formatWhole(lastBuild.l_min)}.
                Устранено коротких участков: {lastBuild.removed_short.length}.
              </p>
              {lastBuild.removed_short.length > 0 ? (
                <Alert>
                  <AlertTitle>Удалены короткие режимные участки</AlertTitle>
                  <AlertDescription>
                    <ul className="list-inside list-disc">
                      {lastBuild.removed_short.map((item) => (
                        <li key={`${item.start}-${item.end}`}>
                          {formatWhole(item.start)}–{formatWhole(item.end)} (длина{' '}
                          {formatWhole(item.length)} &lt; {formatWhole(lastBuild.l_min)}):{' '}
                          {item.from_mode} → {item.to_mode}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}
              {lastBuild.kept_short.length > 0 ? (
                <Alert variant="destructive">
                  <AlertTitle>Короткие участки строже соседей сохранены</AlertTitle>
                  <AlertDescription>
                    <ul className="list-inside list-disc">
                      {lastBuild.kept_short.map((item) => (
                        <li key={`${item.start}-${item.end}`}>
                          {formatWhole(item.start)}–{formatWhole(item.end)}: режим {item.mode},
                          длина {formatWhole(item.length)}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}
              {lastBuild.warnings.map((warning) => (
                <Alert key={warning}>
                  <AlertDescription>{warning}</AlertDescription>
                </Alert>
              ))}
            </div>
          ) : null}

          {selectedCells.length > 0 ? (
            <OddMapStrip cells={selectedCells} title={`Карта условия «${condition}»`} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Для условия «{condition}» карта ещё не построена.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Таблица карты ОЭП (форма 7.7)</CardTitle>
          <CardDescription>
            Строки объединяют ячейки всех условий. Изменение строки правит ячейку выбранного выше
            условия и пересчитывает доли ОА.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={rows}
            columns={columns}
            getRowKey={(row) => `${row.start}-${row.end}`}
            searchPlaceholder="Поиск по фазе или узлу…"
            searchValue={(row) => [row.phase, row.node ?? ''].join(' ')}
            emptyTitle="Карта ОЭП не построена"
            emptyDescription="Постройте карту для расчётного условия."
            minWidthClassName="min-w-[900px]"
            pageSize={25}
          />
        </CardContent>
      </Card>

      <Dialog
        open={editRow !== null}
        onOpenChange={(open) => {
          if (!open) setEditRow(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ячейка карты</DialogTitle>
            <DialogDescription>
              {editRow
                ? `Условие «${condition}», ${formatWhole(editRow.cell.start_pos)}–${formatWhole(editRow.cell.end_pos)}, ${editRow.cell.phase_code}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitEdit} className="space-y-4" noValidate>
            {editErrors.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>{editErrors.join('. ')}</AlertDescription>
              </Alert>
            ) : null}
            <FormField label="Режим" htmlFor="map-edit-mode">
              <Select
                id="map-edit-mode"
                value={editMode}
                onChange={(event) => setEditMode(event.target.value)}
              >
                {MAP_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {MAP_MODE_LABELS[mode]}
                  </option>
                ))}
              </Select>
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Предельная скорость v_lim" htmlFor="map-edit-speed">
                <Input
                  id="map-edit-speed"
                  inputMode="decimal"
                  value={editSpeed}
                  onChange={(event) => setEditSpeed(event.target.value)}
                />
              </FormField>
              <FormField label="Точка запроса" htmlFor="map-edit-point">
                <Input
                  id="map-edit-point"
                  inputMode="decimal"
                  value={editPoint}
                  onChange={(event) => setEditPoint(event.target.value)}
                />
              </FormField>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditRow(null)}>
                Отмена
              </Button>
              <Button type="submit" disabled={patchMutation.isPending}>
                {patchMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Сохранить ячейку
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Очистить карту условия?"
        description={`Ячейки карты и доли ОА для условия «${condition}» будут удалены. Меры расширения сохранятся.`}
        confirmLabel="Очистить карту"
        onConfirm={async () => {
          try {
            await deleteMutation.mutateAsync()
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
