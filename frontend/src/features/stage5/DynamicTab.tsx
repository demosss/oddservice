import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calculator, Loader2, Plus, Save } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { AddParameterDialog } from '@/features/classification'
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
  Classification,
  Stage5DynamicComputeResult,
  Stage5DynamicCriterionResult,
  Stage5DynamicResult,
  Stage5Pair,
  Stage5Summary,
} from '@/types'

import {
  FORMULA_HINTS,
  QUADRATIC_MODELS,
  buildDynamicInputs,
  defaultDynamicForm,
  formatNumber,
  summarizeDynamicResult,
} from './stage5'

interface DynamicTabProps {
  projectId: number
  canEdit: boolean
  initialPairId: number | null
}

export function DynamicResultPanel({ result }: { result: Stage5DynamicResult }) {
  return (
    <div data-testid="dynamic-result" className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={result.ok ? 'default' : 'destructive'}>
          {summarizeDynamicResult(result)}
        </Badge>
        <span className="text-xs text-muted-foreground">Модель: {result.model_code}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Путь остановки S</p>
          <p className="text-lg font-semibold" data-testid="dynamic-stopping-distance">
            {formatNumber(result.stopping_distance)} м
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Требуемая дальность D_треб</p>
          <p className="text-lg font-semibold" data-testid="dynamic-d-required">
            {formatNumber(result.d_required)} м
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Допустимая скорость v_max</p>
          <p className="text-lg font-semibold" data-testid="dynamic-v-max">
            {formatNumber(result.v_max)} м/с
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Скорость относительно потока v_w</p>
          <p className="font-medium" data-testid="dynamic-v-w">
            {formatNumber(result.v_w)} м/с
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Требуемая ширина полосы w</p>
          <p className="font-medium" data-testid="dynamic-lane-width">
            {formatNumber(result.lane_width)} м
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Угол сноса βд</p>
          <p className="font-medium">{formatNumber(result.beta_drift_deg, 2)}°</p>
        </div>
        <div className="sm:col-span-3">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Итоговый порог θ_дин</p>
          <p className="text-xl font-semibold" data-testid="dynamic-theta">
            {formatNumber(result.theta_dyn)} м/с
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
    </div>
  )
}

