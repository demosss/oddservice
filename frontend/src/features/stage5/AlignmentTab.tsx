import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, RefreshCw, Save } from 'lucide-react'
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
import type { Stage5Alignment, Stage5Pair } from '@/types'

import { formatNumber } from './stage5'

interface AlignmentTabProps {
  projectId: number
  canEdit: boolean
  initialPairId: number | null
}

export function AlignmentTab({ projectId, canEdit, initialPairId }: AlignmentTabProps) {
  const queryClient = useQueryClient()
  const [pairId, setPairId] = useState<number | null>(initialPairId)
  const [decision, setDecision] = useState('')
  const [conditions, setConditions] = useState('')
  const [targetStage, setTargetStage] = useState('')
  const [done, setDone] = useState(false)
  const [notes, setNotes] = useState('')

  const pairsQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pairs'],
    queryFn: () => api.get<Stage5Pair[]>(`/projects/${projectId}/stage5/pairs`),
  })
  const alignmentQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'pair', pairId, 'alignment'],
    queryFn: () =>
      api.get<Stage5Alignment>(`/projects/${projectId}/stage5/pairs/${pairId}/alignment`),
    enabled: pairId !== null,
  })

  useEffect(() => {
    if (initialPairId !== null) setPairId(initialPairId)
  }, [initialPairId])

  useEffect(() => {
    const data = alignmentQuery.data
    if (!data) return
    setDecision(data.decision || (data.has_discrepancy ? data.recommended_decision : ''))
    setConditions(data.conditions)
    setTargetStage(data.target_stage || data.recommended_target_stage)
    setDone(data.done)
    setNotes(data.notes)
  }, [alignmentQuery.data])

  const pairs = useMemo(() => pairsQuery.data ?? [], [pairsQuery.data])
  const pair = useMemo(() => pairs.find((item) => item.id === pairId) ?? null, [pairs, pairId])
  const alignment = alignmentQuery.data

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!pair) throw new Error('Пара не выбрана')
      return api.put<Stage5Alignment>(
        `/projects/${projectId}/stage5/pairs/${pair.id}/alignment`,
        {
          decision: decision.trim(),
          conditions: conditions.trim(),
          target_stage: targetStage.trim(),
          done,
          notes: notes.trim(),
        },
      )
    },
    onSuccess: () => {
      toast.success('Решение по согласованию с ФО₀ сохранено')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage5'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить решение')
    },
  })

  if (pairsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Согласование с ФО₀ (форма 5.9)</CardTitle>
          <CardDescription>
            Сравнение режима в ФО₀ с режимом по границам. Если ФО₀ автономнее границ, понизьте
            режим в ФО₀ (этап 4) или расширьте ОЭП. Каждое расхождение должно иметь решение, этап
            и отметку о выполнении.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <FormField label="Пара «функция × фаза»" htmlFor="stage5-alignment-pair">
              <Select
                id="stage5-alignment-pair"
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
            <Button
              type="button"
              variant="outline"
              disabled={pairId === null || alignmentQuery.isFetching}
              onClick={() => alignmentQuery.refetch()}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Проверить расхождения
            </Button>
          </div>

          {pair === null ? (
            <p className="text-sm text-muted-foreground">
              Пары не сформированы или не выбраны. Выполните шаг 5.1 на вкладке «Пары».
            </p>
          ) : alignmentQuery.isLoading || !alignment ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1000px] text-sm" data-testid="alignment-table">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-2">Пара</th>
                      <th className="py-2 pr-2">Режим в ФО₀</th>
                      <th className="py-2 pr-2">Режим по границам</th>
                      <th className="py-2 pr-2">Расхождение</th>
                      <th className="py-2 pr-2">Решение</th>
                      <th className="py-2 pr-2">Условия</th>
                      <th className="py-2 pr-2">Этап</th>
                      <th className="py-2 pr-2">Отметка о выполнении</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b align-top">
                      <td className="py-2 pr-2 font-mono text-xs">{alignment.pair_code}</td>
                      <td className="py-2 pr-2" data-testid="alignment-fo-mode">
                        <Badge variant="secondary">{alignment.fo_mode}</Badge>
                      </td>
                      <td className="py-2 pr-2" data-testid="alignment-boundary-mode">
                        {alignment.boundary_mode ? (
                          <Badge variant="outline">{alignment.boundary_mode}</Badge>
                        ) : (
                          '–'
                        )}
                        {alignment.ksr_sec !== null ? (
                          <div className="text-xs text-muted-foreground">
                            КСР {formatNumber(alignment.ksr_sec, 2)} с / МВР + Δ{' '}
                            {formatNumber(alignment.mvr_plus_delta_sec, 2)} с
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2 pr-2" data-testid="alignment-discrepancy">
                        {alignment.discrepancy ? (
                          <span className="text-destructive">{alignment.discrepancy}</span>
                        ) : (
                          <span className="text-emerald-700">Расхождений нет</span>
                        )}
                      </td>
                      <td className="py-2 pr-2">{alignment.decision || '–'}</td>
                      <td className="py-2 pr-2">{alignment.conditions || '–'}</td>
                      <td className="py-2 pr-2">{alignment.target_stage || '–'}</td>
                      <td className="py-2 pr-2">
                        <Badge
                          variant={alignment.aligned ? 'default' : 'destructive'}
                          data-testid="alignment-status"
                        >
                          {alignment.aligned ? 'Согласовано' : 'Не согласовано'}
                        </Badge>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {alignment.has_discrepancy ? (
                <Alert data-testid="alignment-recommendation">
                  <AlertTitle>Рекомендация</AlertTitle>
                  <AlertDescription>
                    {alignment.recommended_decision}
                    {alignment.recommended_target_stage
                      ? `. Этап: ${alignment.recommended_target_stage}`
                      : ''}
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="grid gap-4 md:grid-cols-2">
                <FormField label="Решение" htmlFor="stage5-alignment-decision">
                  <Textarea
                    id="stage5-alignment-decision"
                    rows={2}
                    value={decision}
                    disabled={!canEdit}
                    onChange={(event) => setDecision(event.target.value)}
                  />
                </FormField>
                <FormField label="Условия (для условной клетки)" htmlFor="stage5-alignment-conditions">
                  <Textarea
                    id="stage5-alignment-conditions"
                    rows={2}
                    value={conditions}
                    disabled={!canEdit}
                    onChange={(event) => setConditions(event.target.value)}
                  />
                </FormField>
                <FormField label="Этап" htmlFor="stage5-alignment-stage">
                  <Input
                    id="stage5-alignment-stage"
                    value={targetStage}
                    disabled={!canEdit}
                    onChange={(event) => setTargetStage(event.target.value)}
                    placeholder="Например, 4"
                  />
                </FormField>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={done}
                      disabled={!canEdit}
                      onChange={(event) => setDone(event.target.checked)}
                    />
                    Отметка о выполнении
                  </label>
                </div>
              </div>
              <FormField label="Примечание" htmlFor="stage5-alignment-notes">
                <Textarea
                  id="stage5-alignment-notes"
                  rows={2}
                  value={notes}
                  disabled={!canEdit}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </FormField>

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
                  Сохранить решение
                </Button>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
