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
  Stage5RiskCriterionResult,
  Stage5RiskResult,
} from '@/types'

import { formatNumber, parseOptionalNumber } from './stage5'

interface RiskTabProps {
  projectId: number
  canEdit: boolean
  initialPairId: number | null
}

interface HazardDraft {
  name: string
  severity_class: string
  threshold_type: string
  f0: string
  f0_source: string
  kappas: string
  kappa_source: string
  v: string
}

function emptyHazard(): HazardDraft {
  return {
    name: '',
    severity_class: '',
    threshold_type: 'F_нд',
    f0: '',
    f0_source: '',
    kappas: '',
    kappa_source: '',
    v: '',
  }
}

function hazardFromSaved(raw: Record<string, unknown>): HazardDraft {
  const kappas = Array.isArray(raw.kappas) ? (raw.kappas as Record<string, unknown>[]) : []
  const text = (value: unknown): string =>
    value === undefined || value === null ? '' : String(value)
  return {
    name: text(raw.name),
    severity_class: text(raw.severity_class),
    threshold_type: text(raw.threshold_type) || 'F_нд',
    f0: text(raw.f0),
    f0_source: text(raw.f0_source),
    kappas: kappas
      .map((item) => `${text(item.name) || 'κ'}=${text(item.value)}`)
      .join('; '),
    kappa_source: kappas.length ? text(kappas[0].source) : '',
    v: text(raw.v),
  }
}

function parseKappas(text: string, source: string): { name: string; value: number | null; source: string }[] {
  return text
    .split(/[;\n]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part, index) => {
      const separator = part.indexOf('=')
      if (separator === -1) {
        return { name: `κ${index + 1}`, value: parseOptionalNumber(part), source }
      }
      return {
        name: part.slice(0, separator).trim() || `κ${index + 1}`,
        value: parseOptionalNumber(part.slice(separator + 1)),
        source,
      }
    })
}

function zoneClassName(zone: string): string {
  if (zone === 'acceptable') return 'border-transparent bg-emerald-100 text-emerald-900'
  if (zone === 'alarp') return 'border-transparent bg-amber-100 text-amber-900'
  return ''
}

