import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Save } from 'lucide-react'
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
import type { Stage5Ooa, Stage5Pair } from '@/types'

import { formatNumber, MODE_OPTIONS, parseOptionalNumber } from './stage5'

interface OoaTabProps {
  projectId: number
  canEdit: boolean
  initialPairId: number | null
}

const NUMERIC_FIELDS = [
  'v',
  'd_zone',
  't_per',
  'd_rs',
  'r_o',
  'd_action',
  'v_close',
  'f',
  'f_pr',
] as const

function emptyForm(): Record<string, string> {
  return {
    event_text: '',
    control_config: '',
    v: '',
    d_zone: '',
    t_per: '60',
    d_rs: '0',
    r_o: '',
    d_action: '',
    v_close: '',
    f: '',
    f_pr: '',
    mvr_basis: 'remote',
    mvr_sec: '90',
    delta_sec: '90',
    transfer_time_sec: '60',
    mode: 'КУ',
    v_lim: '',
    notes: '',
  }
}

function formFromOoa(record: Stage5Ooa): Record<string, string> {
  const defaults = record.defaults ?? {}
  const inputs = record.inputs ?? {}
  const pick = (key: string, fallback: string): string => {
    const value = inputs[key]
    if (value === undefined || value === null || value === '') return fallback
    return String(value)
  }
  const num = (value: number | null | undefined, fallback: number | undefined): string =>
    value !== null && value !== undefined
      ? String(value)
      : fallback !== undefined
        ? String(fallback)
        : ''
  return {
    event_text: record.event_text,
    control_config: record.control_config,
    v: pick('v', ''),
    d_zone: pick('d_zone', ''),
    t_per: pick('t_per', String(defaults.t_per_seconds ?? 60)),
    d_rs: pick('d_rs', '0'),
    r_o: pick('r_o', ''),
    d_action: pick('d_action', ''),
    v_close: pick('v_close', ''),
    f: pick('f', ''),
    f_pr: pick('f_pr', ''),
    mvr_basis:
      typeof inputs.mvr_basis === 'string' && inputs.mvr_basis ? inputs.mvr_basis : 'remote',
    mvr_sec: num(record.mvr_sec, defaults.preliminary_tmr_remote_seconds ?? 90),
    delta_sec: num(record.delta_sec, defaults.time_margin_delta_seconds ?? 90),
    transfer_time_sec: num(record.transfer_time_sec, defaults.transfer_time_seconds ?? 60),
    mode: record.mode || (record.ooa ? 'ОА' : 'КУ'),
    v_lim: num(record.v_lim, undefined),
    notes: record.notes,
  }
}

function buildInputs(form: Record<string, string>): Record<string, unknown> {
  const inputs: Record<string, unknown> = { mvr_basis: form.mvr_basis || 'remote' }
  for (const key of NUMERIC_FIELDS) {
    const value = parseOptionalNumber(form[key] ?? '')
    if (value !== null) inputs[key] = value
  }
  const mvr = parseOptionalNumber(form.mvr_sec ?? '')
  if (mvr !== null) inputs.mvr_sec = mvr
  const delta = parseOptionalNumber(form.delta_sec ?? '')
  if (delta !== null) inputs.delta_sec = delta
  return inputs
}

