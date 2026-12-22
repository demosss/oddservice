import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type {
  Stage5Pair,
  Stage5Summary,
  Stage5TechnicalCriterionResult,
  Stage5TechnicalResult,
} from '@/types'

import { QUADRATIC_MODELS, formatNumber, parseOptionalNumber } from './stage5'

interface TechnicalTabProps {
  projectId: number
  canEdit: boolean
  initialPairId: number | null
}

interface SensorDraft {
  name: string
  target_class: string
  r0: string
  k_visibility: string
  k_illumination: string
  k_precipitation: string
  k_interference: string
  range_model: string
  range_condition: string
  approval_phi: string
}

const OPERATOR_OPTIONS = ['>=', '<=', '>', '<']

function emptySensor(): SensorDraft {
  return {
    name: '',
    target_class: '',
    r0: '',
    k_visibility: '1',
    k_illumination: '1',
    k_precipitation: '1',
    k_interference: '1',
    range_model: 'best',
    range_condition: '',
    approval_phi: '',
  }
}

function sensorFromSaved(raw: Record<string, unknown>): SensorDraft {
  const text = (key: string, fallback = ''): string => {
    const value = raw[key]
    return value === undefined || value === null ? fallback : String(value)
  }
  return {
    name: text('name'),
    target_class: text('target_class'),
    r0: text('r0'),
    k_visibility: text('k_visibility', '1'),
    k_illumination: text('k_illumination', '1'),
    k_precipitation: text('k_precipitation', '1'),
    k_interference: text('k_interference', '1'),
    range_model: text('range_model', 'best'),
    range_condition: text('range_condition'),
    approval_phi: text('approval_phi'),
  }
}