export function RiskResultPanel({ result }: { result: Stage5RiskResult }) {
  return (
    <div data-testid="risk-result" className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={result.f_oa ? 'default' : 'outline'}>
          ОА (F ≤ F_пр): {result.f_oa ? 'выполнено' : 'не выполнено'}
        </Badge>
        <Badge variant={result.f_oe ? 'default' : 'destructive'}>
          ОЭП (F ≤ F_нд): {result.f_oe ? 'выполнено' : 'не выполнено'}
        </Badge>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Порог θ_риск (ОЭП)</p>
          <p className="text-xl font-semibold" data-testid="risk-theta">
            {formatNumber(result.theta_risk)} м/с
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Условие ОА θ_риск ОА</p>
          <p className="text-xl font-semibold" data-testid="risk-theta-oa">
            {formatNumber(result.theta_oa_risk)} м/с
          </p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1100px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 pr-2">Опасность</th>
              <th className="py-2 pr-2">Класс тяжести</th>
              <th className="py-2 pr-2">Порог</th>
              <th className="py-2 pr-2">F⁰ (источник)</th>
              <th className="py-2 pr-2">Факторы κ (источник)</th>
              <th className="py-2 pr-2">F в условиях</th>
              <th className="py-2 pr-2">Зона</th>
              <th className="py-2 pr-2">v_риск, м/с</th>
              <th className="py-2 pr-2">θ_риск ОЭП / ОА</th>
            </tr>
          </thead>
          <tbody>
            {result.hazards.map((hazard, index) => (
              <tr key={`${hazard.name}-${index}`} className="border-b align-top">
                <td className="py-2 pr-2">{hazard.name}</td>
                <td className="py-2 pr-2">{hazard.severity_class || '–'}</td>
                <td className="py-2 pr-2">{hazard.threshold_type}</td>
                <td className="py-2 pr-2">
                  {hazard.f0 !== null ? hazard.f0.toExponential(3) : '–'}
                  {hazard.f0_source ? (
                    <span className="block text-xs text-muted-foreground">{hazard.f0_source}</span>
                  ) : null}
                </td>
                <td className="py-2 pr-2">
                  {hazard.kappas.length
                    ? hazard.kappas.map((item) => `${item.name}=${item.value}`).join('; ')
                    : '–'}
                  {hazard.kappas.some((item) => item.source) ? (
                    <span className="block text-xs text-muted-foreground">
                      {hazard.kappas
                        .filter((item) => item.source)
                        .map((item) => item.source)
                        .join('; ')}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-2">
                  {hazard.f_conditions !== null ? hazard.f_conditions.toExponential(3) : '–'}
                </td>
                <td className="py-2 pr-2">
                  <Badge
                    variant={hazard.zone === 'unacceptable' ? 'destructive' : 'secondary'}
                    className={zoneClassName(hazard.zone)}
                  >
                    {hazard.zone_label}
                  </Badge>
                </td>
                <td className="py-2 pr-2">{formatNumber(hazard.v_risk)}</td>
                <td className="py-2 pr-2">
                  {formatNumber(hazard.v_risk_oe)} / {formatNumber(hazard.v_risk_oa)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function RiskTab({ projectId, canEdit, initialPairId }: RiskTabProps) {
  const queryClient = useQueryClient()
  const [pairId, setPairId] = useState<number | null>(initialPairId)
  const [form, setForm] = useState<Record<string, string>>({})
  const [hazards, setHazards] = useState<HazardDraft[]>([emptyHazard()])
  const [notes, setNotes] = useState('')
  const [result, setResult] = useState<Stage5RiskResult | null>(null)

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })

  useEffect(() => {
    if (initialPairId !== null) setPairId(initialPairId)
  }, [initialPairId])

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const pair = useMemo(() => pairs.find((item) => item.id === pairId) ?? null, [pairs, pairId])
  const savedAssessment = pair?.criteria.risk ?? null

  useEffect(() => {
    if (!pair) {
      setResult(null)
      return
    }
    const savedInputs = (savedAssessment?.inputs ?? {}) as Record<string, unknown>
    const str = (key: string, fallback = ''): string => {
      const value = savedInputs[key]
      if (value === undefined || value === null || value === '') return fallback
      return String(value)
    }
    setForm({
      v0: str('v0', '10'),
      a0: str('a0', '0'),
      v: str('v'),
      f_pr: str('f_pr'),
      f_nd: str('f_nd'),
    })
    const savedHazards = Array.isArray(savedInputs.hazards)
      ? (savedInputs.hazards as Record<string, unknown>[])
      : []
    setHazards(savedHazards.length ? savedHazards.map(hazardFromSaved) : [emptyHazard()])
    setNotes(savedAssessment?.notes ?? '')
    const outputs = savedAssessment?.outputs as Stage5RiskResult | undefined
    setResult(outputs && typeof outputs === 'object' && 'theta_risk' in outputs ? outputs : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairId, savedAssessment?.updated_at])

  const updateField = (key: string, value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const updateHazard = (index: number, key: keyof HazardDraft, value: string) => {
    setHazards((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)),
    )
  }

  const buildInputs = (): Record<string, unknown> => ({
    v0: parseOptionalNumber(form.v0 ?? ''),
    a0: parseOptionalNumber(form.a0 ?? ''),
    v: parseOptionalNumber(form.v ?? ''),
    f_pr: parseOptionalNumber(form.f_pr ?? ''),
    f_nd: parseOptionalNumber(form.f_nd ?? ''),
    hazards: hazards.map((hazard) => ({
      name: hazard.name,
      severity_class: hazard.severity_class,
      threshold_type: hazard.threshold_type,
      f0: parseOptionalNumber(hazard.f0 ?? ''),
      f0_source: hazard.f0_source,
      kappas: parseKappas(hazard.kappas, hazard.kappa_source),
      v: parseOptionalNumber(hazard.v ?? ''),
    })),
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!pair) throw new Error('Пара не выбрана')
      return api.put<Stage5RiskCriterionResult>(
        `/projects/${projectId}/stage5/pairs/${pair.id}/criteria/risk`,
        { inputs: buildInputs(), notes: notes || null },
      )
    },
    onSuccess: (data) => {
      setResult(data.result)
      toast.success('Риск-ориентированный критерий рассчитан и сохранён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить критерий')
    },
  })

  if (pairsQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Риск-ориентированный критерий (форма 5.5)</CardTitle>
          <CardDescription>
            Частота опасного события F = F⁰·Πκ с фактором скорости κv. Пороги F_пр и F_нд
            задаёт эксплуатант; зоны риска: приемлемый, ALARP, недопустимый.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <FormField label="Пара «функция × фаза»" htmlFor="stage5-risk-pair">
            <Select
              id="stage5-risk-pair"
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
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="secondary">{pair.fo_mode}</Badge>
                <Badge variant="outline">
                  {pair.priority}. {pair.priority_label}
                </Badge>
              </div>

              <div className="grid gap-4 md:grid-cols-5">
                <FormField label="Опорная скорость v₀, м/с" htmlFor="stage5-risk-v0">
                  <Input
                    id="stage5-risk-v0"
                    value={form.v0 ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('v0', event.target.value)}
                  />
                </FormField>
                <FormField label="Доля a₀ (0..1)" htmlFor="stage5-risk-a0">
                  <Input
                    id="stage5-risk-a0"
                    value={form.a0 ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('a0', event.target.value)}
                  />
                </FormField>
                <FormField label="Текущая скорость v, м/с" htmlFor="stage5-risk-v">
                  <Input
                    id="stage5-risk-v"
                    value={form.v ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('v', event.target.value)}
                  />
                </FormField>
                <FormField label="Порог F_пр" htmlFor="stage5-risk-fpr" required>
                  <Input
                    id="stage5-risk-fpr"
                    value={form.f_pr ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('f_pr', event.target.value)}
                  />
                </FormField>
                <FormField label="Порог F_нд" htmlFor="stage5-risk-fnd" required>
                  <Input
                    id="stage5-risk-fnd"
                    value={form.f_nd ?? ''}
                    disabled={!canEdit}
                    onChange={(event) => updateField('f_nd', event.target.value)}
                  />
                </FormField>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Опасности</h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canEdit}
                    onClick={() => setHazards((current) => [...current, emptyHazard()])}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    Добавить опасность
                  </Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1100px] text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th className="py-2 pr-2">Опасность</th>
                        <th className="py-2 pr-2">Класс тяжести</th>
                        <th className="py-2 pr-2">Порог</th>
                        <th className="py-2 pr-2">F⁰</th>
                        <th className="py-2 pr-2">Источник F⁰</th>
                        <th className="py-2 pr-2">Факторы κ (имя=значение; ...)</th>
                        <th className="py-2 pr-2">Источник κ</th>
                        <th className="py-2 pr-2">Скорость v, м/с</th>
                        <th className="py-2 pr-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {hazards.map((hazard, index) => (
                        <tr key={index} className="border-b align-top">
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Опасность ${index + 1}`}
                              value={hazard.name}
                              disabled={!canEdit}
                              onChange={(event) => updateHazard(index, 'name', event.target.value)}
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Класс тяжести ${index + 1}`}
                              value={hazard.severity_class}
                              disabled={!canEdit}
                              onChange={(event) =>
                                updateHazard(index, 'severity_class', event.target.value)
                              }
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Select
                              aria-label={`Тип порога ${index + 1}`}
                              value={hazard.threshold_type}
                              disabled={!canEdit}
                              onChange={(event) =>
                                updateHazard(index, 'threshold_type', event.target.value)
                              }
                            >
                              <option value="F_пр">F_пр</option>
                              <option value="F_нд">F_нд</option>
                            </Select>
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Базовая частота F0 ${index + 1}`}
                              value={hazard.f0}
                              disabled={!canEdit}
                              onChange={(event) => updateHazard(index, 'f0', event.target.value)}
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Источник F0 ${index + 1}`}
                              value={hazard.f0_source}
                              disabled={!canEdit}
                              onChange={(event) => updateHazard(index, 'f0_source', event.target.value)}
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Факторы κ ${index + 1}`}
                              value={hazard.kappas}
                              disabled={!canEdit}
                              onChange={(event) => updateHazard(index, 'kappas', event.target.value)}
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Источник κ ${index + 1}`}
                              value={hazard.kappa_source}
                              disabled={!canEdit}
                              onChange={(event) =>
                                updateHazard(index, 'kappa_source', event.target.value)
                              }
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Input
                              aria-label={`Скорость опасности ${index + 1}`}
                              value={hazard.v}
                              disabled={!canEdit}
                              onChange={(event) => updateHazard(index, 'v', event.target.value)}
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Удалить опасность ${index + 1}`}
                              disabled={!canEdit || hazards.length <= 1}
                              onClick={() =>
                                setHazards((current) =>
                                  current.filter((_, rowIndex) => rowIndex !== index),
                                )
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

              <FormField label="Примечание" htmlFor="stage5-risk-notes">
                <Textarea
                  id="stage5-risk-notes"
                  value={notes}
                  disabled={!canEdit}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </FormField>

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

              {result ? <RiskResultPanel result={result} /> : null}
            </>
          )}
        </CardContent>
      </Card>
      {pairsQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить пары этапа 5</AlertTitle>
          <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