export function OoaTab({ projectId, canEdit, initialPairId }: OoaTabProps) {
  const queryClient = useQueryClient()
  const [pairId, setPairId] = useState<number | null>(initialPairId)
  const [form, setForm] = useState<Record<string, string>>(emptyForm)

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })
  const ooaQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pair', pairId, 'ooa'],
    queryFn: () => api.get<Stage5Ooa>(`/projects/${projectId}/stage5/pairs/${pairId}/ooa`),
    enabled: pairId !== null,
  })

  useEffect(() => {
    if (initialPairId !== null) setPairId(initialPairId)
  }, [initialPairId])

  useEffect(() => {
    if (ooaQuery.data) setForm(formFromOoa(ooaQuery.data))
  }, [ooaQuery.data])

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const pair = useMemo(() => pairs.find((item) => item.id === pairId) ?? null, [pairs, pairId])
  const ooa = ooaQuery.data

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!pair) throw new Error('Пара не выбрана')
      return api.put<Stage5Ooa>(`/projects/${projectId}/stage5/pairs/${pair.id}/ooa`, {
        event_text: form.event_text,
        control_config: form.control_config,
        mvr_sec: parseOptionalNumber(form.mvr_sec ?? ''),
        delta_sec: parseOptionalNumber(form.delta_sec ?? ''),
        transfer_time_sec: parseOptionalNumber(form.transfer_time_sec ?? ''),
        mode: form.mode,
        v_lim: parseOptionalNumber(form.v_lim ?? ''),
        inputs: buildInputs(form),
        notes: form.notes,
      })
    },
    onSuccess: (data) => {
      setForm(formFromOoa(data))
      toast.success(data.ooa ? 'Расчёт выполнен: условие ОА выполнено' : 'Расчёт выполнен: условие ОА не выполнено')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить форму 5.7')
    },
  })

  const update = (key: string, value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const changeBasis = (basis: string) => {
    const defaults = ooa?.defaults ?? {}
    setForm((current) => ({
      ...current,
      mvr_basis: basis,
      mvr_sec: String(
        basis === 'onboard'
          ? defaults.preliminary_tmr_onboard_seconds ?? 1200
          : defaults.preliminary_tmr_remote_seconds ?? 90,
      ),
    }))
  }

  if (pairsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  const mvrPlusDelta = ooa?.mvr_plus_delta_sec ?? null

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">События, КСР и ООА (форма 5.7)</CardTitle>
          <CardDescription>
            События, требующие участия человека, крайний срок реакции (КСР) и область
            ограниченной автономности (ООА). T_зона = min(d_зона / vg − t_пер; (d_зона − d_рс) / vg).
            T_обн = (R_o − D_дейст) / v_сбл. КСР = минимум по событиям. Условие ОА: КСР &gt; МВР + Δ и F ≤ F_пр.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormField label="Пара «функция × фаза»" htmlFor="stage5-ooa-pair">
            <Select
              id="stage5-ooa-pair"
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

          {pair === null ? (
            <p className="text-sm text-muted-foreground">
              Пары не сформированы или не выбраны. Выполните шаг 5.1 на вкладке «Пары».
            </p>
          ) : ooaQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <FormField
                  label="Событие, требующее участия человека"
                  htmlFor="stage5-ooa-event"
                >
                  <Textarea
                    id="stage5-ooa-event"
                    rows={2}
                    value={form.event_text}
                    disabled={!canEdit}
                    onChange={(event) => update('event_text', event.target.value)}
                  />
                </FormField>
                <FormField label="Конфигурация контроля (LnRn)" htmlFor="stage5-ooa-config">
                  <Input
                    id="stage5-ooa-config"
                    value={form.control_config}
                    disabled={!canEdit}
                    onChange={(event) => update('control_config', event.target.value)}
                    placeholder="Например, L2R1"
                  />
                </FormField>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Исходные данные расчёта</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <FormField label="Скорость vg, м/с" htmlFor="stage5-ooa-v">
                    <Input
                      id="stage5-ooa-v"
                      value={form.v}
                      disabled={!canEdit}
                      onChange={(event) => update('v', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Расстояние до зоны d_зона, м" htmlFor="stage5-ooa-dzone">
                    <Input
                      id="stage5-ooa-dzone"
                      value={form.d_zone}
                      disabled={!canEdit}
                      onChange={(event) => update('d_zone', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Время перехода t_пер, с" htmlFor="stage5-ooa-tper">
                    <Input
                      id="stage5-ooa-tper"
                      value={form.t_per}
                      disabled={!canEdit}
                      onChange={(event) => update('t_per', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Расстояние d_рс, м" htmlFor="stage5-ooa-drs">
                    <Input
                      id="stage5-ooa-drs"
                      value={form.d_rs}
                      disabled={!canEdit}
                      onChange={(event) => update('d_rs', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Дальность обнаружения R_o, м" htmlFor="stage5-ooa-ro">
                    <Input
                      id="stage5-ooa-ro"
                      value={form.r_o}
                      disabled={!canEdit}
                      onChange={(event) => update('r_o', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Требуемая дальность действия D_дейст, м" htmlFor="stage5-ooa-daction">
                    <Input
                      id="stage5-ooa-daction"
                      value={form.d_action}
                      disabled={!canEdit}
                      onChange={(event) => update('d_action', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Скорость сближения v_сбл, м/с" htmlFor="stage5-ooa-vclose">
                    <Input
                      id="stage5-ooa-vclose"
                      value={form.v_close}
                      disabled={!canEdit}
                      onChange={(event) => update('v_close', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Основа МВР" htmlFor="stage5-ooa-mvr-basis">
                    <Select
                      id="stage5-ooa-mvr-basis"
                      value={form.mvr_basis}
                      disabled={!canEdit}
                      onChange={(event) => changeBasis(event.target.value)}
                    >
                      <option value="remote">Надзор удалённого центра</option>
                      <option value="onboard">Персонал на борту на отдыхе</option>
                    </Select>
                  </FormField>
                  <FormField label="МВР, с" htmlFor="stage5-ooa-mvr">
                    <Input
                      id="stage5-ooa-mvr"
                      value={form.mvr_sec}
                      disabled={!canEdit}
                      onChange={(event) => update('mvr_sec', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Запас Δ, с" htmlFor="stage5-ooa-delta">
                    <Input
                      id="stage5-ooa-delta"
                      value={form.delta_sec}
                      disabled={!canEdit}
                      onChange={(event) => update('delta_sec', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Время передачи управления, с" htmlFor="stage5-ooa-transfer">
                    <Input
                      id="stage5-ooa-transfer"
                      value={form.transfer_time_sec}
                      disabled={!canEdit}
                      onChange={(event) => update('transfer_time_sec', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Частота F (необязательно)" htmlFor="stage5-ooa-f">
                    <Input
                      id="stage5-ooa-f"
                      value={form.f}
                      disabled={!canEdit}
                      onChange={(event) => update('f', event.target.value)}
                    />
                  </FormField>
                  <FormField label="Порог F_пр (необязательно)" htmlFor="stage5-ooa-fpr">
                    <Input
                      id="stage5-ooa-fpr"
                      value={form.f_pr}
                      disabled={!canEdit}
                      onChange={(event) => update('f_pr', event.target.value)}
                    />
                  </FormField>
                </div>
                <p className="text-xs text-muted-foreground">
                  Предварительные значения: надзор удалённого центра –{' '}
                  {ooa?.defaults?.preliminary_tmr_remote_seconds ?? 90} с, персонал на борту на
                  отдыхе – {ooa?.defaults?.preliminary_tmr_onboard_seconds ?? 1200} с, Δ –{' '}
                  {ooa?.defaults?.time_margin_delta_seconds ?? 90} с, t_пер –{' '}
                  {ooa?.defaults?.t_per_seconds ?? 60} с. МВР уточняется на этапе 7.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField label="Режим" htmlFor="stage5-ooa-mode">
                  <Select
                    id="stage5-ooa-mode"
                    value={form.mode}
                    disabled={!canEdit}
                    onChange={(event) => update('mode', event.target.value)}
                  >
                    {MODE_OPTIONS.map((option) => (
                      <option
                        key={option}
                        value={option}
                        disabled={option === 'ОА' && ooa?.ooa === false}
                      >
                        {option}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Предельная скорость v_lim, м/с" htmlFor="stage5-ooa-vlim">
                  <Input
                    id="stage5-ooa-vlim"
                    value={form.v_lim}
                    disabled={!canEdit}
                    onChange={(event) => update('v_lim', event.target.value)}
                  />
                </FormField>
                <FormField label="Примечание" htmlFor="stage5-ooa-notes">
                  <Input
                    id="stage5-ooa-notes"
                    value={form.notes}
                    disabled={!canEdit}
                    onChange={(event) => update('notes', event.target.value)}
                  />
                </FormField>
              </div>

              {canEdit ? (
                <Button
                  type="button"
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending}
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  Рассчитать и сохранить
                </Button>
              ) : null}

              {ooa ? (
                <div className="space-y-3 rounded-md border p-3" data-testid="ooa-result">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">КСР, с:</span>
                    <span className="font-semibold" data-testid="ooa-ksr">
                      {formatNumber(ooa.ksr_sec, 2)}
                    </span>
                    <span className="text-sm font-medium">МВР + Δ, с:</span>
                    <span data-testid="ooa-mvr-delta">{formatNumber(mvrPlusDelta, 2)}</span>
                    <Badge
                      variant={ooa.ooa ? 'default' : 'destructive'}
                      data-testid="ooa-flag"
                    >
                      ООА: {ooa.ooa ? 'да' : 'нет'}
                    </Badge>
                    {ooa.recommended_mode ? (
                      <Badge variant="secondary" data-testid="ooa-recommended">
                        Рекомендуемый режим: {ooa.recommended_mode}
                      </Badge>
                    ) : null}
                    {ooa.mode ? (
                      <Badge variant="outline" data-testid="ooa-mode">
                        Режим: {ooa.mode}
                      </Badge>
                    ) : null}
                  </div>
                  {ooa.ksr_calc ? (
                    <p className="whitespace-pre-wrap text-sm text-muted-foreground" data-testid="ooa-calc">
                      {ooa.ksr_calc}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Расчёт ещё не выполнен. Заполните исходные данные и нажмите «Рассчитать и сохранить».
                    </p>
                  )}
                  {ooa.id !== null && !ooa.ooa ? (
                    <Alert variant="destructive" data-testid="ooa-warning">
                      <AlertTitle>Условие ОА не выполнено</AlertTitle>
                      <AlertDescription>
                        КСР не превышает МВР + Δ или F &gt; F_пр. Режим ОА для пары не допускается.
                      </AlertDescription>
                    </Alert>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
