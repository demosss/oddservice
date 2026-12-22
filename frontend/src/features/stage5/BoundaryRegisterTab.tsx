import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Save } from 'lucide-react'
import { toast } from 'sonner'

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
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage5BoundaryRegisterEntry, Stage5Pair } from '@/types'

import {
  BOUNDARY_CLASS_LABELS,
  BOUNDARY_CLASS_OPTIONS,
  formatNumber,
  parseOptionalNumber,
  STRATEGY_LABELS,
  STRATEGY_OPTIONS,
} from './stage5'

interface BoundaryRegisterTabProps {
  projectId: number
  canEdit: boolean
  initialPairId: number | null
}

export function HysteresisCheck({ entry }: { entry: Stage5BoundaryRegisterEntry }) {
  if (entry.hysteresis_h === null || entry.hysteresis_min === null) {
    return <span className="text-xs text-muted-foreground">не рассчитан</span>
  }
  const passed = entry.hysteresis_ok ?? entry.hysteresis_h >= entry.hysteresis_min
  return (
    <Badge
      variant={passed ? 'default' : 'destructive'}
      data-testid={`hysteresis-check-${entry.id}`}
    >
      h ≥ 2σ: {passed ? 'выполнено' : 'не выполнено'} (h = {formatNumber(entry.hysteresis_h, 2)},
      2σ = {formatNumber(entry.hysteresis_min, 2)})
    </Badge>
  )
}

