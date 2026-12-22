import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Save } from 'lucide-react'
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
import { formatCondition } from '@/lib/conditions'
import type {
  Classification,
  Parameter,
  Stage5ApplicableStatement,
  Stage5NormativeCriterionResult,
  Stage5Pair,
  Stage5Threshold,
} from '@/types'

import { formatNumber, parseOptionalNumber } from './stage5'

interface NormativeTabProps {
  projectId: number
  canEdit: boolean
  initialPairId: number | null
}

interface ThresholdDraft {
  statement_code: string | null
  parameter_code: string | null
  threshold: string
  operator: string
  recalc: string
  explanation: string
  implicit_threshold: Stage5Threshold['implicit_threshold']
  unit: string | null
}

const OPERATOR_OPTIONS = ['>=', '<=', '>', '<', '=', '!=']

function draftsFromThresholds(thresholds: Stage5Threshold[]): ThresholdDraft[] {
  return thresholds.map((item) => ({
    statement_code: item.statement_code,
    parameter_code: item.parameter_code,
    threshold: item.threshold === null || item.threshold === undefined ? '' : String(item.threshold),
    operator: item.operator ?? '',
    recalc: item.recalc ?? '',
    explanation: item.explanation ?? '',
    implicit_threshold: item.implicit_threshold,
    unit: item.unit,
  }))
}

