import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Save, Trash2 } from 'lucide-react'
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
import { cn } from '@/lib/utils'
import type {
  Classification,
  Parameter,
  Stage5BoundaryAttribute,
  Stage5FinalBoundary,
  Stage5Pair,
  Stage5Summary,
} from '@/types'

import { formatNumber, parseOptionalNumber } from './stage5'

interface FinalBoundaryTabProps {
  projectId: number
  canEdit: boolean
  initialPairId: number | null
}

const OPERATOR_OPTIONS = ['>=', '<=', '>', '<']

const CRITERION_KEYS = ['normative', 'dynamic', 'technical', 'risk'] as const
type CriterionKey = (typeof CRITERION_KEYS)[number]

const CRITERION_TITLES: Record<CriterionKey, string> = {
  normative: 'θ_норм',
  dynamic: 'θ_дин',
  technical: 'θ_техн',
  risk: 'θ_риск',
}

const K_STAR_LABELS: Record<string, string> = {
  normative: 'нормативный',
  dynamic: 'динамический',
  technical: 'технический',
  risk: 'риск-ориентированный',
}

function criterionValue(attribute: Stage5BoundaryAttribute, criterion: CriterionKey): number | null {
  if (criterion === 'normative') return attribute.theta_norm
  if (criterion === 'dynamic') return attribute.theta_dynamic
  if (criterion === 'technical') return attribute.theta_technical
  return attribute.theta_risk
}

function sourceText(attribute: Stage5BoundaryAttribute): string {
  return (
    attribute.sources
      .map((item) => item.source_ref || K_STAR_LABELS[item.criterion] || item.criterion)
      .filter(Boolean)
      .join('; ') || '–'
  )
}

