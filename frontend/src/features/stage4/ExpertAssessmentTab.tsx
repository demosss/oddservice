import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ClipboardList, Loader2, Plus, RefreshCw, Save, XCircle } from 'lucide-react'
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
  FunctionParameter,
  Stage4Function,
} from '@/types'

import { formatNumber } from './stage4'

const DECISION_LABELS = {
  accepted: 'Принято',
  repeat: 'Повторный тур',
} as const

interface ExpertAssessmentTabProps {
  projectId: number
  canEdit: boolean
  canContribute: boolean
}

export function ExpertAssessmentTab({ projectId, canEdit, canContribute }: ExpertAssessmentTabProps) {
  const queryClient = useQueryClient()
  const [selectedFunctionId, setSelectedFunctionId] = useState<number | null>(null)
  const [selectedRoundId, setSelectedRoundId] = useState<number | null>(null)
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)
  const [closeResult, setCloseResult] = useState<{
    roundId: number
    result: ExpertRoundCloseResult
  } | null>(null)

  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })
  const functions = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])
  const selectedFunction =
    functions.find((item) => item.id === selectedFunctionId) ?? functions[0] ?? null

  const parametersQuery = useQuery({
    queryKey: ['stage4', 'function', selectedFunction?.id, 'parameters'],
    queryFn: () =>
      api.get<FunctionParameter[]>(`/stage4/functions/${selectedFunction?.id}/parameters`),
    enabled: selectedFunction !== null,
  })
  const roundsQuery = useQuery({
    queryKey: ['stage4', 'function', selectedFunction?.id, 'expert-rounds'],
    queryFn: () =>
      api.get<ExpertRound[]>(`/stage4/functions/${selectedFunction?.id}/expert-rounds`),
    enabled: selectedFunction !== null,
  })
  const rounds = useMemo(() => roundsQuery.data ?? [], [roundsQuery.data])
  const selectedRound =
    rounds.find((item) => item.id === selectedRoundId) ?? rounds[0] ?? null
  const detailQuery = useQuery({
    queryKey: ['stage4', 'expert-round', selectedRound?.id],
    queryFn: () => api.get<ExpertRoundDetail>(`/stage4/expert-rounds/${selectedRound?.id}`),
    enabled: selectedRound !== null,
  })

  const invalidateAssessment = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
    if (selectedFunction) {
      queryClient.invalidateQueries({
        queryKey: ['stage4', 'function', selectedFunction.id],
      })
    }
  }

  const createRoundMutation = useMutation({
    mutationFn: () =>
      api.post<ExpertRound>(`/stage4/functions/${selectedFunction?.id}/expert-rounds`),
    onSuccess: (created) => {
      setSelectedRoundId(created.id)
      setCloseResult(null)
      toast.success(`Создан тур экспертной оценки № ${created.round_number}`)
      invalidateAssessment()
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось создать тур')
    },
  })

  const closeMutation = useMutation({
    mutationFn: (roundId: number) =>
      api.post<ExpertRoundCloseResult>(`/stage4/expert-rounds/${roundId}/close`),
    onSuccess: (result, roundId) => {
      setCloseConfirmOpen(false)
      setCloseResult({ roundId, result })
      toast.success(
        result.decision === 'accepted'
          ? 'Тур принят: согласованность подтверждена'
          : 'Требуется повторный тур',
      )
      queryClient.invalidateQueries({ queryKey: ['stage4', 'expert-round', roundId] })
      invalidateAssessment()
    },
    onError: (error) => {
      setCloseConfirmOpen(false)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось закрыть тур')
    },
  })

  if (functionsQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }
  if (functionsQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить функции</AlertTitle>
        <AlertDescription>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => functionsQuery.refetch()}>
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (!selectedFunction) {
    return (
      <Alert>
        <AlertTitle>Сначала определите функции</AlertTitle>
        <AlertDescription>
          Экспертная оценка проводится после создания реестра функций на вкладке «Функции».
        </AlertDescription>
      </Alert>
    )
  }

  const currentCloseResult =
    selectedRound && closeResult?.roundId === selectedRound.id ? closeResult.result : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Экспертная оценка значимости параметров</h2>
          <p className="text-sm text-muted-foreground">
            Каждая функция имеет собственный набор применимых параметров, туры и результаты оценки.
          </p>
        </div>
        <Select
          aria-label="Функция для экспертной оценки"
          value={selectedFunction.id}
          onChange={(event) => {
            setSelectedFunctionId(Number(event.target.value))
            setSelectedRoundId(null)
            setCloseResult(null)
          }}
          className="w-full max-w-xl"
        >
          {functions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.code} — {item.name}
            </option>
          ))}
        </Select>
      </div>

      <FunctionParametersCard
        key={selectedFunction.id}
        function={selectedFunction}
        parameters={parametersQuery.data ?? []}
        loading={parametersQuery.isLoading}
        canEdit={canEdit}
        onChanged={invalidateAssessment}
      />

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Протокол туров функции {selectedFunction.code}</CardTitle>
              <CardDescription>
                Для закрытия тура нужны полные анкеты не менее пяти экспертов. Тур принимается при
                W ≥ 0,5 и p &lt; 0,05.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => createRoundMutation.mutate()}
              disabled={!canEdit || createRoundMutation.isPending}
            >
              {createRoundMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Новый тур
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {rounds.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Выберите не менее пяти применимых параметров и создайте первый тур для этой функции.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[850px] text-sm">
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
                  {rounds.map((round) => (
                    <tr key={round.id} className="border-b last:border-0">
                      <td className="px-3 py-2 font-medium">Тур {round.round_number}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {formatDateTime(round.closed_at ?? round.created_at)}
                      </td>
                      <td className="px-3 py-2">{round.m}</td>
                      <td className="px-3 py-2">{round.n}</td>
                      <td className="px-3 py-2">{formatNumber(round.kendall_w)}</td>
                      <td className="px-3 py-2">{formatNumber(round.chi_square)}</td>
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
                          onClick={() => {
                            setSelectedRoundId(round.id)
                            setCloseResult(null)
                          }}
                        >
                          Открыть
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedRound ? (
        detailQuery.isLoading ? (
          <Skeleton className="h-72 w-full" />
        ) : detailQuery.isError || !detailQuery.data ? (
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
            key={detailQuery.data.id}
            detail={detailQuery.data}
            parameters={parametersQuery.data ?? []}
            canContribute={canContribute}
            closing={closeMutation.isPending}
            closeResult={currentCloseResult}
            creatingNext={createRoundMutation.isPending}
            onCloseRequest={() => setCloseConfirmOpen(true)}
            onCreateNext={() => createRoundMutation.mutate()}
            onChanged={() => {
              queryClient.invalidateQueries({ queryKey: ['stage4', 'expert-round', detailQuery.data.id] })
              invalidateAssessment()
            }}
          />
        )
      ) : null}

      <ConfirmDialog
        open={closeConfirmOpen}
        onOpenChange={setCloseConfirmOpen}
        title="Закрыть тур экспертной оценки?"
        description="После закрытия изменить оценки нельзя. Результат будет сохранён только для выбранной функции."
        confirmLabel="Закрыть тур"
        onConfirm={() => {
          if (selectedRound) closeMutation.mutate(selectedRound.id)
        }}
      />
    </div>
  )
}

interface FunctionParametersCardProps {
  function: Stage4Function
  parameters: FunctionParameter[]
  loading: boolean
  canEdit: boolean
  onChanged: () => void
}

function FunctionParametersCard({
  function: selectedFunction,
  parameters,
  loading,
  canEdit,
  onChanged,
}: FunctionParametersCardProps) {
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [initialized, setInitialized] = useState(false)

  useEffect(() => {
    if (!loading && !initialized) {
      setSelectedCodes(parameters.filter((item) => item.applicable).map((item) => item.code))
      setInitialized(true)
    }
  }, [initialized, loading, parameters])

  const saveMutation = useMutation({
    mutationFn: () =>
      api.put<FunctionParameter[]>(`/stage4/functions/${selectedFunction.id}/parameters`, {
        parameter_codes: selectedCodes,
      }),
    onSuccess: () => {
      toast.success('Применимые параметры функции сохранены')
      onChanged()
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить параметры')
    },
  })

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Применимые параметры и результат оценки</CardTitle>
            <CardDescription>
              Отметьте параметры, влияющие на выполнение функции {selectedFunction.code}. Изменение
              состава после тура потребует нового принятого тура.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => saveMutation.mutate()}
            disabled={!canEdit || saveMutation.isPending}
          >
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Сохранить состав
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : parameters.length === 0 ? (
          <p className="text-sm text-muted-foreground">В активной классификации нет параметров УД 1 и УД 2.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Применим</th>
                  <th className="px-3 py-2 font-medium">Идентификатор</th>
                  <th className="px-3 py-2 font-medium">Название</th>
                  <th className="px-3 py-2 font-medium">Средняя оценка</th>
                  <th className="px-3 py-2 font-medium">Значимость для функции</th>
                </tr>
              </thead>
              <tbody>
                {parameters.map((parameter) => (
                  <tr key={parameter.code} className="border-b last:border-0">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Применимость параметра ${parameter.code}`}
                        checked={selectedCodes.includes(parameter.code)}
                        disabled={!canEdit}
                        onChange={(event) =>
                          setSelectedCodes((previous) =>
                            event.target.checked
                              ? [...previous, parameter.code]
                              : previous.filter((code) => code !== parameter.code),
                          )
                        }
                        className="h-4 w-4"
                      />
                    </td>
                    <td className="px-3 py-2 font-mono">{parameter.code}</td>
                    <td className="px-3 py-2">{parameter.name}</td>
                    <td className="px-3 py-2">{formatNumber(parameter.mean_score, 2)}</td>
                    <td className="px-3 py-2">
                      {parameter.mean_score === null ? (
                        <span className="text-muted-foreground">Не оценён</span>
                      ) : parameter.is_significant ? (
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
  )
}

interface RoundScreenProps {
  detail: ExpertRoundDetail
  parameters: FunctionParameter[]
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
    mutationFn: () =>
      api.post<unknown>(`/stage4/expert-rounds/${detail.id}/scores`, {
        expert_name: expertName.trim(),
        scores: detail.parameters.map((parameter) => ({
          parameter_code: parameter.code,
          score: Number(scores[parameter.code]),
          comment: (comments[parameter.code] ?? '').trim() || null,
        })),
      }),
    onSuccess: () => {
      toast.success(`Анкета эксперта «${expertName.trim()}» сохранена`)
      onChanged()
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить анкету'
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
    const significance = new Map(parameters.map((parameter) => [parameter.code, parameter]))
    return detail.parameters.map((parameter) => {
      const saved = significance.get(parameter.code)
      const total = completed.reduce((sum, expert) => {
        const found = expert.scores.find((score) => score.parameter_code === parameter.code)
        return sum + (found?.score ?? 0)
      }, 0)
      return {
        code: parameter.code,
        name: parameter.name,
        mean_score:
          saved?.mean_score ?? (completed.length ? Number((total / completed.length).toFixed(4)) : null),
        is_significant: saved?.is_significant ?? false,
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
                Параметров: {detail.progress.parameters_total}. Полных анкет:{' '}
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
            <p className="text-sm text-muted-foreground">Введите имя эксперта и заполните анкету.</p>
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
                  >
                    {expert.completed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                    {expert.expert_name}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {isOpen && canContribute ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardList className="h-4 w-4" />
              Анкета эксперта
            </CardTitle>
            <CardDescription>
              Оцените влияние каждого параметра на сложность выбранной функции: от 1 (слабое) до 5
              (сильное).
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
              <label htmlFor="stage4-expert-name" className="text-sm font-medium">
                Имя эксперта
              </label>
              <Input
                id="stage4-expert-name"
                value={expertName}
                onChange={(event) => loadExpert(event.target.value)}
                placeholder="Например, Иванов И.И."
                list="stage4-expert-names"
                maxLength={255}
              />
              <datalist id="stage4-expert-names">
                {detail.experts.map((expert) => (
                  <option key={expert.expert_name} value={expert.expert_name} />
                ))}
              </datalist>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Идентификатор</th>
                    <th className="px-3 py-2 font-medium">Название</th>
                    <th className="px-3 py-2 font-medium">Влияние на функцию (1–5)</th>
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
                              [parameter.code]: event.target.value === '' ? '' : Number(event.target.value),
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
      ) : null}

      {!isOpen ? (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base">Результат тура {detail.round_number}</CardTitle>
                <CardDescription>
                  m = {detail.m}, n = {detail.n}, W = {formatNumber(detail.kendall_w)}, χ² ={' '}
                  {formatNumber(detail.chi_square)}, p = {formatNumber(detail.p_value, 4)}.
                </CardDescription>
              </div>
              {detail.decision ? (
                <Badge variant={detail.decision === 'accepted' ? 'default' : 'secondary'}>
                  {DECISION_LABELS[detail.decision]}
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {detail.decision === 'repeat' ? (
              <Alert>
                <AlertTitle>Требуется повторный тур</AlertTitle>
                <AlertDescription className="space-y-3">
                  <p>Согласованность экспертов недостаточна. Прежние результаты значимости сохранены.</p>
                  <Button type="button" size="sm" onClick={onCreateNext} disabled={creatingNext}>
                    {creatingNext ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    Создать следующий тур
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[680px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Идентификатор</th>
                      <th className="px-3 py-2 font-medium">Название</th>
                      <th className="px-3 py-2 font-medium">Средняя оценка</th>
                      <th className="px-3 py-2 font-medium">Значимость для функции</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultParameters.map((item) => (
                      <tr key={item.code} className="border-b last:border-0">
                        <td className="px-3 py-2 font-mono">{item.code}</td>
                        <td className="px-3 py-2">{item.name}</td>
                        <td className="px-3 py-2">{formatNumber(item.mean_score, 2)}</td>
                        <td className="px-3 py-2">
                          {item.is_significant ? <Badge>Значимый</Badge> : <Badge variant="outline">Незначимый</Badge>}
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