export function BoundaryRegisterTable({
  entries,
  canEdit,
  onEdit,
}: {
  entries: Stage5BoundaryRegisterEntry[]
  canEdit?: boolean
  onEdit?: (entry: Stage5BoundaryRegisterEntry) => void
}) {
  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Реестр границ не заполнен. Нажмите «Сформировать записи по границам».
      </p>
    )
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1500px] text-sm" data-testid="boundary-register-table">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-2 pr-2">Атрибут, условие</th>
            <th className="py-2 pr-2">θ*, k*</th>
            <th className="py-2 pr-2">Класс</th>
            <th className="py-2 pr-2">β</th>
            <th className="py-2 pr-2">θ_пред</th>
            <th className="py-2 pr-2">h</th>
            <th className="py-2 pr-2">θ_возвр</th>
            <th className="py-2 pr-2">Стратегия</th>
            <th className="py-2 pr-2">Способ контроля, мера</th>
            <th className="py-2 pr-2">Прослеживаемость</th>
            {canEdit ? <th className="py-2 pr-2">Действия</th> : null}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} className="border-b align-top">
              <td className="py-2 pr-2">
                <span className="font-mono text-xs">{entry.attribute_code}</span>
                <div>{entry.condition_operator}</div>
              </td>
              <td className="py-2 pr-2">
                <div data-testid={`register-theta-${entry.id}`}>
                  θ* = {formatNumber(entry.theta_star)}
                </div>
                <div className="text-xs text-muted-foreground">k*: {entry.k_star || '–'}</div>
              </td>
              <td className="py-2 pr-2">
                {entry.boundary_class ? (
                  <Badge variant="secondary">{entry.boundary_class}</Badge>
                ) : (
                  '–'
                )}
              </td>
              <td className="py-2 pr-2" data-testid={`register-beta-${entry.id}`}>
                {formatNumber(entry.buffer_beta)}
              </td>
              <td className="py-2 pr-2" data-testid={`register-theta-pred-${entry.id}`}>
                {formatNumber(entry.theta_pred)}
              </td>
              <td className="py-2 pr-2">
                <div data-testid={`register-h-${entry.id}`}>{formatNumber(entry.hysteresis_h)}</div>
                <HysteresisCheck entry={entry} />
              </td>
              <td className="py-2 pr-2" data-testid={`register-theta-return-${entry.id}`}>
                {formatNumber(entry.theta_return)}
              </td>
              <td className="py-2 pr-2" data-testid={`register-strategy-${entry.id}`}>
                {entry.strategy || '–'}
              </td>
              <td className="py-2 pr-2">
                <div data-testid={`register-control-${entry.id}`}>
                  {entry.control_method || '–'}
                </div>
                {!entry.observability_ok ? (
                  <div className="text-xs text-destructive" data-testid={`register-observability-${entry.id}`}>
                    Наблюдаемость не обеспечена. Мера: {entry.measure || 'не указана'}
                  </div>
                ) : null}
                {entry.measure ? (
                  <div className="text-xs text-muted-foreground">Мера: {entry.measure}</div>
                ) : null}
              </td>
              <td className="py-2 pr-2 text-xs">
                <div>Норма: {entry.traceability.norm || '–'}</div>
                <div>Расчёт: {entry.traceability.calculation || '–'}</div>
                <div>Версия: {entry.traceability.classification_version || '–'}</div>
              </td>
              {canEdit ? (
                <td className="py-2 pr-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onEdit?.(entry)}
                  >
                    <Pencil className="mr-1 h-3 w-3" />
                    Редактировать
                  </Button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

interface EntryForm {
  boundary_class: string
  derivative_max: string
  t_obs: string
  mvr: string
  delta: string
  vg: string
  spatial: boolean
  sigma_a: string
  h: string
  strategies: string[]
  control_method: string
  measure: string
  observability_ok: boolean
  norm: string
  calculation: string
  classification_version: string
  notes: string
}

function emptyEntryForm(entry: Stage5BoundaryRegisterEntry): EntryForm {
  const trace = entry.traceability ?? {}
  const sigma = trace.sigma_a
  return {
    boundary_class: entry.boundary_class || 'оценочная',
    derivative_max: '',
    t_obs: '0',
    mvr: '90',
    delta: '90',
    vg: '',
    spatial: false,
    sigma_a: sigma !== undefined && sigma !== null ? String(sigma) : '0',
    h: entry.hysteresis_h !== null ? String(entry.hysteresis_h) : '0',
    strategies: (entry.strategy || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    control_method: entry.control_method,
    measure: entry.measure,
    observability_ok: entry.observability_ok,
    norm: String(trace.norm ?? ''),
    calculation: String(trace.calculation ?? ''),
    classification_version: String(trace.classification_version ?? ''),
    notes: entry.notes,
  }
}

export function BoundaryRegisterTab({
  projectId,
  canEdit,
  initialPairId,
}: BoundaryRegisterTabProps) {
  const queryClient = useQueryClient()
  const [pairId, setPairId] = useState<number | null>(initialPairId)
  const [editing, setEditing] = useState<Stage5BoundaryRegisterEntry | null>(null)
  const [entryForm, setEntryForm] = useState<EntryForm | null>(null)
  const [formError, setFormError] = useState('')

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })
  const registerQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pair', pairId, 'boundary-register'],
    queryFn: () =>
      api.get<Stage5BoundaryRegisterEntry[]>(
        `/projects/${projectId}/stage5/pairs/${pairId}/boundary-register`,
      ),
    enabled: pairId !== null,
  })

  useEffect(() => {
    if (initialPairId !== null) setPairId(initialPairId)
  }, [initialPairId])

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const entries = useMemo(() => registerQuery.data ?? [], [registerQuery.data])
  const pair = useMemo(() => pairs.find((item) => item.id === pairId) ?? null, [pairs, pairId])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
  }

  const generateMutation = useMutation({
    mutationFn: () =>
      api.post<Stage5BoundaryRegisterEntry[]>(
        `/projects/${projectId}/stage5/pairs/${pairId}/boundary-register/generate`,
      ),
    onSuccess: () => {
      toast.success('Записи реестра границ сформированы')
      invalidate()
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сформировать реестр')
    },
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!editing || !entryForm) throw new Error('Запись не выбрана')
      const calcInputs: Record<string, unknown> = {
        boundary_class: entryForm.boundary_class,
        mvr: parseOptionalNumber(entryForm.mvr) ?? 0,
        delta: parseOptionalNumber(entryForm.delta) ?? 0,
        sigma_a: parseOptionalNumber(entryForm.sigma_a) ?? 0,
        h: parseOptionalNumber(entryForm.h) ?? 0,
        spatial: entryForm.spatial,
        strategy: entryForm.strategies.join(', '),
        control_method: entryForm.control_method,
        observability_ok: entryForm.observability_ok,
      }
      if (entryForm.spatial) {
        calcInputs.vg = parseOptionalNumber(entryForm.vg)
      } else {
        calcInputs.derivative_max = parseOptionalNumber(entryForm.derivative_max)
        calcInputs.t_obs = parseOptionalNumber(entryForm.t_obs) ?? 0
      }
      return api.put<Stage5BoundaryRegisterEntry>(
        `/projects/${projectId}/stage5/pairs/${pairId}/boundary-register/${editing.id}`,
        {
          boundary_class: entryForm.boundary_class,
          control_method: entryForm.control_method,
          measure: entryForm.measure,
          observability_ok: entryForm.observability_ok,
          strategy: entryForm.strategies.join(', '),
          notes: entryForm.notes,
          traceability: {
            norm: entryForm.norm,
            calculation: entryForm.calculation,
            classification_version: entryForm.classification_version,
          },
          calc_inputs: calcInputs,
        },
      )
    },
    onSuccess: () => {
      toast.success('Свойства границы сохранены')
      setEditing(null)
      setEntryForm(null)
      setFormError('')
      invalidate()
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить свойства границы'
      setFormError(message)
      toast.error(message)
    },
  })

  const openEdit = (entry: Stage5BoundaryRegisterEntry) => {
    setEditing(entry)
    setEntryForm(emptyEntryForm(entry))
    setFormError('')
  }

  const updateForm = (patch: Partial<EntryForm>) => {
    setEntryForm((current) => (current ? { ...current, ...patch } : current))
  }

  const toggleStrategy = (code: string) => {
    if (!entryForm) return
    const has = entryForm.strategies.includes(code)
    updateForm({
      strategies: has
        ? entryForm.strategies.filter((item) => item !== code)
        : [...entryForm.strategies, code],
    })
  }

  if (pairsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  const needsMeasure =
    entryForm !== null && !entryForm.observability_ok && !entryForm.measure.trim()

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Реестр границ (форма 5.8)</CardTitle>
          <CardDescription>
            Эксплуатационные свойства каждой границы: класс, буфер предупреждения β, порог
            предупреждения θ_пред, гистерезис h ≥ 2σ_A, порог возврата θ_возвр, стратегия
            удержания, способ контроля и прослеживаемость.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <FormField label="Пара «функция × фаза»" htmlFor="stage5-register-pair">
              <Select
                id="stage5-register-pair"
                value={pairId === null ? '' : String(pairId)}
                onChange={(event) => setPairId(event.target.value ? Number(event.target.value) : null)}
              >
                <option value="">Выберите пару</option>
                {pairs.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.code}: {item.function_name || item.function_code} /{' '}
                    {item.phase_name || item.phase_code} ({item.fo_mode})
                  </option>
                ))}
              </Select>
            </FormField>
            {canEdit ? (
              <Button
                type="button"
                onClick={() => generateMutation.mutate()}
                disabled={pair === null || generateMutation.isPending}
              >
                <Plus className="mr-2 h-4 w-4" />
                Сформировать записи по границам
              </Button>
            ) : null}
          </div>

          {pair === null ? (
            <p className="text-sm text-muted-foreground">
              Пары не сформированы или не выбраны. Выполните шаг 5.1 на вкладке «Пары».
            </p>
          ) : registerQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <BoundaryRegisterTable entries={entries} canEdit={canEdit} onEdit={openEdit} />
          )}
        </CardContent>
      </Card>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditing(null)
            setEntryForm(null)
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Свойства границы {editing ? `${editing.attribute_code} ${editing.condition_operator}` : ''}
            </DialogTitle>
            <DialogDescription>
              β = |dA/dt|_max · (t_obs + МВР + Δ) или β = vg · (МВР + Δ) для пространственной
              границы. h = max(h, 2·σ_A). θ_пред = θ* + β для A ≥ θ, θ* − β для A ≤ θ.
            </DialogDescription>
          </DialogHeader>
          {entryForm ? (
            <div className="space-y-4">
              {formError ? (
                <Alert variant="destructive">
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Класс границы" htmlFor="stage5-register-class">
                  <Select
                    id="stage5-register-class"
                    value={entryForm.boundary_class}
                    onChange={(event) => updateForm({ boundary_class: event.target.value })}
                  >
                    {BOUNDARY_CLASS_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {BOUNDARY_CLASS_LABELS[option]}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Способ контроля" htmlFor="stage5-register-control">
                  <Input
                    id="stage5-register-control"
                    value={entryForm.control_method}
                    onChange={(event) => updateForm({ control_method: event.target.value })}
                  />
                </FormField>
                <FormField label="|dA/dt|_max" htmlFor="stage5-register-derivative">
                  <Input
                    id="stage5-register-derivative"
                    value={entryForm.derivative_max}
                    disabled={entryForm.spatial}
                    onChange={(event) => updateForm({ derivative_max: event.target.value })}
                  />
                </FormField>
                <FormField label="Время наблюдения t_obs, с" htmlFor="stage5-register-tobs">
                  <Input
                    id="stage5-register-tobs"
                    value={entryForm.t_obs}
                    disabled={entryForm.spatial}
                    onChange={(event) => updateForm({ t_obs: event.target.value })}
                  />
                </FormField>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={entryForm.spatial}
                      onChange={(event) => updateForm({ spatial: event.target.checked })}
                    />
                    Пространственная граница (β = vg · (МВР + Δ))
                  </label>
                </div>
                <FormField label="Скорость vg, м/с" htmlFor="stage5-register-vg">
                  <Input
                    id="stage5-register-vg"
                    value={entryForm.vg}
                    disabled={!entryForm.spatial}
                    onChange={(event) => updateForm({ vg: event.target.value })}
                  />
                </FormField>
                <FormField label="МВР, с" htmlFor="stage5-register-mvr">
                  <Input
                    id="stage5-register-mvr"
                    value={entryForm.mvr}
                    onChange={(event) => updateForm({ mvr: event.target.value })}
                  />
                </FormField>
                <FormField label="Запас Δ, с" htmlFor="stage5-register-delta">
                  <Input
                    id="stage5-register-delta"
                    value={entryForm.delta}
                    onChange={(event) => updateForm({ delta: event.target.value })}
                  />
                </FormField>
                <FormField label="СКО σ_A" htmlFor="stage5-register-sigma">
                  <Input
                    id="stage5-register-sigma"
                    value={entryForm.sigma_a}
                    onChange={(event) => updateForm({ sigma_a: event.target.value })}
                  />
                </FormField>
                <FormField label="Гистерезис h (не менее 2σ_A)" htmlFor="stage5-register-h">
                  <Input
                    id="stage5-register-h"
                    value={entryForm.h}
                    onChange={(event) => updateForm({ h: event.target.value })}
                  />
                </FormField>
              </div>

              <div>
                <p className="mb-2 text-sm font-medium">Стратегия удержания</p>
                <div className="flex flex-wrap gap-3">
                  {STRATEGY_OPTIONS.map((code) => (
                    <label key={code} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={entryForm.strategies.includes(code)}
                        onChange={() => toggleStrategy(code)}
                      />
                      {STRATEGY_LABELS[code]}
                    </label>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={entryForm.observability_ok}
                  onChange={(event) => updateForm({ observability_ok: event.target.checked })}
                />
                Наблюдаемость обеспечена (способ своевременно и точно определить приближение к границе)
              </label>

              <FormField label="Мера при отсутствии наблюдаемости" htmlFor="stage5-register-measure">
                <Textarea
                  id="stage5-register-measure"
                  rows={2}
                  value={entryForm.measure}
                  onChange={(event) => updateForm({ measure: event.target.value })}
                />
              </FormField>
              {needsMeasure ? (
                <Alert variant="destructive" data-testid="register-measure-required">
                  <AlertTitle>Требуется мера</AlertTitle>
                  <AlertDescription>
                    Наблюдаемость не обеспечена. Укажите меру: суррогатный параметр, более точный
                    источник, сужение порога или запрет ОА.
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField label="Норма" htmlFor="stage5-register-norm">
                  <Input
                    id="stage5-register-norm"
                    value={entryForm.norm}
                    onChange={(event) => updateForm({ norm: event.target.value })}
                    placeholder="Код утверждения или требования"
                  />
                </FormField>
                <FormField label="Расчёт или модель" htmlFor="stage5-register-calculation">
                  <Input
                    id="stage5-register-calculation"
                    value={entryForm.calculation}
                    onChange={(event) => updateForm({ calculation: event.target.value })}
                    placeholder="Критерий и версия данных"
                  />
                </FormField>
                <FormField
                  label="Версия классификации"
                  htmlFor="stage5-register-version"
                >
                  <Input
                    id="stage5-register-version"
                    value={entryForm.classification_version}
                    onChange={(event) =>
                      updateForm({ classification_version: event.target.value })
                    }
                  />
                </FormField>
              </div>
              <FormField label="Примечание" htmlFor="stage5-register-notes">
                <Textarea
                  id="stage5-register-notes"
                  rows={2}
                  value={entryForm.notes}
                  onChange={(event) => updateForm({ notes: event.target.value })}
                />
              </FormField>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditing(null)
                setEntryForm(null)
              }}
            >
              Отмена
            </Button>
            <Button
              type="button"
              disabled={saveMutation.isPending || needsMeasure || !canEdit}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
