import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ClipboardList, Loader2, Plus, RefreshCw, XCircle } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { StatusBadge } from '@/components/common/StatusBadge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type {
  ExpertRound,
  ExpertRoundCloseResult,
  ExpertRoundDetail,
  ExpertRoundParameterResult,
  Parameter,
} from '@/types'

import { DECISION_LABELS, formatNumber } from './stage1'

interface ExpertTabProps {
  projectId: number
  classificationId: number
  rounds: ExpertRound[]
  canEdit: boolean
  canContribute: boolean
  onChanged: () => void
}

export function ExpertTab({
  projectId,
  classificationId,
  rounds,
  canEdit,
  canContribute,
  onChanged,
}: ExpertTabProps) {
  const queryClient = useQueryClient()
  const [selectedRoundId, setSelectedRoundId] = useState<number | null>(null)
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)
  const [closeResult, setCloseResult] = useState<{ roundId: number; result: ExpertRoundCloseResult } | null>(
    null,
  )

  const selectedRound = useMemo(() => {
    if (rounds.length === 0) return null
    return rounds.find((item) => item.id === selectedRoundId) ?? rounds[0]
  }, [rounds, selectedRoundId])

  const detailQuery = useQuery({
    queryKey: ['expert-round', selectedRound?.id],
    queryFn: () => api.get<ExpertRoundDetail>(`/expert-rounds/${selectedRound?.id}`),
    enabled: selectedRound !== null,
  })

  const parametersQuery = useQuery({
    queryKey: ['classification', classificationId, 'parameters'],
    queryFn: () => api.get<Parameter[]>(`/classifications/${classificationId}/parameters`),
  })

  const createRoundMutation = useMutation({
    mutationFn: () => api.post<ExpertRound>(`/classifications/${classificationId}/expert-rounds`),
    onSuccess: (created) => {
      toast.success(`Создан тур экспертной оценки № ${created.round_number}`)
      setSelectedRoundId(created.id)
      setCloseResult(null)
      onChanged()
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось создать тур')
    },
  })

  const closeMutation = useMutation({
    mutationFn: (roundId: number) =>
      api.post<ExpertRoundCloseResult>(`/expert-rounds/${roundId}/close`),
    onSuccess: (result, roundId) => {
      setCloseConfirmOpen(false)
      setCloseResult({ roundId, result })
      toast.success(
        result.decision === 'accepted' ? 'Тур принят: согласованность подтверждена' : 'Требуется повторный тур',
      )
      queryClient.invalidateQueries({ queryKey: ['expert-round', roundId] })
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId, 'parameters'] })
      onChanged()
    },
    onError: (error) => {
      setCloseConfirmOpen(false)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось закрыть тур')
    },
  })

  const openRound = (roundId: number) => {
    setSelectedRoundId(roundId)
    setCloseResult(null)
  }

  const detail = detailQuery.data
  const currentCloseResult =
    selectedRound && closeResult?.roundId === selectedRound.id ? closeResult.result : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Экспертная оценка значимости (формы 1.6, 1.7)</h2>
          <p className="text-sm text-muted-foreground">
            Каждый эксперт оценивает влияние параметра на сложность функций по шкале 1–5. Тур
            принимается при W ≥ 0,5 и p &lt; 0,05, иначе проводится повторный тур по всем параметрам.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => createRoundMutation.mutate()}
          disabled={!canEdit || createRoundMutation.isPending}
        >
          {createRoundMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Новый тур
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Протокол туров (форма 1.7)</CardTitle>
          <CardDescription>
            Каждый тур фиксируется с числом экспертов m, числом параметров n, коэффициентом
            конкордации W, χ², p и решением.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rounds.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Туры экспертной оценки ещё не созданы. Нажмите «Новый тур», чтобы открыть первый тур по
              всем параметрам уровня УД 1 и УД 2.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[900px] text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Тур</th>
                    <th className="px-3 py-2 font-medium">Дата</th>
                    <th className="px-3 py-2 font-medium">m</th>
                    <th className="px-3 py-2 font-medium">n</th>
                    <th className="px-3 py-2 font-medium">W</th>
                    <th className="px-3 py-2 font-medium">χ²</th>
                    <th className="px-3 py-2 font-medium">p</th>
                    <th className="px-3 py-2 font-medium">Решение</th>
                    <th className="px-3 py-2 font-medium">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {rounds.map((round) => {
                    const active = selectedRound?.id === round.id
                    return (
                      <tr
                        key={round.id}
                        className={active ? 'border-b bg-primary/5 last:border-0' : 'border-b last:border-0'}
                      >
                        <td className="px-3 py-2 font-medium">Тур {round.round_number}</td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {formatDateTime(round.closed_at ?? round.created_at)}
                        </td>
                        <td className="px-3 py-2">{round.m}</td>
                        <td className="px-3 py-2">{round.n}</td>
                        <td className="px-3 py-2">{formatNumber(round.kendall_w, 3)}</td>
                        <td className="px-3 py-2">{formatNumber(round.chi_square, 3)}</td>
                        <td className="px-3 py-2">{formatNumber(round.p_value, 4)}</td>
                        <td className="px-3 py-2">
                          {round.status === 'open' ? (
                            <StatusBadge status="in_progress" label="Открыт" />
                          ) : round.decision ? (
                            <Badge variant={round.decision === 'accepted' ? 'default' : 'secondary'}>
                              {DECISION_LABELS[round.decision]}
                            </Badge>
                          ) : (
                            '–'
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openRound(round.id)}
                            aria-label={`Открыть тур ${round.round_number}`}
                          >
                            Открыть
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedRound ? (
        detailQuery.isLoading ? (
          <Skeleton className="h-72 w-full" />
        ) : detailQuery.isError || !detail ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить тур</AlertTitle>
            <AlertDescription>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => detailQuery.refetch()}>
                Повторить
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <RoundScreen
            key={detail.id}
            projectId={projectId}
            detail={detail}
            classificationId={classificationId}
            parameters={parametersQuery.data ?? []}
            canEdit={canEdit}
            canContribute={canContribute}
            onCloseRequest={() => setCloseConfirmOpen(true)}
            closing={closeMutation.isPending}
            closeResult={currentCloseResult}
            creatingNext={createRoundMutation.isPending}
            onCreateNext={() => createRoundMutation.mutate()}
            onChanged={() => {
              queryClient.invalidateQueries({ queryKey: ['expert-round', detail.id] })
              queryClient.invalidateQueries({ queryKey: ['classification', classificationId, 'parameters'] })
              onChanged()
            }}
          />
        )
      ) : null}

      <ConfirmDialog
        open={closeConfirmOpen}
        onOpenChange={setCloseConfirmOpen}
        title="Закрыть тур экспертной оценки?"
        description="После закрытия тура изменить оценки экспертов нельзя. Будут рассчитаны W, χ², p и принято решение."
        confirmLabel="Закрыть тур"
        onConfirm={() => {
          if (selectedRound) closeMutation.mutate(selectedRound.id)
        }}
      />
    </div>
  )
}

interface RoundScreenProps {
  projectId: number
  classificationId: number
  detail: ExpertRoundDetail
  parameters: Parameter[]
  canEdit: boolean
  canContribute: boolean
  closing: boolean
  closeResult: ExpertRoundCloseResult | null
  creatingNext: boolean
  onCloseRequest: () => void
  onCreateNext: () => void
  onChanged: () => void
}

function RoundScreen({
  detail,
  parameters,
  canContribute,
  closing,
  closeResult,
  creatingNext,
  onCloseRequest,
  onCreateNext,
  onChanged,
}: RoundScreenProps) {
  const [expertName, setExpertName] = useState('')
  const [scores, setScores] = useState<Record<string, number | ''>>({})
  const [comments, setComments] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const isOpen = detail.status === 'open'

  useEffect(() => {
    setFormError(null)
  }, [expertName])

  const loadExpert = (name: string) => {
    setExpertName(name)
    const existing = detail.experts.find((item) => item.expert_name === name)
    const nextScores: Record<string, number | ''> = {}
    const nextComments: Record<string, string> = {}
    for (const parameter of detail.parameters) {
      nextScores[parameter.code] = ''
      nextComments[parameter.code] = ''
    }
    if (existing) {
      for (const score of existing.scores) {
        nextScores[score.parameter_code] = score.score
        nextComments[score.parameter_code] = score.comment ?? ''
      }
    }
    setScores(nextScores)
    setComments(nextComments)
    setFormError(null)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const orderedScores = detail.parameters.map((parameter) => ({
        parameter_code: parameter.code,
        score: Number(scores[parameter.code]),
        comment: (comments[parameter.code] ?? '').trim() || null,
      }))
      return api.post<unknown>(`/expert-rounds/${detail.id}/scores`, {
        expert_name: expertName.trim(),
        scores: orderedScores,
      })
    },
    onSuccess: () => {
      toast.success(`Анкета эксперта «${expertName.trim()}» сохранена`)
      onChanged()
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить анкету эксперта'
      setFormError(message)
      toast.error(message)
    },
  })

  const handleSave = () => {
    if (!expertName.trim()) {
      setFormError('Укажите имя эксперта')
      return
    }
    const missing = detail.parameters.filter(
      (parameter) => scores[parameter.code] === undefined || scores[parameter.code] === '',
    )
    if (missing.length > 0) {
      setFormError('Оцените все параметры по шкале 1–5')
      return
    }
    setFormError(null)
    saveMutation.mutate()
  }

  const resultParameters = useMemo<ExpertRoundParameterResult[]>(() => {
    if (closeResult) return closeResult.parameters
    const completed = detail.experts.filter((expert) => expert.completed)
    const significance = new Map(
      parameters.map((parameter) => [parameter.code, parameter.is_significant]),
    )
    return detail.parameters.map((parameter) => {
      if (completed.length === 0) {
        return {
          code: parameter.code,
          name: parameter.name,
          mean_score: null,
          is_significant: significance.get(parameter.code) ?? false,
        }
      }
      const total = completed.reduce((sum, expert) => {
        const found = expert.scores.find((score) => score.parameter_code === parameter.code)
        return sum + (found?.score ?? 0)
      }, 0)
      return {
        code: parameter.code,
        name: parameter.name,
        mean_score: Number((total / completed.length).toFixed(4)),
        is_significant: significance.get(parameter.code) ?? false,
      }
    })
  }, [closeResult, detail.experts, detail.parameters, parameters])

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Тур {detail.round_number}</CardTitle>
              <CardDescription>
                Параметров к оценке: {detail.progress.parameters_total}. Заполнено анкет экспертов:{' '}
                {detail.progress.experts_completed} из {detail.progress.experts_total} (требуется не
                менее {detail.progress.experts_min}).
              </CardDescription>
            </div>
            {isOpen && canContribute ? (
              <Button type="button" variant="outline" onClick={onCloseRequest} disabled={closing}>
                {closing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Закрыть тур
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {detail.experts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Оценки ещё не внесены. Введите имя эксперта и заполните анкету формы 1.6.
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-sm font-medium">Эксперты, внесшие оценки</p>
              <div className="flex flex-wrap gap-2">
                {detail.experts.map((expert) => (
                  <Button
                    key={expert.expert_name}
                    type="button"
                    size="sm"
                    variant={expertName === expert.expert_name ? 'default' : 'outline'}
                    onClick={() => loadExpert(expert.expert_name)}
                    aria-label={`Выбрать эксперта ${expert.expert_name}`}
                  >
                    {expert.completed ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    {expert.expert_name}
                    <span className="text-xs opacity-75">
                      {expert.completed ? 'заполнена' : 'не заполнена'}
                    </span>
                  </Button>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {isOpen ? (
        canContribute ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardList className="h-4 w-4" />
                Анкета эксперта (форма 1.6)
              </CardTitle>
              <CardDescription>
                Выберите существующего эксперта или введите имя нового. Каждый параметр оценивается от
                1 (слабое влияние) до 5 (сильное влияние).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {formError ? (
                <Alert variant="destructive">
                  <AlertTitle>Проверьте анкету</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}
              <div className="max-w-sm space-y-2">
                <label htmlFor="expert-name" className="text-sm font-medium">
                  Имя эксперта
                </label>
                <Input
                  id="expert-name"
                  value={expertName}
                  onChange={(event) => loadExpert(event.target.value)}
                  placeholder="Например, Иванов И.И."
                  list="expert-names"
                  maxLength={255}
                />
                <datalist id="expert-names">
                  {detail.experts.map((expert) => (
                    <option key={expert.expert_name} value={expert.expert_name} />
                  ))}
                </datalist>
              </div>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[820px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Идентификатор параметра</th>
                      <th className="px-3 py-2 font-medium">Название</th>
                      <th className="px-3 py-2 font-medium">Оценка влияния на сложность функций (1–5)</th>
                      <th className="px-3 py-2 font-medium">Комментарий</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.parameters.map((parameter) => (
                      <tr key={parameter.code} className="border-b last:border-0">
                        <td className="px-3 py-2 font-mono">{parameter.code}</td>
                        <td className="px-3 py-2">{parameter.name}</td>
                        <td className="px-3 py-2">
                          <Select
                            aria-label={`Оценка параметра ${parameter.code}`}
                            value={scores[parameter.code] ?? ''}
                            onChange={(event) =>
                              setScores((previous) => ({
                                ...previous,
                                [parameter.code]:
                                  event.target.value === '' ? '' : Number(event.target.value),
                              }))
                            }
                          >
                            <option value="">– выберите оценку –</option>
                            {[1, 2, 3, 4, 5].map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="min-w-[220px] px-3 py-2">
                          <Input
                            aria-label={`Комментарий к параметру ${parameter.code}`}
                            value={comments[parameter.code] ?? ''}
                            onChange={(event) =>
                              setComments((previous) => ({
                                ...previous,
                                [parameter.code]: event.target.value,
                              }))
                            }
                            placeholder="Необязательно"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end">
                <Button type="button" onClick={handleSave} disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Сохранить анкету эксперта
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Alert>
            <AlertTitle>Только просмотр</AlertTitle>
            <AlertDescription>
              Заполнять анкеты и закрывать тур могут владелец, руководитель, аналитик, эксперт и
              рецензент.
            </AlertDescription>
          </Alert>
        )
      ) : null}

      {!isOpen ? (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base">Результат тура {detail.round_number}</CardTitle>
                <CardDescription>
                  Протокол формы 1.7: m = {detail.m}, n = {detail.n}, W ={' '}
                  {formatNumber(detail.kendall_w, 3)}, χ² = {formatNumber(detail.chi_square, 3)}, p ={' '}
                  {formatNumber(detail.p_value, 4)}.
                </CardDescription>
              </div>
              {detail.decision ? (
                <Badge variant={detail.decision === 'accepted' ? 'default' : 'secondary'}>
                  {DECISION_LABELS[detail.decision]}
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {detail.decision === 'repeat' ? (
              <Alert>
                <AlertTitle>Требуется повторный тур по всем параметрам</AlertTitle>
                <AlertDescription className="space-y-3">
                  <p>
                    Согласованность экспертов недостаточна: W = {formatNumber(detail.kendall_w, 3)}, p ={' '}
                    {formatNumber(detail.p_value, 4)}. Покажите экспертам средние оценки и разброс,
                    затем проведите повторный тур. Оценки параметров не изменены.
                  </p>
                  <Button type="button" size="sm" onClick={onCreateNext} disabled={creatingNext}>
                    {creatingNext ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    Создать следующий тур
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[680px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Идентификатор параметра</th>
                      <th className="px-3 py-2 font-medium">Название</th>
                      <th className="px-3 py-2 font-medium">Средняя оценка</th>
                      <th className="px-3 py-2 font-medium">Значимый параметр</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultParameters.map((item) => (
                      <tr key={item.code} className="border-b last:border-0">
                        <td className="px-3 py-2 font-mono">{item.code}</td>
                        <td className="px-3 py-2">{item.name}</td>
                        <td className="px-3 py-2">{formatNumber(item.mean_score, 2)}</td>
                        <td className="px-3 py-2">
                          {item.is_significant ? (
                            <Badge>Значимый</Badge>
                          ) : (
                            <Badge variant="outline">Незначимый</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