export function NormativeTab({ projectId, canEdit, initialPairId }: NormativeTabProps) {
  const queryClient = useQueryClient()
  const [pairId, setPairId] = useState<number | null>(initialPairId)
  const [drafts, setDrafts] = useState<ThresholdDraft[]>([])
  const [manualThreshold, setManualThreshold] = useState('')
  const [manualOperator, setManualOperator] = useState('')
  const [manualUnit, setManualUnit] = useState('')
  const [manualRecalc, setManualRecalc] = useState('')
  const [notes, setNotes] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [addParameterOpen, setAddParameterOpen] = useState(false)

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })
  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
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

  useEffect(() => {
    if (initialPairId !== null) setPairId(initialPairId)
  }, [initialPairId])

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const pair = useMemo(() => pairs.find((item) => item.id === pairId) ?? null, [pairs, pairId])
  const parameters = useMemo(() => parametersQuery.data ?? [], [parametersQuery.data])
  const classifications = useMemo(
    () => classificationsQuery.data ?? [],
    [classificationsQuery.data],
  )
  const classificationId = classifications[0]?.id ?? null

  const statementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pair', pairId, 'statements'],
    queryFn: () =>
      api.get<Stage5ApplicableStatement[]>(
        `/projects/${projectId}/stage5/pairs/${pairId}/statements`,
      ),
    enabled: pairId !== null,
  })

  const savedAssessment = pair?.criteria.normative ?? null
  const savedThresholds = useMemo(
    () => (savedAssessment?.inputs.thresholds ?? []) as Stage5Threshold[],
    [savedAssessment],
  )

  useEffect(() => {
    if (!pair) {
      setDrafts([])
      return
    }
    setDrafts(draftsFromThresholds(savedThresholds))
    setManualThreshold(
      savedThresholds.length === 0 && savedAssessment?.threshold_value !== null
        ? String(savedAssessment?.threshold_value ?? '')
        : '',
    )
    setManualOperator(savedAssessment?.operator ?? '')
    setManualUnit(savedAssessment?.unit ?? '')
    setManualRecalc(savedAssessment?.inputs.recalc ?? '')
    setNotes(savedAssessment?.notes ?? '')
    setFormError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairId, savedAssessment?.updated_at])

  useEffect(() => {
    const thresholds = (pair?.criteria.normative?.inputs.thresholds ?? []) as Stage5Threshold[]
    if (thresholds.length > 0 && drafts.length === 0) {
      setDrafts(draftsFromThresholds(thresholds))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statementsQuery.data])

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!pair) throw new Error('Пара не выбрана')
      const thresholds = drafts
        .filter((item) => !item.implicit_threshold)
        .map((item) => ({
          statement_code: item.statement_code,
          parameter_code: item.parameter_code,
          threshold: parseOptionalNumber(item.threshold),
          operator: item.operator || null,
          recalc: item.recalc || null,
          explanation: item.explanation || null,
        }))
      return api.put<Stage5NormativeCriterionResult>(
        `/projects/${projectId}/stage5/pairs/${pair.id}/criteria/normative`,
        {
          thresholds,
          manual_threshold: parseOptionalNumber(manualThreshold),
          operator: manualOperator || null,
          unit: manualUnit || null,
          recalc: manualRecalc || null,
          notes: notes || null,
        },
      )
    },
    onSuccess: (result) => {
      toast.success('Нормативный критерий рассчитан и сохранён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage5', 'pair', pairId, 'statements'],
      })
      if (result.applicable_statements.length === 0) {
        setFormError('Для пары не найдено применимых утверждений ОЭП этапа 2.')
      } else {
        setFormError(null)
      }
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
          <CardTitle className="text-base">Нормативный критерий (форма 5.2)</CardTitle>
          <CardDescription>
            Выберите пару. Порог по норме определяется по применимым утверждениям ОЭП этапа 2 и
            может быть пересчитан через расчётный атрибут. Неявные пороги не заменяются числом.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormField label="Пара «функция × фаза»" htmlFor="stage5-normative-pair">
            <Select
              id="stage5-normative-pair"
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
                <Badge variant="outline">{pair.priority}. {pair.priority_label}</Badge>
                {pair.is_critical ? <Badge variant="default">Критичная</Badge> : null}
                {pair.correction_code ? (
                  <Badge variant="outline">Исправление: {pair.correction_code}</Badge>
                ) : null}
              </div>

              {savedAssessment ? (
                <Alert>
                  <AlertTitle>Сохранённый порог</AlertTitle>
                  <AlertDescription>
                    <p data-testid="normative-saved-threshold">
                      {savedAssessment.threshold_text
                        ? savedAssessment.threshold_text
                        : savedAssessment.threshold_value !== null
                          ? `${savedAssessment.parameter_code ?? 'порог'} ${savedAssessment.operator ?? ''} ${formatNumber(savedAssessment.threshold_value)} ${savedAssessment.unit ?? ''}`.trim()
                          : 'Порог не определён'}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Источник: {savedAssessment.source_ref || 'ручной порог'}. Статус:{' '}
                      {savedAssessment.status}.
                    </p>
                  </AlertDescription>
                </Alert>
              ) : null}

              <div>
                <h3 className="mb-2 text-sm font-semibold">
                  Применимые утверждения ОЭП ({statementsQuery.data?.length ?? 0})
                </h3>
                {statementsQuery.isLoading ? (
                  <Skeleton className="h-16 w-full" />
                ) : (statementsQuery.data ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Применимых утверждений этапа 2 не найдено.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {(statementsQuery.data ?? []).map((statement) => (
                      <li key={statement.id} className="rounded-md border px-3 py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="font-mono text-xs">
                            {statement.code}
                          </Badge>
                          {statement.requirement_code ? (
                            <Badge variant="outline" className="font-mono text-xs">
                              {statement.requirement_code}
                            </Badge>
                          ) : null}
                          <span className="text-muted-foreground">
                            {statement.modes.join(', ') || 'все режимы'}
                          </span>
                        </div>
                        <p className="mt-1">
                          {formatCondition(statement.expression, parameters)}
                        </p>
                        {statement.implicit_thresholds.length ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Неявные пороги:{' '}
                            {statement.implicit_thresholds
                              .map((item) => `${item.name} (этап ${item.stage})`)
                              .join('; ')}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Пороги по норме</h3>
                {drafts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Нажмите «Рассчитать и сохранить», чтобы получить пороги по применимым
                    утверждениям.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1000px] text-sm">
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th className="py-2 pr-2">Требование</th>
                          <th className="py-2 pr-2">Утверждение</th>
                          <th className="py-2 pr-2">Атрибут</th>
                          <th className="py-2 pr-2">Порог по норме θ_норм</th>
                          <th className="py-2 pr-2">Оператор</th>
                          <th className="py-2 pr-2">Пересчёт через расчётный атрибут</th>
                          <th className="py-2 pr-2">Неявный порог (параметр)</th>
                          <th className="py-2 pr-2">Шаг обоснования</th>
                        </tr>
                      </thead>
                      <tbody>
                        {drafts.map((item, index) => (
                          <tr key={`${item.statement_code}-${item.parameter_code}-${index}`} className="border-b align-top">
                            <td className="py-2 pr-2 font-mono text-xs">
                              {drafts[index].implicit_threshold
                                ? '–'
                                : (savedThresholds[index]?.requirement_code || '–')}
                            </td>
                            <td className="py-2 pr-2 font-mono text-xs">
                              {item.statement_code ?? '–'}
                            </td>
                            <td className="py-2 pr-2 font-mono text-xs">
                              {item.parameter_code ?? '–'}
                            </td>
                            <td className="py-2 pr-2">
                              {item.implicit_threshold ? (
                                <span className="text-muted-foreground">не заменяется числом</span>
                              ) : (
                                <Input
                                  aria-label={`Порог по норме ${item.statement_code ?? index}`}
                                  value={item.threshold}
                                  disabled={!canEdit}
                                  onChange={(event) =>
                                    setDrafts((current) =>
                                      current.map((row, rowIndex) =>
                                        rowIndex === index
                                          ? { ...row, threshold: event.target.value }
                                          : row,
                                      ),
                                    )
                                  }
                                />
                              )}
                            </td>
                            <td className="py-2 pr-2">
                              {item.implicit_threshold ? (
                                '–'
                              ) : (
                                <Select
                                  aria-label={`Оператор ${item.statement_code ?? index}`}
                                  value={item.operator}
                                  disabled={!canEdit}
                                  onChange={(event) =>
                                    setDrafts((current) =>
                                      current.map((row, rowIndex) =>
                                        rowIndex === index
                                          ? { ...row, operator: event.target.value }
                                          : row,
                                      ),
                                    )
                                  }
                                >
                                  <option value="">–</option>
                                  {OPERATOR_OPTIONS.map((operator) => (
                                    <option key={operator} value={operator}>
                                      {operator}
                                    </option>
                                  ))}
                                </Select>
                              )}
                            </td>
                            <td className="py-2 pr-2">
                              {item.implicit_threshold ? (
                                '–'
                              ) : (
                                <Input
                                  aria-label={`Пересчёт ${item.statement_code ?? index}`}
                                  value={item.recalc}
                                  disabled={!canEdit}
                                  onChange={(event) =>
                                    setDrafts((current) =>
                                      current.map((row, rowIndex) =>
                                        rowIndex === index
                                          ? { ...row, recalc: event.target.value }
                                          : row,
                                      ),
                                    )
                                  }
                                />
                              )}
                            </td>
                            <td className="py-2 pr-2 text-xs">
                              {item.implicit_threshold
                                ? `${item.implicit_threshold.name}: ${item.implicit_threshold.meaning}`
                                : '–'}
                            </td>
                            <td className="py-2 pr-2 text-xs">
                              {item.implicit_threshold
                                ? `Этап ${item.implicit_threshold.stage}`
                                : item.explanation || '–'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <FormField label="Ручной порог по норме" htmlFor="stage5-manual-threshold">
                  <Input
                    id="stage5-manual-threshold"
                    value={manualThreshold}
                    disabled={!canEdit}
                    onChange={(event) => setManualThreshold(event.target.value)}
                  />
                </FormField>
                <FormField label="Оператор" htmlFor="stage5-manual-operator">
                  <Select
                    id="stage5-manual-operator"
                    value={manualOperator}
                    disabled={!canEdit}
                    onChange={(event) => setManualOperator(event.target.value)}
                  >
                    <option value="">Не задан</option>
                    {OPERATOR_OPTIONS.map((operator) => (
                      <option key={operator} value={operator}>
                        {operator}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Единица измерения" htmlFor="stage5-manual-unit">
                  <Input
                    id="stage5-manual-unit"
                    value={manualUnit}
                    disabled={!canEdit}
                    onChange={(event) => setManualUnit(event.target.value)}
                  />
                </FormField>
                <FormField label="Пересчёт через расчётный атрибут" htmlFor="stage5-manual-recalc" className="md:col-span-2">
                  <Input
                    id="stage5-manual-recalc"
                    value={manualRecalc}
                    disabled={!canEdit}
                    onChange={(event) => setManualRecalc(event.target.value)}
                  />
                </FormField>
                <FormField label="Примечание" htmlFor="stage5-normative-notes" className="md:col-span-3">
                  <Textarea
                    id="stage5-normative-notes"
                    value={notes}
                    disabled={!canEdit}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </FormField>
              </div>

              {formError ? (
                <Alert>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}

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
            origin_stage: '5.normative',
            origin_ref: pair ? `${pair.code}: Шаг 5.2` : 'Шаг 5.2',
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