export function DynamicTab({ projectId, canEdit, initialPairId }: DynamicTabProps) {
  const queryClient = useQueryClient()
  const [pairId, setPairId] = useState<number | null>(initialPairId)
  const [form, setForm] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [result, setResult] = useState<Stage5DynamicResult | null>(null)
  const [addParameterOpen, setAddParameterOpen] = useState(false)
  const [formReady, setFormReady] = useState(false)

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })
  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'summary'],
    queryFn: () => api.get<Stage5Summary>(`/projects/${projectId}/stage5/summary`),
  })
  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })

  useEffect(() => {
    if (initialPairId !== null) setPairId(initialPairId)
  }, [initialPairId])

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const pair = useMemo(() => pairs.find((item) => item.id === pairId) ?? null, [pairs, pairId])
  const summary = summaryQuery.data
  const classificationId = classificationsQuery.data?.[0]?.id ?? null

  useEffect(() => {
    if (!summary || formReady) return
    const next = defaultDynamicForm(pair, summary)
    if (!next.model_code) next.model_code = summary.dynamic_model
    setForm(next)
    setFormReady(true)
  }, [summary, pair, formReady])

  useEffect(() => {
    const saved = pair?.criteria.dynamic
    if (saved && saved.outputs && 'theta_dyn' in saved.outputs) {
      setResult(saved.outputs as Stage5DynamicResult)
    } else {
      setResult(null)
    }
    setNotes(saved?.notes ?? '')
    setFormReady(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairId])

  const modelCode = form.model_code || summary?.dynamic_model || 'quadratic_generic'
  const isQuadratic = QUADRATIC_MODELS.includes(modelCode)

  const computeMutation = useMutation({
    mutationFn: () => {
      if (!pair) throw new Error('Пара не выбрана')
      return api.post<Stage5DynamicComputeResult>(
        `/projects/${projectId}/stage5/pairs/${pair.id}/criteria/dynamic/compute`,
        { model_code: modelCode, inputs: buildDynamicInputs(form, modelCode) },
      )
    },
    onSuccess: (data) => {
      setResult(data.result)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось рассчитать критерий')
    },
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!pair) throw new Error('Пара не выбрана')
      return api.put<Stage5DynamicCriterionResult>(
        `/projects/${projectId}/stage5/pairs/${pair.id}/criteria/dynamic`,
        {
          model_code: modelCode,
          inputs: buildDynamicInputs(form, modelCode),
          notes: notes || null,
        },
      )
    },
    onSuccess: (data) => {
      setResult(data.result)
      toast.success('Динамический критерий рассчитан и сохранён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить критерий')
    },
  })

  const updateField = (key: string, value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  if (pairsQuery.isLoading || summaryQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Динамический критерий (форма 5.3)</CardTitle>
          <CardDescription>
            Различайте скорость относительно среды v_g и относительно потока v_w = v_g ± u.
            Проверки полосы движения выполняются при наименьшей v_w и требуют v_w ≥ v_упр.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Пара «функция × фаза»" htmlFor="stage5-dynamic-pair">
              <Select
                id="stage5-dynamic-pair"
                value={pairId === null ? '' : String(pairId)}
                onChange={(event) =>
                  setPairId(event.target.value ? Number(event.target.value) : null)
                }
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
            <FormField label="Модель движения" htmlFor="stage5-dynamic-model">
              <Select
                id="stage5-dynamic-model"
                value={modelCode}
                onChange={(event) => {
                  updateField('model_code', event.target.value)
                }}
              >
                {(summary?.dynamic_models ?? []).map((model) => (
                  <option key={model.code} value={model.code}>
                    {model.label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          {pair === null ? (
            <p className="text-sm text-muted-foreground">
              Пары не сформированы или не выбраны. Выполните шаг 5.1 на вкладке «Пары».
            </p>
          ) : (
            <>
              <Alert>
                <AlertTitle>Подсказка по формулам</AlertTitle>
                <AlertDescription>
                  <ul className="list-inside list-disc space-y-1 font-mono text-xs">
                    {(FORMULA_HINTS[modelCode] ?? []).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>

              <div className="grid gap-4 md:grid-cols-4">
                <FormField label="Скорость относительно среды v_g, м/с" htmlFor="stage5-dyn-v" required>
                  <Input
                    id="stage5-dyn-v"
                    value={form.v ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('v', event.target.value)}
                  />
                </FormField>
                <FormField label="Время реакции t_r, с" htmlFor="stage5-dyn-tr">
                  <Input
                    id="stage5-dyn-tr"
                    value={form.t_r ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('t_r', event.target.value)}
                  />
                </FormField>
                <FormField label="Запас Δs, м" htmlFor="stage5-dyn-ds">
                  <Input
                    id="stage5-dyn-ds"
                    value={form.delta_s ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('delta_s', event.target.value)}
                  />
                </FormField>
                <FormField label="Дальность R, м" htmlFor="stage5-dyn-R" required>
                  <Input
                    id="stage5-dyn-R"
                    value={form.R ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('R', event.target.value)}
                  />
                </FormField>
                {isQuadratic ? (
                  <FormField label="Коэффициент k_sψ, с²/м" htmlFor="stage5-dyn-k">
                    <Input
                      id="stage5-dyn-k"
                      value={form.k_speed ?? ''}
                      disabled={!canEdit}
                      onChange={(event) => updateField('k_speed', event.target.value)}
                    />
                  </FormField>
                ) : (
                  <FormField label="Замедление a, м/с²" htmlFor="stage5-dyn-a">
                    <Input
                      id="stage5-dyn-a"
                      value={form.deceleration ?? ''}
                      disabled={!canEdit}
                      onChange={(event) => updateField('deceleration', event.target.value)}
                    />
                  </FormField>
                )}
                <FormField
                  label="Скорость течения u, м/с"
                  htmlFor="stage5-dyn-u"
                  hint="Положительная – попутное, отрицательная – встречное течение"
                >
                  <Input
                    id="stage5-dyn-u"
                    value={form.u ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('u', event.target.value)}
                  />
                </FormField>
                <FormField label="Поперечная скорость u⊥, м/с" htmlFor="stage5-dyn-uperp">
                  <Input
                    id="stage5-dyn-uperp"
                    value={form.u_perp ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('u_perp', event.target.value)}
                  />
                </FormField>
                <FormField label="Минимальная скорость управляемости v_упр, м/с" htmlFor="stage5-dyn-vmin">
                  <Input
                    id="stage5-dyn-vmin"
                    value={form.v_control_min ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('v_control_min', event.target.value)}
                  />
                </FormField>
                <FormField label="Ширина полосы B, м" htmlFor="stage5-dyn-B">
                  <Input
                    id="stage5-dyn-B"
                    value={form.width_limit ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('width_limit', event.target.value)}
                  />
                </FormField>
                <FormField label="Ширина ТС B_s, м" htmlFor="stage5-dyn-Bs">
                  <Input
                    id="stage5-dyn-Bs"
                    value={form.width_vehicle ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('width_vehicle', event.target.value)}
                  />
                </FormField>
                <FormField label="Длина ТС L, м" htmlFor="stage5-dyn-L">
                  <Input
                    id="stage5-dyn-L"
                    value={form.length_vehicle ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('length_vehicle', event.target.value)}
                  />
                </FormField>
                <FormField label="Коэффициент z" htmlFor="stage5-dyn-z">
                  <Input
                    id="stage5-dyn-z"
                    value={form.z ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('z', event.target.value)}
                  />
                </FormField>
                <FormField label="СКО σ, м" htmlFor="stage5-dyn-sigma">
                  <Input
                    id="stage5-dyn-sigma"
                    value={form.sigma ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('sigma', event.target.value)}
                  />
                </FormField>
                <FormField label="Краевой запас δ_кр, м" htmlFor="stage5-dyn-dkr">
                  <Input
                    id="stage5-dyn-dkr"
                    value={form.delta_kr ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('delta_kr', event.target.value)}
                  />
                </FormField>
                <FormField label="Зазор d_расх, м" htmlFor="stage5-dyn-ddisp">
                  <Input
                    id="stage5-dyn-ddisp"
                    value={form.d_dispersal ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('d_dispersal', event.target.value)}
                  />
                </FormField>
                <FormField label="Режим движения" htmlFor="stage5-dyn-mode">
                  <Select
                    id="stage5-dyn-mode"
                    value={form.mode ?? 'single'}
                    disabled={!canEdit}
                    onChange={(event) => updateField('mode', event.target.value)}
                  >
                    <option value="single">Одно ТС</option>
                    <option value="crossing">Расхождение</option>
                  </Select>
                </FormField>
                <FormField label="Примечание" htmlFor="stage5-dyn-notes" className="md:col-span-4">
                  <Textarea
                    id="stage5-dyn-notes"
                    value={notes}
                    disabled={!canEdit}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </FormField>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => computeMutation.mutate()}
                  disabled={computeMutation.isPending}
                >
                  {computeMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Calculator className="mr-2 h-4 w-4" />
                  )}
                  Рассчитать
                </Button>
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
                  Сохранить критерий
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAddParameterOpen(true)}
                  disabled={classificationId === null}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Добавить недостающий параметр
                </Button>
              </div>

              {result ? <DynamicResultPanel result={result} /> : null}
            </>
          )}
        </CardContent>
      </Card>

      {classificationId !== null ? (
        <AddParameterDialog
          open={addParameterOpen}
          onOpenChange={setAddParameterOpen}
          projectId={projectId}
          classificationId={classificationId}
          feedbackToStage="1"
          defaults={{
            origin_stage: '5.dynamic',
            origin_ref: pair ? `${pair.code}: Шаг 5.3` : 'Шаг 5.3',
          }}
          onCreated={() => {
            queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
            queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
          }}
        />
      ) : null}
    </div>
  )
}