export function TechnicalResultPanel({ result }: { result: Stage5TechnicalResult }) {
  return (
    <div data-testid="technical-result" className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={result.ok ? 'default' : 'destructive'}>
          {result.ok ? 'Проверки выполнены' : 'Есть замечания'}
        </Badge>
        <span className="text-xs text-muted-foreground">Модель: {result.model_code}</span>
        <span className="text-xs text-muted-foreground">Режим: {result.mode}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Дальность R_det</p>
          <p className="text-lg font-semibold" data-testid="technical-r-det">
            {formatNumber(result.r_det)} м
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Порог θ_техн</p>
          <p className="text-lg font-semibold" data-testid="technical-theta">
            {formatNumber(result.theta_technical)} {result.unit}
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Порог ОА θ_ОА</p>
          <p className="text-lg font-semibold" data-testid="technical-theta-oa">
            {formatNumber(result.theta_oa)} {result.unit}
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Допустимая скорость v_max</p>
          <p className="text-lg font-semibold" data-testid="technical-v-max">
            {formatNumber(result.v_max)} м/с
          </p>
        </div>
      </div>
      <div className="space-y-1">
        {result.checks.map((check) => (
          <div key={check.code} className="flex items-start gap-2 text-sm">
            <Badge
              variant={check.passed === false ? 'destructive' : check.passed === true ? 'default' : 'outline'}
            >
              {check.passed === false ? 'нет' : check.passed === true ? 'да' : 'н/д'}
            </Badge>
            <span className="font-medium">{check.label}:</span>
            <span className="text-muted-foreground">{check.message}</span>
          </div>
        ))}
      </div>
      {result.sensors.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-2">Датчик</th>
                <th className="py-2 pr-2">Класс целей</th>
                <th className="py-2 pr-2">R_det, м</th>
                <th className="py-2 pr-2">Диапазон условия</th>
                <th className="py-2 pr-2">Скорость для КУ, м/с</th>
                <th className="py-2 pr-2">Скорость для ОА, м/с</th>
                <th className="py-2 pr-2">Утверждение φ</th>
                <th className="py-2 pr-2">Рабочий порог ОА θ′</th>
              </tr>
            </thead>
            <tbody>
              {result.sensors.map((sensor, index) => (
                <tr key={`${sensor.name}-${index}`} className="border-b">
                  <td className="py-2 pr-2">{sensor.name || '–'}</td>
                  <td className="py-2 pr-2">{sensor.target_class || '–'}</td>
                  <td className="py-2 pr-2">{formatNumber(sensor.r_det)}</td>
                  <td className="py-2 pr-2">{sensor.range_condition || '–'}</td>
                  <td className="py-2 pr-2">{formatNumber(sensor.v_ku)}</td>
                  <td className="py-2 pr-2">{formatNumber(sensor.v_oa)}</td>
                  <td className="py-2 pr-2">{sensor.approval_phi || '–'}</td>
                  <td className="py-2 pr-2">{formatNumber(sensor.theta_oa_working)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}

export function TechnicalTab({ projectId, canEdit, initialPairId }: TechnicalTabProps) {
  const queryClient = useQueryClient()
  const [pairId, setPairId] = useState<number | null>(initialPairId)
  const [form, setForm] = useState<Record<string, string>>({})
  const [sensors, setSensors] = useState<SensorDraft[]>([emptySensor()])
  const [notes, setNotes] = useState('')
  const [result, setResult] = useState<Stage5TechnicalResult | null>(null)

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })
  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'summary'],
    queryFn: () => api.get<Stage5Summary>(`/projects/${projectId}/stage5/summary`),
  })

  useEffect(() => {
    if (initialPairId !== null) setPairId(initialPairId)
  }, [initialPairId])

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const pair = useMemo(() => pairs.find((item) => item.id === pairId) ?? null, [pairs, pairId])
  const summary = summaryQuery.data
  const savedAssessment = pair?.criteria.technical ?? null

  useEffect(() => {
    if (!pair) {
      setResult(null)
      return
    }
    const savedInputs = (savedAssessment?.inputs ?? {}) as Record<string, unknown>
    const defaults = summary?.dynamic_defaults ?? {}
    const dynamicOutputs = (pair.criteria.dynamic?.outputs ?? {}) as Record<string, unknown>
    const str = (key: string, fallback = ''): string => {
      const value = savedInputs[key]
      if (value === undefined || value === null || value === '') return fallback
      return String(value)
    }
    setForm({
      model_code: str('model_code', summary?.dynamic_model ?? 'quadratic_water'),
      d_required: str(
        'd_required',
        dynamicOutputs.d_required !== undefined && dynamicOutputs.d_required !== null
          ? String(dynamicOutputs.d_required)
          : '',
      ),
      epsilon_r: str('epsilon_r', String(defaults.epsilon_r ?? 0.1)),
      z: str('z', String(defaults.z ?? 2)),
      sigma_a: str('sigma_a', '0'),
      theta: str('theta'),
      operator: str('operator', '>='),
      combine: str('combine', 'best'),
      t_r: str('t_r', String(defaults.t_r ?? 10)),
      delta_s: str('delta_s', String(defaults.delta_s ?? 100)),
      k_speed: str('k_speed', '0.02'),
      deceleration: str('deceleration', '1'),
      sigma: str('sigma'),
      sigma_req: str('sigma_req'),
      l95: str('l95'),
      l_max: str('l_max'),
      bandwidth: str('bandwidth'),
      b_min: str('b_min'),
      eta: str('eta'),
      eta_min: str('eta_min'),
    })
    const savedSensors = Array.isArray(savedInputs.sensors)
      ? (savedInputs.sensors as Record<string, unknown>[])
      : []
    setSensors(savedSensors.length ? savedSensors.map(sensorFromSaved) : [emptySensor()])
    setNotes(savedAssessment?.notes ?? '')
    const outputs = savedAssessment?.outputs as Stage5TechnicalResult | undefined
    setResult(
      outputs && typeof outputs === 'object' && 'theta_technical' in outputs ? outputs : null,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairId, savedAssessment?.updated_at, summary?.dynamic_model])

  const modelCode = form.model_code || summary?.dynamic_model || 'quadratic_water'
  const isQuadratic = QUADRATIC_MODELS.includes(modelCode)

  const updateField = (key: string, value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const updateSensor = (index: number, key: keyof SensorDraft, value: string) => {
    setSensors((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)),
    )
  }

  const buildInputs = (): Record<string, unknown> => {
    const thetaValue = parseOptionalNumber(form.theta ?? '')
    const inputs: Record<string, unknown> = {
      sensors: sensors.map((sensor) => ({
        name: sensor.name,
        target_class: sensor.target_class,
        r0: parseOptionalNumber(sensor.r0),
        k_visibility: parseOptionalNumber(sensor.k_visibility),
        k_illumination: parseOptionalNumber(sensor.k_illumination),
        k_precipitation: parseOptionalNumber(sensor.k_precipitation),
        k_interference: parseOptionalNumber(sensor.k_interference),
        range_model: sensor.range_model,
        range_condition: sensor.range_condition,
        approval_phi: sensor.approval_phi,
      })),
      combine: form.combine || 'best',
      model_code: modelCode,
      d_required: parseOptionalNumber(form.d_required ?? ''),
      epsilon_r: parseOptionalNumber(form.epsilon_r ?? ''),
      z: parseOptionalNumber(form.z ?? ''),
      sigma_a: parseOptionalNumber(form.sigma_a ?? ''),
      theta: thetaValue,
      operator: thetaValue !== null ? form.operator || '>=' : null,
      t_r: parseOptionalNumber(form.t_r ?? ''),
      delta_s: parseOptionalNumber(form.delta_s ?? ''),
      sigma: parseOptionalNumber(form.sigma ?? ''),
      sigma_req: parseOptionalNumber(form.sigma_req ?? ''),
      l95: parseOptionalNumber(form.l95 ?? ''),
      l_max: parseOptionalNumber(form.l_max ?? ''),
      bandwidth: parseOptionalNumber(form.bandwidth ?? ''),
      b_min: parseOptionalNumber(form.b_min ?? ''),
      eta: parseOptionalNumber(form.eta ?? ''),
      eta_min: parseOptionalNumber(form.eta_min ?? ''),
    }
    if (isQuadratic) {
      inputs.k_speed = parseOptionalNumber(form.k_speed ?? '')
    } else {
      inputs.deceleration = parseOptionalNumber(form.deceleration ?? '')
    }
    return inputs
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!pair) throw new Error('Пара не выбрана')
      return api.put<Stage5TechnicalCriterionResult>(
        `/projects/${projectId}/stage5/pairs/${pair.id}/criteria/technical`,
        { inputs: buildInputs(), notes: notes || null },
      )
    },
    onSuccess: (data) => {
      setResult(data.result)
      toast.success('Технический критерий рассчитан и сохранён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить критерий')
    },
  })

  if (pairsQuery.isLoading || summaryQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Технический критерий (форма 5.4)</CardTitle>
          <CardDescription>
            Дальность обнаружения с учётом поправок на условия, проверки точности и каналов,
            допустимая скорость по модели движения и рабочий порог ОА θ′ со сдвигом на z·σ_A.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-3">
            <FormField label="Пара «функция × фаза»" htmlFor="stage5-tech-pair">
              <Select
                id="stage5-tech-pair"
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
            <FormField label="Модель дальности" htmlFor="stage5-tech-model">
              <Select
                id="stage5-tech-model"
                value={modelCode}
                disabled={!canEdit}
                onChange={(event) => updateField('model_code', event.target.value)}
              >
                {(summary?.dynamic_models ?? []).map((model) => (
                  <option key={model.code} value={model.code}>
                    {model.label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Объединение датчиков" htmlFor="stage5-tech-combine">
              <Select
                id="stage5-tech-combine"
                value={form.combine ?? 'best'}
                disabled={!canEdit}
                onChange={(event) => updateField('combine', event.target.value)}
              >
                <option value="best">Лучший результат из исправных наборов</option>
                <option value="sum">Суммарная дальность объединения</option>
              </Select>
            </FormField>
          </div>

          {pair === null ? (
            <p className="text-sm text-muted-foreground">
              Пары не сформированы или не выбраны. Выполните шаг 5.1 на вкладке «Пары».
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="secondary">{pair.fo_mode}</Badge>
                <Badge variant="outline">
                  {pair.priority}. {pair.priority_label}
                </Badge>
                {pair.is_critical ? <Badge variant="default">Критичная</Badge> : null}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Датчики</h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canEdit}
                    onClick={() => setSensors((current) => [...current, emptySensor()])}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    Добавить датчик
                  </Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1100px] text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th className="py-2 pr-2">Датчик</th>
                        <th className="py-2 pr-2">Класс целей</th>
                        <th className="py-2 pr-2">R⁰, м</th>
                        <th className="py-2 pr-2">k_вид</th>
                        <th className="py-2 pr-2">k_осв</th>
                        <th className="py-2 pr-2">k_оса</th>
                        <th className="py-2 pr-2">k_пом</th>
                        <th className="py-2 pr-2">Модель дальности</th>
                        <th className="py-2 pr-2">Диапазон условия</th>
                        <th className="py-2 pr-2">Утверждение φ</th>
                        <th className="py-2 pr-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {sensors.map((sensor, index) => (
                        <tr key={index} className="border-b align-top">
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Датчик ${index + 1}`}
                              value={sensor.name}
                              disabled={!canEdit}
                              onChange={(event) => updateSensor(index, 'name', event.target.value)}
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Класс целей ${index + 1}`}
                              value={sensor.target_class}
                              disabled={!canEdit}
                              onChange={(event) => updateSensor(index, 'target_class', event.target.value)}
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Паспортная дальность ${index + 1}`}
                              value={sensor.r0}
                              disabled={!canEdit}
                              onChange={(event) => updateSensor(index, 'r0', event.target.value)}
                            />
                          </td>
                          {(
                            [
                              ['k_visibility', 'Поправка на видимость'],
                              ['k_illumination', 'Поправка на освещённость'],
                              ['k_precipitation', 'Поправка на осадки'],
                              ['k_interference', 'Поправка на помехи'],
                            ] as const
                          ).map(([key, label]) => (
                            <td key={key} className="py-2 pr-2">
                              <Input
                                aria-label={`${label} ${index + 1}`}
                                value={sensor[key]}
                                disabled={!canEdit}
                                onChange={(event) => updateSensor(index, key, event.target.value)}
                              />
                            </td>
                          ))}
                          <td className="py-2 pr-2">
                            <Select
                              aria-label={`Модель дальности ${index + 1}`}
                              value={sensor.range_model}
                              disabled={!canEdit}
                              onChange={(event) => updateSensor(index, 'range_model', event.target.value)}
                            >
                              <option value="best">Лучший результат</option>
                              <option value="sum">Суммарная</option>
                            </Select>
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Диапазон условия ${index + 1}`}
                              value={sensor.range_condition}
                              disabled={!canEdit}
                              onChange={(event) =>
                                updateSensor(index, 'range_condition', event.target.value)
                              }
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Утверждение φ ${index + 1}`}
                              value={sensor.approval_phi}
                              disabled={!canEdit}
                              onChange={(event) => updateSensor(index, 'approval_phi', event.target.value)}
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Удалить датчик ${index + 1}`}
                              disabled={!canEdit || sensors.length <= 1}
                              onClick={() =>
                                setSensors((current) => current.filter((_, rowIndex) => rowIndex !== index))
                              }
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-4">
                <FormField label="Требуемая дальность D_треб, м" htmlFor="stage5-tech-dreq" required>
                  <Input
                    id="stage5-tech-dreq"
                    value={form.d_required ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('d_required', event.target.value)}
                  />
                </FormField>
                <FormField label="Запас εR" htmlFor="stage5-tech-eps">
                  <Input
                    id="stage5-tech-eps"
                    value={form.epsilon_r ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('epsilon_r', event.target.value)}
                  />
                </FormField>
                <FormField label="Коэффициент z" htmlFor="stage5-tech-z">
                  <Input
                    id="stage5-tech-z"
                    value={form.z ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('z', event.target.value)}
                  />
                </FormField>
                <FormField label="СКО σ_A" htmlFor="stage5-tech-sigmaa">
                  <Input
                    id="stage5-tech-sigmaa"
                    value={form.sigma_a ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('sigma_a', event.target.value)}
                  />
                </FormField>
                <FormField
                  label="Порог θ (в единицах параметра)"
                  htmlFor="stage5-tech-theta"
                  hint="Если не задан, порог считается по скорости v_max(R_det)"
                >
                  <Input
                    id="stage5-tech-theta"
                    value={form.theta ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('theta', event.target.value)}
                  />
                </FormField>
                <FormField label="Оператор условия" htmlFor="stage5-tech-operator">
                  <Select
                    id="stage5-tech-operator"
                    value={form.operator ?? '>='}
                    disabled={!canEdit}
                    onChange={(event) => updateField('operator', event.target.value)}
                  >
                    {OPERATOR_OPTIONS.map((operator) => (
                      <option key={operator} value={operator}>
                        {operator}
                      </option>
                    ))}
                  </Select>
                </FormField>
                {isQuadratic ? (
                  <FormField label="Коэффициент k_sψ, с²/м" htmlFor="stage5-tech-k">
                    <Input
                      id="stage5-tech-k"
                      value={form.k_speed ?? ''}
                      disabled={!canEdit}
                      onChange={(event) => updateField('k_speed', event.target.value)}
                    />
                  </FormField>
                ) : (
                  <FormField label="Замедление a, м/с²" htmlFor="stage5-tech-a">
                    <Input
                      id="stage5-tech-a"
                      value={form.deceleration ?? ''}
                      disabled={!canEdit}
                      onChange={(event) => updateField('deceleration', event.target.value)}
                    />
                  </FormField>
                )}
                <FormField label="Время реакции t_r, с" htmlFor="stage5-tech-tr">
                  <Input
                    id="stage5-tech-tr"
                    value={form.t_r ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('t_r', event.target.value)}
                  />
                </FormField>
                <FormField label="Запас Δs, м" htmlFor="stage5-tech-ds">
                  <Input
                    id="stage5-tech-ds"
                    value={form.delta_s ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('delta_s', event.target.value)}
                  />
                </FormField>
                <FormField label="СКО датчика σ" htmlFor="stage5-tech-sigma">
                  <Input
                    id="stage5-tech-sigma"
                    value={form.sigma ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('sigma', event.target.value)}
                  />
                </FormField>
                <FormField label="Требование σ_треб" htmlFor="stage5-tech-sigmareq">
                  <Input
                    id="stage5-tech-sigmareq"
                    value={form.sigma_req ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('sigma_req', event.target.value)}
                  />
                </FormField>
                <FormField label="Задержка l₉₅, с" htmlFor="stage5-tech-l95">
                  <Input
                    id="stage5-tech-l95"
                    value={form.l95 ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('l95', event.target.value)}
                  />
                </FormField>
                <FormField label="Порог l_max, с" htmlFor="stage5-tech-lmax">
                  <Input
                    id="stage5-tech-lmax"
                    value={form.l_max ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('l_max', event.target.value)}
                  />
                </FormField>
                <FormField label="Полоса пропускания b, Мбит/с" htmlFor="stage5-tech-b">
                  <Input
                    id="stage5-tech-b"
                    value={form.bandwidth ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('bandwidth', event.target.value)}
                  />
                </FormField>
                <FormField label="Порог b_min, Мбит/с" htmlFor="stage5-tech-bmin">
                  <Input
                    id="stage5-tech-bmin"
                    value={form.b_min ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('b_min', event.target.value)}
                  />
                </FormField>
                <FormField label="Доступность η" htmlFor="stage5-tech-eta">
                  <Input
                    id="stage5-tech-eta"
                    value={form.eta ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('eta', event.target.value)}
                  />
                </FormField>
                <FormField label="Порог η_min" htmlFor="stage5-tech-etamin">
                  <Input
                    id="stage5-tech-etamin"
                    value={form.eta_min ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('eta_min', event.target.value)}
                  />
                </FormField>
                <FormField label="Примечание" htmlFor="stage5-tech-notes" className="md:col-span-4">
                  <Textarea
                    id="stage5-tech-notes"
                    value={notes}
                    disabled={!canEdit}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </FormField>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={() => saveMutation.mutate()}
                  disabled={!canEdit || saveMutation.isPending}
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  Рассчитать и сохранить
                </Button>
              </div>

              {result ? <TechnicalResultPanel result={result} /> : null}
            </>
          )}
        </CardContent>
      </Card>
      {summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить параметры этапа 5</AlertTitle>
          <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
