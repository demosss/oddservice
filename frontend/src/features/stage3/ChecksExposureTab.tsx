import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
import type {
  OperationExposure,
  ReviewStatus,
  ReviewType,
  Stage3ApproveResult,
  Stage3Summary,
  StageExpertReview,
  TripPhase,
} from '@/types'

import { CoverageTable } from './CoverageTable'
import { ExposureTable } from './ExposureTable'
import {
  REVIEW_RETURN_STEP_OPTIONS,
  REVIEW_STATUS_LABELS,
  REVIEW_STATUS_OPTIONS,
  REVIEW_TYPE_LABELS,
  REVIEW_TYPE_OPTIONS,
} from './stage3'

interface ChecksExposureTabProps {
  projectId: number
  canEdit: boolean
  canApprove: boolean
  summary: Stage3Summary | undefined
  loading: boolean
}

interface ReviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: StageExpertReview | null
}

function ReviewDialog({ open, onOpenChange, projectId, initial }: ReviewDialogProps) {
  const queryClient = useQueryClient()
  const [expert, setExpert] = useState('')
  const [remark, setRemark] = useState('')
  const [remarkType, setRemarkType] = useState<ReviewType>('other')
  const [action, setAction] = useState('')
  const [returnStep, setReturnStep] = useState('')
  const [status, setStatus] = useState<ReviewStatus>('open')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setExpert(initial.expert)
      setRemark(initial.remark)
      setRemarkType(initial.remark_type)
      setAction(initial.action)
      setReturnStep(initial.return_step)
      setStatus(initial.status)
    } else {
      setExpert('')
      setRemark('')
      setRemarkType('other')
      setAction('')
      setReturnStep('')
      setStatus('open')
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<StageExpertReview>(`/stage3/expert-reviews/${initial.id}`, body)
        : api.post<StageExpertReview>(
            `/projects/${projectId}/stage3/expert-reviews`,
            body,
          ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? 'Замечание эксперта обновлено' : 'Замечание эксперта добавлено')
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить замечание эксперта'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!expert.trim() || !remark.trim()) {
      setErrors(['Укажите эксперта и текст замечания'])
      return
    }
    saveMutation.mutate({
      expert: expert.trim(),
      remark: remark.trim(),
      remark_type: remarkType,
      action: action.trim(),
      return_step: returnStep,
      status,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование замечания № ${initial.id}` : 'Новое замечание эксперта'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.10. Проверка 3.8б: не менее двух независимых экспертов-практиков, не
            участвовавших в разбиении. Пропущенные ситуации блокируют завершение этапа.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertDescription>
                <ul className="list-inside list-disc space-y-0.5">
                  {errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Эксперт" htmlFor="review-expert" required>
              <Input
                id="review-expert"
                value={expert}
                onChange={(event) => setExpert(event.target.value)}
              />
            </FormField>
            <FormField label="Вид замечания" htmlFor="review-type" required>
              <Select
                id="review-type"
                value={remarkType}
                onChange={(event) => setRemarkType(event.target.value as ReviewType)}
              >
                {REVIEW_TYPE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {REVIEW_TYPE_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <FormField label="Замечание" htmlFor="review-remark" required>
            <Textarea
              id="review-remark"
              rows={3}
              value={remark}
              onChange={(event) => setRemark(event.target.value)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Действие" htmlFor="review-action">
              <Textarea
                id="review-action"
                rows={2}
                value={action}
                onChange={(event) => setAction(event.target.value)}
              />
            </FormField>
            <FormField label="Возврат к шагу" htmlFor="review-step">
              <Select
                id="review-step"
                value={returnStep}
                onChange={(event) => setReturnStep(event.target.value)}
              >
                <option value="">– не требуется –</option>
                {REVIEW_RETURN_STEP_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option === 'other' ? 'Иное' : `Шаг ${option}`}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <FormField label="Статус" htmlFor="review-status">
            <Select
              id="review-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as ReviewStatus)}
            >
              {REVIEW_STATUS_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {REVIEW_STATUS_LABELS[option]}
                </option>
              ))}
            </Select>
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saveMutation.isPending}>
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить замечание
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface ExposureDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: OperationExposure | null
  phaseCodes: string[]
}

function ExposureDialog({
  open,
  onOpenChange,
  projectId,
  initial,
  phaseCodes,
}: ExposureDialogProps) {
  const queryClient = useQueryClient()
  const [phaseCode, setPhaseCode] = useState('')
  const [pathShare, setPathShare] = useState('0')
  const [timeShare, setTimeShare] = useState('0')
  const [conditionText, setConditionText] = useState('')
  const [repeatability, setRepeatability] = useState('0')
  const [exposure, setExposure] = useState('')
  const [jointSeries, setJointSeries] = useState(false)
  const [sourcePeriod, setSourcePeriod] = useState('')
  const [uncertainty, setUncertainty] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setPhaseCode(initial.phase_code)
      setPathShare(String(initial.path_share))
      setTimeShare(String(initial.time_share))
      setConditionText(initial.condition_text)
      setRepeatability(String(initial.repeatability))
      setExposure(String(initial.exposure))
      setJointSeries(initial.joint_series)
      setSourcePeriod(initial.source_period)
      setUncertainty(initial.uncertainty)
      setNotes(initial.notes)
    } else {
      setPhaseCode(phaseCodes[0] ?? '')
      setPathShare('0')
      setTimeShare('0')
      setConditionText('')
      setRepeatability('0')
      setExposure('')
      setJointSeries(false)
      setSourcePeriod('')
      setUncertainty('')
      setNotes('')
    }
  }, [open, initial, phaseCodes])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<OperationExposure>(`/stage3/exposure/${initial.id}`, body)
        : api.post<OperationExposure>(`/projects/${projectId}/stage3/exposure`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? 'Запись экспозиции обновлена' : 'Запись экспозиции добавлена')
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить запись экспозиции'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!phaseCode.trim()) {
      setErrors(['Укажите фазу'])
      return
    }
    saveMutation.mutate({
      phase_code: phaseCode.trim(),
      path_share: Number(pathShare) || 0,
      time_share: Number(timeShare) || 0,
      condition_text: conditionText.trim(),
      repeatability: Number(repeatability) || 0,
      exposure: exposure.trim() === '' ? null : Number(exposure),
      joint_series: jointSeries,
      source_period: sourcePeriod.trim(),
      uncertainty: uncertainty.trim(),
      notes: notes.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование записи экспозиции ${initial.phase_code}` : 'Новая запись экспозиции'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.11. Экспозиция ситуации на фазе = доля времени фазы × повторяемость
            сочетания на фазе. Оставьте поле экспозиции пустым для автоматического расчёта.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertDescription>
                <ul className="list-inside list-disc space-y-0.5">
                  {errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Фаза" htmlFor="exposure-phase" required>
              <Input
                id="exposure-phase"
                list="exposure-phase-options"
                value={phaseCode}
                onChange={(event) => setPhaseCode(event.target.value)}
                placeholder="Ф-01"
              />
            </FormField>
            <FormField label="Условие или сочетание условий" htmlFor="exposure-condition">
              <Input
                id="exposure-condition"
                value={conditionText}
                onChange={(event) => setConditionText(event.target.value)}
              />
            </FormField>
            <FormField label="Доля пути" htmlFor="exposure-path" required hint="От 0 до 1.">
              <Input
                id="exposure-path"
                type="number"
                step="any"
                min={0}
                max={1}
                value={pathShare}
                onChange={(event) => setPathShare(event.target.value)}
              />
            </FormField>
            <FormField label="Доля времени" htmlFor="exposure-time" required hint="От 0 до 1.">
              <Input
                id="exposure-time"
                type="number"
                step="any"
                min={0}
                max={1}
                value={timeShare}
                onChange={(event) => setTimeShare(event.target.value)}
              />
            </FormField>
            <FormField label="Повторяемость" htmlFor="exposure-repeatability" required hint="От 0 до 1.">
              <Input
                id="exposure-repeatability"
                type="number"
                step="any"
                min={0}
                max={1}
                value={repeatability}
                onChange={(event) => setRepeatability(event.target.value)}
              />
            </FormField>
            <FormField label="Экспозиция (необязательно)" htmlFor="exposure-value">
              <Input
                id="exposure-value"
                type="number"
                step="any"
                min={0}
                value={exposure}
                onChange={(event) => setExposure(event.target.value)}
              />
            </FormField>
          </div>
          <datalist id="exposure-phase-options">
            {phaseCodes.map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>

          <FormField label="Источник и период наблюдений" htmlFor="exposure-source">
            <Input
              id="exposure-source"
              value={sourcePeriod}
              onChange={(event) => setSourcePeriod(event.target.value)}
              placeholder="Например, 2015–2025, 10 лет"
            />
          </FormField>
          <FormField label="Неопределённость и допущения" htmlFor="exposure-uncertainty">
            <Textarea
              id="exposure-uncertainty"
              rows={2}
              value={uncertainty}
              onChange={(event) => setUncertainty(event.target.value)}
            />
          </FormField>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={jointSeries}
              onChange={(event) => setJointSeries(event.target.checked)}
            />
            Использованы совместные ряды зависимых условий
          </label>
          <FormField label="Примечания" htmlFor="exposure-notes">
            <Textarea
              id="exposure-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saveMutation.isPending}>
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить запись
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ChecksExposureTab({
  projectId,
  canEdit,
  canApprove,
  summary,
  loading,
}: ChecksExposureTabProps) {
  const queryClient = useQueryClient()
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false)
  const [editingReview, setEditingReview] = useState<StageExpertReview | null>(null)
  const [closeTarget, setCloseTarget] = useState<StageExpertReview | null>(null)
  const [closeAction, setCloseAction] = useState('')
  const [exposureDialogOpen, setExposureDialogOpen] = useState(false)
  const [editingExposure, setEditingExposure] = useState<OperationExposure | null>(null)
  const [deleteExposure, setDeleteExposure] = useState<OperationExposure | null>(null)
  const [confirmApprove, setConfirmApprove] = useState(false)

  const reviewsQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'expert-reviews'],
    queryFn: () =>
      api.get<StageExpertReview[]>(`/projects/${projectId}/stage3/expert-reviews`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })

  const reviews = useMemo(() => reviewsQuery.data ?? [], [reviewsQuery.data])
  const phaseCodes = useMemo(
    () => (phasesQuery.data ?? []).map((phase) => phase.code),
    [phasesQuery.data],
  )

  const reviewSaveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.patch<StageExpertReview>(
        `/stage3/expert-reviews/${closeTarget?.id}`,
        body,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success('Замечание эксперта закрыто')
      setCloseTarget(null)
      setCloseAction('')
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось закрыть замечание эксперта',
      )
    },
  })

  const exposureDeleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage3/exposure/${id}`),
    onSuccess: () => {
      setDeleteExposure(null)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success('Запись экспозиции удалена')
    },
    onError: (error) => {
      setDeleteExposure(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить запись экспозиции',
      )
    },
  })

  const approveMutation = useMutation({
    mutationFn: () =>
      api.post<Stage3ApproveResult>(`/projects/${projectId}/stage3/approve`),
    onSuccess: (result) => {
      setConfirmApprove(false)
      toast.success(`Этап 3 утверждён в версии ${result.version ?? '1.0.0'}`)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось утвердить этап 3',
      )
    },
  })

  const refreshExposure = async () => {
    await queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
    toast.success('Экспозиция пересчитана')
  }

  if (loading || !summary) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  const { coverage, exposure, criteria } = summary
  const passedCriteria = criteria.filter((item) => item.passed).length

  const reviewColumns: DataTableColumn<StageExpertReview>[] = [
    {
      key: 'number',
      header: '№',
      render: (row) => row.id,
      sortValue: (row) => row.id,
    },
    {
      key: 'expert',
      header: 'Эксперт',
      render: (row) => row.expert,
      sortValue: (row) => row.expert,
    },
    {
      key: 'remark',
      header: 'Замечание',
      render: (row) => row.remark,
      sortValue: (row) => row.remark,
    },
    {
      key: 'type',
      header: 'Вид замечания',
      render: (row) => row.remark_type_label,
      sortValue: (row) => row.remark_type_label,
    },
    {
      key: 'action',
      header: 'Действие',
      render: (row) => row.action || '–',
      sortValue: (row) => row.action,
    },
    {
      key: 'return_step',
      header: 'Возврат к шагу',
      render: (row) => (row.return_step === 'other' ? 'Иное' : row.return_step || '–'),
      sortValue: (row) => row.return_step,
    },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => (
        <Badge variant={row.status === 'closed' ? 'default' : 'destructive'}>
          {row.status_label}
        </Badge>
      ),
      sortValue: (row) => row.status_label,
    },
  ]
  if (canEdit) {
    reviewColumns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          {row.status !== 'closed' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setCloseTarget(row)
                setCloseAction('')
              }}
            >
              Закрыть
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditingReview(row)
              setReviewDialogOpen(true)
            }}
          >
            Изменить
          </Button>
        </div>
      ),
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Проверки, экспозиция и утверждение этапа 3</h2>
        <p className="text-sm text-muted-foreground">
          Покрытие и однозначность отображения графа в фазы (форма 3.9), экспертная проверка
          полноты (форма 3.10) и экспозиция условий (форма 3.11).
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            Проверка покрытия и однозначности (форма 3.9, проверка 3.8а)
          </CardTitle>
          <CardDescription>
            Каждый элемент графа попадает ровно в одну фазу своего типа. Неоднозначные элементы
            разрешаются приоритетом более ограничивающей фазы, затем разделением параметров.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="secondary">Всего элементов: {coverage.total}</Badge>
            <Badge variant={coverage.covered === coverage.total && coverage.total > 0 ? 'default' : 'muted'}>
              Покрыто: {coverage.covered}
            </Badge>
            <Badge variant={coverage.not_covered > 0 ? 'destructive' : 'muted'}>
              Не покрыто: {coverage.not_covered}
            </Badge>
            <Badge variant={coverage.ambiguous > 0 ? 'destructive' : 'muted'}>
              Неоднозначно: {coverage.ambiguous}
            </Badge>
          </div>
          <CoverageTable elements={coverage.elements} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            Экспертная проверка полноты (форма 3.10, проверка 3.8б)
          </CardTitle>
          <CardDescription>
            Не менее {summary.metrics.experts_min} независимых экспертов-практиков, не
            участвовавших в разбиении. Пропущенные ситуации блокируют завершение этапа.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="secondary">
              Экспертов: {summary.metrics.experts_count} из {summary.metrics.experts_min}
            </Badge>
            <Badge variant={summary.metrics.open_reviews_count > 0 ? 'destructive' : 'default'}>
              Открытых замечаний: {summary.metrics.open_reviews_count}
            </Badge>
          </div>
          <DataTable
            data={reviews}
            columns={reviewColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по замечаниям…"
            searchValue={(row) =>
              [row.expert, row.remark, row.remark_type_label, row.action, row.status_label].join(' ')
            }
            emptyTitle="Экспертные замечания не занесены"
            emptyDescription="Проверка 3.8б проводится не менее чем двумя независимыми экспертами."
            minWidthClassName="min-w-[1000px]"
            toolbar={
              canEdit ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditingReview(null)
                    setReviewDialogOpen(true)
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Добавить замечание
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Экспозиция условий (форма 3.11)</CardTitle>
          <CardDescription>
            Экспозиция ситуации на фазе = доля времени фазы × повторяемость сочетания. Суммы
            долей пути и времени по фазам равны 1 с допуском {summary.exposure.tolerance}.
            Ряды внешних факторов – не менее 10 лет; более короткий ряд допустим с отметкой
            неопределённости.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refreshExposure}
            >
              <RefreshCw className="h-4 w-4" />
              Пересчитать экспозицию
            </Button>
            {canEdit ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingExposure(null)
                  setExposureDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Добавить запись
              </Button>
            ) : null}
          </div>
          {exposure.warnings.length > 0 ? (
            <Alert variant="destructive">
              <AlertDescription>
                <ul className="list-inside list-disc space-y-0.5">
                  {exposure.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : (
            <p className="flex items-center gap-2 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Суммы долей пути и времени равны 1.
            </p>
          )}
          <ExposureTable
            records={exposure.records}
            canEdit={canEdit}
            onEdit={(record) => {
              setEditingExposure(record)
              setExposureDialogOpen(true)
            }}
            onDelete={(record) => setDeleteExposure(record)}
          />
        </CardContent>
      </Card>

      <CriteriaPanel
        criteria={criteria}
        canApprove={canApprove}
        approved={summary.approved}
        approvedAt={summary.progress.approved_at}
        approving={approveMutation.isPending}
        onApprove={() => setConfirmApprove(true)}
        title="Критерии завершения этапа 3"
        description={`Выполнено критериев: ${passedCriteria} из ${criteria.length}. Этап утверждается только после выполнения всех критериев К1–К9.`}
        approveLabel="Утвердить этап 3 (версия 1.0.0)"
        approvedLabel="Этап 3 утверждён"
        pendingNote="Утверждение фиксирует результаты этапа 3 в версии 1.0.0 и открывает переход к этапу 4."
        forbiddenNote="Утверждать этап могут владелец и руководитель проекта."
      />

      <ReviewDialog
        open={reviewDialogOpen}
        onOpenChange={setReviewDialogOpen}
        projectId={projectId}
        initial={editingReview}
      />
      <ExposureDialog
        open={exposureDialogOpen}
        onOpenChange={setExposureDialogOpen}
        projectId={projectId}
        initial={editingExposure}
        phaseCodes={phaseCodes}
      />

      <Dialog
        open={closeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCloseTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Закрыть замечание эксперта?</DialogTitle>
            <DialogDescription>
              {closeTarget
                ? `${closeTarget.expert}: ${closeTarget.remark}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <FormField label="Выполненное действие" htmlFor="close-review-action">
            <Textarea
              id="close-review-action"
              rows={3}
              value={closeAction}
              onChange={(event) => setCloseAction(event.target.value)}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCloseTarget(null)}>
              Отмена
            </Button>
            <Button
              type="button"
              disabled={reviewSaveMutation.isPending}
              onClick={() =>
                reviewSaveMutation.mutate({ status: 'closed', action: closeAction.trim() })
              }
            >
              {reviewSaveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Закрыть замечание
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteExposure !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteExposure(null)
        }}
        title="Удалить запись экспозиции?"
        description={
          deleteExposure
            ? `Запись фазы ${deleteExposure.phase_code} будет удалена.`
            : ''
        }
        confirmLabel="Удалить запись"
        onConfirm={async () => {
          if (!deleteExposure) return
          try {
            await exposureDeleteMutation.mutateAsync(deleteExposure.id)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />

      <ConfirmDialog
        open={confirmApprove}
        onOpenChange={setConfirmApprove}
        title="Утвердить этап 3?"
        description="Результаты этапа 3 будут зафиксированы в версии 1.0.0. Утверждение откроет переход к этапу 4."
        confirmLabel="Утвердить этап 3 (версия 1.0.0)"
        onConfirm={async () => {
          try {
            await approveMutation.mutateAsync()
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