export function FinalBoundaryTable({
  attributes,
  problems,
}: {
  attributes: Stage5BoundaryAttribute[]
  problems: string[]
}) {
  return (
    <div className="space-y-4">
      {problems.length > 0 ? (
        <Alert variant="destructive" data-testid="final-problems">
          <AlertTitle>Замечания к итоговой границе</AlertTitle>
          <AlertDescription>
            <ul className="list-inside list-disc space-y-1">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {attributes.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Итоговая граница не сформирована. Нажмите «Сформировать итоговую границу».
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1200px] text-sm" data-testid="final-boundary-table">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-2">Атрибут</th>
                <th className="py-2 pr-2">Условие</th>
                {CRITERION_KEYS.map((criterion) => (
                  <th key={criterion} className="py-2 pr-2">
                    {CRITERION_TITLES[criterion]}
                  </th>
                ))}
                <th className="py-2 pr-2">θ*</th>
                <th className="py-2 pr-2">k*</th>
                <th className="py-2 pr-2">Условие ОА</th>
                <th className="py-2 pr-2">Источники</th>
                <th className="py-2 pr-2">Шаг</th>
              </tr>
            </thead>
            <tbody>
              {attributes.map((attribute) => (
                <tr key={attribute.id} className="border-b align-top">
                  <td className="py-2 pr-2 font-mono text-xs">{attribute.attribute_code}</td>
                  <td className="py-2 pr-2">{attribute.condition_operator}</td>
                  {CRITERION_KEYS.map((criterion) => {
                    const isK = attribute.k_star === criterion
                    return (
                      <td
                        key={criterion}
                        className={cn('py-2 pr-2', isK && 'bg-primary/10 font-semibold')}
                      >
                        <span data-testid={isK ? `kstar-${criterion}` : undefined}>
                          {formatNumber(criterionValue(attribute, criterion))}
                          {isK ? (
                            <Badge className="ml-1" variant="default">
                              k*
                            </Badge>
                          ) : null}
                        </span>
                      </td>
                    )
                  })}
                  <td className="py-2 pr-2 font-semibold" data-testid="final-theta">
                    {formatNumber(attribute.theta_final)}
                  </td>
                  <td className="py-2 pr-2" data-testid="final-k-star">
                    {attribute.k_star ? (
                      <Badge variant="secondary">
                        {K_STAR_LABELS[attribute.k_star] ?? attribute.k_star}
                      </Badge>
                    ) : (
                      '–'
                    )}
                  </td>
                  <td className="py-2 pr-2" data-testid="final-theta-oa">
                    {formatNumber(attribute.theta_oa)}
                  </td>
                  <td className="py-2 pr-2 text-xs">{sourceText(attribute)}</td>
                  <td className="py-2 pr-2">{attribute.rounding_step}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function FinalBoundaryTab({ projectId, canEdit, initialPairId }: FinalBoundaryTabProps) {
  const queryClient = useQueryClient()
  const [pairId, setPairId] = useState<number | null>(initialPairId)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [operator, setOperator] = useState('>=')
  const [roundingStep, setRoundingStep] = useState('0.05')
  const [notes, setNotes] = useState('')
  const [stepDrafts, setStepDrafts] = useState<Record<number, string>>({})
  const [stepInputs, setStepInputs] = useState<Record<number, string>>({})

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })
  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'summary'],
    queryFn: () => api.get<Stage5Summary>(`/projects/${projectId}/stage5/summary`),
  })
  const parametersQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'parameters'],
    queryFn: async () => {
      const list = await api.get<Classification[]>(`/projects/${projectId}/classifications`)
      if (list.length === 0) return [] as Parameter[]
      const detail = await api.get<{ parameters: Parameter[] }>(
        `/classifications/${list[0].id}`,
      )
      return detail.parameters
    },
  })
  const finalQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pair', pairId, 'final'],
    queryFn: () =>
      api.get<Stage5FinalBoundary>(`/projects/${projectId}/stage5/pairs/${pairId}/final`),
    enabled: pairId !== null,
  })

  useEffect(() => {
    if (initialPairId !== null) setPairId(initialPairId)
  }, [initialPairId])

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const pair = useMemo(() => pairs.find((item) => item.id === pairId) ?? null, [pairs, pairId])
  const parameters = useMemo(() => parametersQuery.data ?? [], [parametersQuery.data])
  const attributes = useMemo(() => finalQuery.data?.attributes ?? [], [finalQuery.data])
  const problems = useMemo(() => finalQuery.data?.problems ?? [], [finalQuery.data])

  useEffect(() => {
    if (!pair) return
    setSelectedCodes(pair.significant_attributes ?? [])
    const savedStep = summaryQuery.data?.dynamic_defaults?.rounding_step
    setRoundingStep(String(savedStep ?? 0.05))
    setNotes('')
  }, [pairId, pair, summaryQuery.data])

  useEffect(() => {
    setStepDrafts(
      Object.fromEntries(attributes.map((attribute) => [attribute.id, String(attribute.rounding_step)])),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finalQuery.data?.attributes])

  const finalizeMutation = useMutation({
    mutationFn: () => {
      if (!pair) throw new Error('Пара не выбрана')
      return api.post<Stage5FinalBoundary>(
        `/projects/${projectId}/stage5/pairs/${pair.id}/finalize`,
        {
          attributes: selectedCodes.map((code) => ({
            attribute_code: code,
            condition_operator: operator,
            rounding_step: parseOptionalNumber(roundingStep),
          })),
          notes: notes || null,
        },
      )
    },
    onSuccess: (data) => {
      toast.success(
        data.problems.length
          ? 'Итоговая граница сформирована с замечаниями'
          : 'Итоговая граница сформирована',
      )
      setDialogOpen(false)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage5', 'pair', pairId, 'final'],
      })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сформировать границу')
    },
  })

  const patchMutation = useMutation({
    mutationFn: ({
      attributeId,
      payload,
    }: {
      attributeId: number
      payload: Record<string, unknown>
    }) =>
      api.patch<Stage5BoundaryAttribute>(`/boundary-attributes/${attributeId}`, payload),
    onSuccess: () => {
      toast.success('Итоговая граница пересчитана')
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage5', 'pair', pairId, 'final'],
      })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5', 'summary'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось пересчитать границу')
    },
  })

  const toggleCode = (code: string) => {
    setSelectedCodes((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code],
    )
  }

  const addStep = (attribute: Stage5BoundaryAttribute) => {
    const value = parseOptionalNumber(stepInputs[attribute.id] ?? '')
    if (value === null) {
      toast.error('Укажите числовое значение ступени')
      return
    }
    const nextSteps = [
      ...(attribute.steps ?? []),
      { attribute_code: attribute.attribute_code, value },
    ]
    patchMutation.mutate({
      attributeId: attribute.id,
      payload: { steps: nextSteps },
    })
    setStepInputs((current) => ({ ...current, [attribute.id]: '' }))
  }

  const removeStep = (attribute: Stage5BoundaryAttribute, index: number) => {
    const nextSteps = (attribute.steps ?? []).filter((_, rowIndex) => rowIndex !== index)
    patchMutation.mutate({
      attributeId: attribute.id,
      payload: { steps: nextSteps },
    })
  }

  const saveRounding = (attribute: Stage5BoundaryAttribute) => {
    patchMutation.mutate({
      attributeId: attribute.id,
      payload: { rounding_step: parseOptionalNumber(stepDrafts[attribute.id] ?? '') },
    })
  }

  const attributeOptions = useMemo(() => {
    const codes = new Set<string>()
    for (const parameter of parameters) codes.add(parameter.code)
    for (const code of pair?.significant_attributes ?? []) codes.add(code)
    return Array.from(codes)
  }, [parameters, pair])

  if (pairsQuery.isLoading || summaryQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Итоговая граница и определяющий критерий k* (форма 5.6)</CardTitle>
          <CardDescription>
            Сборка четырёх оценок, округление в безопасную сторону, выбор наиболее ограничивающего
            критерия и условие ОА. Условие ОА должно быть вложено в область ОЭП.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Пара «функция × фаза»" htmlFor="stage5-final-pair">
              <Select
                id="stage5-final-pair"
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
            <div className="flex items-end">
              <Button
                type="button"
                onClick={() => setDialogOpen(true)}
                disabled={!canEdit || pair === null}
              >
                <Plus className="mr-2 h-4 w-4" />
                Сформировать итоговую границу
              </Button>
            </div>
          </div>

          {pair === null ? (
            <p className="text-sm text-muted-foreground">
              Пары не сформированы или не выбраны. Выполните шаг 5.1 на вкладке «Пары».
            </p>
          ) : finalQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <>
              <FinalBoundaryTable attributes={attributes} problems={problems} />

              {attributes.length > 0 ? (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold">Ступени многомерной области и шаг округления</h3>
                  {attributes.map((attribute) => (
                    <div key={attribute.id} className="space-y-2 rounded-md border p-3">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono text-xs">{attribute.attribute_code}</span>
                        <span>{attribute.condition_operator}</span>
                        <span className="text-muted-foreground">
                          θ* = {formatNumber(attribute.theta_final)}
                        </span>
                        {attribute.notes ? (
                          <span className="text-xs text-muted-foreground">{attribute.notes}</span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <FormField label="Шаг округления" htmlFor={`stage5-final-step-${attribute.id}`}>
                          <Input
                            id={`stage5-final-step-${attribute.id}`}
                            value={stepDrafts[attribute.id] ?? ''}
                            disabled={!canEdit}
                            onChange={(event) =>
                              setStepDrafts((current) => ({
                                ...current,
                                [attribute.id]: event.target.value,
                              }))
                            }
                          />
                        </FormField>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!canEdit || patchMutation.isPending}
                          onClick={() => saveRounding(attribute)}
                        >
                          <Save className="mr-2 h-4 w-4" />
                          Пересчитать
                        </Button>
                      </div>
                      <div className="space-y-1">
                        {(attribute.steps ?? []).length === 0 ? (
                          <p className="text-xs text-muted-foreground">Ступени не заданы</p>
                        ) : (
                          (attribute.steps ?? []).map((step, index) => (
                            <div key={index} className="flex items-center gap-2 text-sm">
                              <span className="font-mono text-xs">
                                {typeof step === 'object' && step !== null
                                  ? JSON.stringify(step)
                                  : String(step)}
                              </span>
                              {canEdit ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Удалить ступень ${index + 1}`}
                                  disabled={patchMutation.isPending}
                                  onClick={() => removeStep(attribute, index)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              ) : null}
                            </div>
                          ))
                        )}
                      </div>
                      {canEdit ? (
                        <div className="flex flex-wrap items-end gap-2">
                          <FormField
                            label="Значение ступени"
                            htmlFor={`stage5-final-step-value-${attribute.id}`}
                          >
                            <Input
                              id={`stage5-final-step-value-${attribute.id}`}
                              value={stepInputs[attribute.id] ?? ''}
                              onChange={(event) =>
                                setStepInputs((current) => ({
                                  ...current,
                                  [attribute.id]: event.target.value,
                                }))
                              }
                            />
                          </FormField>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={patchMutation.isPending}
                            onClick={() => addStep(attribute)}
                          >
                            <Plus className="mr-2 h-4 w-4" />
                            Добавить ступень
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Формирование итоговой границы</DialogTitle>
            <DialogDescription>
              Выберите атрибуты пары, оператор условия и шаг округления. Все четыре критерия должны
              быть рассчитаны.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-medium">Атрибуты</p>
              {attributeOptions.length === 0 ? (
                <p className="text-sm text-muted-foreground">В классификации нет параметров.</p>
              ) : (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
                  {attributeOptions.map((code) => (
                    <label key={code} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selectedCodes.includes(code)}
                        onChange={() => toggleCode(code)}
                      />
                      <span className="font-mono text-xs">{code}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Оператор условия" htmlFor="stage5-final-operator">
                <Select
                  id="stage5-final-operator"
                  value={operator}
                  onChange={(event) => setOperator(event.target.value)}
                >
                  {OPERATOR_OPTIONS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Шаг округления" htmlFor="stage5-final-rounding">
                <Input
                  id="stage5-final-rounding"
                  value={roundingStep}
                  onChange={(event) => setRoundingStep(event.target.value)}
                />
              </FormField>
            </div>
            <FormField label="Примечание" htmlFor="stage5-final-notes">
              <Textarea
                id="stage5-final-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </FormField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              type="button"
              onClick={() => finalizeMutation.mutate()}
              disabled={finalizeMutation.isPending || selectedCodes.length === 0}
            >
              {finalizeMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Сформировать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
