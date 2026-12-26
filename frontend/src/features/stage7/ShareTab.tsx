import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lightbulb, Loader2, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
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
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import type {
  Stage7ExpansionMeasure,
  Stage7ExpansionSuggestion,
  Stage7OaShare,
} from '@/types'

import { OaShareCard } from './OaShareCard'
import {
  ADDRESSEE_LABELS,
  ADDRESSEE_OPTIONS,
  K_STAR_LABELS,
  K_STAR_OPTIONS,
  MEASURE_STATUS_LABELS,
  MEASURE_STATUS_OPTIONS,
  formatPercent,
  formatWhole,
} from './stage7'

interface ShareTabProps {
  projectId: number
  canEdit: boolean
}

interface MeasureForm {
  condition_key: string
  section_label: string
  k_star: string
  measure: string
  expected_effect: string
  addressee: string
  status: string
  notes: string
}

const EMPTY_FORM: MeasureForm = {
  condition_key: '',
  section_label: '',
  k_star: '',
  measure: '',
  expected_effect: '',
  addressee: '5',
  status: 'proposed',
  notes: '',
}

interface ShareRow {
  key: string
  share: Stage7OaShare
  measure: Stage7ExpansionMeasure | null
}

export function ShareTab({ projectId, canEdit }: ShareTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage7ExpansionMeasure | null>(null)
  const [form, setForm] = useState<MeasureForm>(EMPTY_FORM)
  const [errors, setErrors] = useState<string[]>([])
  const [suggestCondition, setSuggestCondition] = useState('')
  const [suggestions, setSuggestions] = useState<Stage7ExpansionSuggestion[]>([])
  const [deleteTarget, setDeleteTarget] = useState<Stage7ExpansionMeasure | null>(null)

  const sharesQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'oa-share'],
    queryFn: () => api.get<Stage7OaShare[]>(`/projects/${projectId}/stage7/oa-share`),
  })
  const measuresQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'expansion-measures'],
    queryFn: () =>
      api.get<Stage7ExpansionMeasure[]>(`/projects/${projectId}/stage7/expansion-measures`),
  })
  const shares = useMemo(() => sharesQuery.data ?? [], [sharesQuery.data])
  const measures = useMemo(() => measuresQuery.data ?? [], [measuresQuery.data])
  const conditionKeys = shares.map((item) => item.condition_key)
  const activeCondition = conditionKeys.includes(suggestCondition)
    ? suggestCondition
    : (conditionKeys[0] ?? '')

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }
  const errorText = (error: unknown, fallback: string) =>
    error instanceof ApiError ? error.message : fallback

  const computeMutation = useMutation({
    mutationFn: () => api.post<Stage7OaShare[]>(`/projects/${projectId}/stage7/oa-share/compute`, {}),
    onSuccess: () => {
      invalidate()
      toast.success('Доли ОА пересчитаны')
    },
    onError: (error) => toast.error(errorText(error, 'Не удалось пересчитать доли ОА')),
  })

  const suggestMutation = useMutation({
    mutationFn: (condition: string) =>
      api.get<Stage7ExpansionSuggestion[]>(
        `/projects/${projectId}/stage7/expansion-measures/suggest?condition_key=${encodeURIComponent(condition)}`,
      ),
    onSuccess: (result) => {
      setSuggestions(result)
      if (result.length === 0) toast.info('Участков без ОА нет')
    },
    onError: (error) => toast.error(errorText(error, 'Не удалось подобрать меры')),
  })

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage7ExpansionMeasure>(
            `/projects/${projectId}/stage7/expansion-measures/${editing.id}`,
            body,
          )
        : api.post<Stage7ExpansionMeasure>(`/projects/${projectId}/stage7/expansion-measures`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Мера обновлена' : 'Мера добавлена')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = errorText(error, 'Не удалось сохранить меру')
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      api.delete(`/projects/${projectId}/stage7/expansion-measures/${id}`),
    onSuccess: () => {
      invalidate()
      setDeleteTarget(null)
      toast.success('Мера удалена')
    },
    onError: (error) => toast.error(errorText(error, 'Не удалось удалить меру')),
  })

  const openCreate = (preset?: Partial<MeasureForm>) => {
    setEditing(null)
    setForm({ ...EMPTY_FORM, condition_key: activeCondition, ...preset })
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage7ExpansionMeasure) => {
    setEditing(record)
    setForm({
      condition_key: record.condition_key,
      section_label: record.section_label,
      k_star: record.k_star,
      measure: record.measure,
      expected_effect: record.expected_effect,
      addressee: record.addressee,
      status: record.status,
      notes: record.notes,
    })
    setErrors([])
    setDialogOpen(true)
  }

  const applySuggestion = (item: Stage7ExpansionSuggestion) => {
    openCreate({
      condition_key: item.condition_key,
      section_label: item.section_label,
      k_star: item.k_star,
      measure: item.measure,
      expected_effect: item.expected_effect,
      addressee: item.addressee,
    })
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const problems: string[] = []
    if (!form.condition_key) problems.push('Выберите расчётное условие')
    if (!form.measure.trim()) problems.push('Опишите меру расширения ОЭП')
    if (!form.expected_effect.trim()) problems.push('Укажите ожидаемый эффект меры')
    if (!form.addressee) problems.push('Укажите адресата меры')
    if (problems.length > 0) {
      setErrors(problems)
      return
    }
    saveMutation.mutate({
      ...form,
      section_label: form.section_label.trim(),
      measure: form.measure.trim(),
      expected_effect: form.expected_effect.trim(),
      notes: form.notes.trim(),
    })
  }

  const patch = (changes: Partial<MeasureForm>) => setForm((current) => ({ ...current, ...changes }))

  const formRows: ShareRow[] = shares.flatMap((share): ShareRow[] => {
    const own = measures.filter((item) => item.condition_key === share.condition_key)
    if (own.length === 0) return [{ key: `${share.condition_key}-none`, share, measure: null }]
    return own.map((measure) => ({ key: `${share.condition_key}-${measure.id}`, share, measure }))
  })

  const shareColumns: DataTableColumn<ShareRow>[] = [
    { key: 'condition', header: 'Расчётное условие', render: (row) => row.share.condition_key },
    {
      key: 'rho_time',
      header: 'ρ_ОА по времени',
      render: (row) => (row.share.has_map ? formatPercent(row.share.rho_time) : '–'),
    },
    {
      key: 'rho_length',
      header: 'ρ_ОА по длине',
      render: (row) => (row.share.has_map ? formatPercent(row.share.rho_length) : '–'),
    },
    {
      key: 'target',
      header: 'ρ*',
      render: (row) => (row.share.target_defined ? formatPercent(row.share.target_rho) : '–'),
    },
    {
      key: 'section',
      header: 'Участок без ОА',
      render: (row) => row.measure?.section_label || '–',
    },
    {
      key: 'k_star',
      header: 'Определяющий критерий',
      render: (row) => (row.measure?.k_star ? K_STAR_LABELS[row.measure.k_star] : '–'),
    },
    { key: 'measure', header: 'Мера расширения ОЭП', render: (row) => row.measure?.measure || '–' },
    {
      key: 'effect',
      header: 'Ожидаемый эффект, адресат',
      render: (row) =>
        row.measure
          ? `${row.measure.expected_effect}. Адресат: ${ADDRESSEE_LABELS[row.measure.addressee] ?? row.measure.addressee}`
          : '–',
    },
  ]

  const measureColumns: DataTableColumn<Stage7ExpansionMeasure>[] = [
    { key: 'condition', header: 'Условие', render: (row) => row.condition_key, sortValue: (row) => row.condition_key },
    { key: 'section', header: 'Участок', render: (row) => row.section_label || '–' },
    {
      key: 'k_star',
      header: 'k*',
      render: (row) => (row.k_star ? K_STAR_LABELS[row.k_star] : '–'),
      sortValue: (row) => row.k_star,
    },
    { key: 'measure', header: 'Мера', render: (row) => row.measure },
    { key: 'effect', header: 'Ожидаемый эффект', render: (row) => row.expected_effect },
    {
      key: 'addressee',
      header: 'Адресат',
      render: (row) => ADDRESSEE_LABELS[row.addressee] ?? row.addressee,
      sortValue: (row) => row.addressee,
    },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => (
        <Badge variant={row.status === 'accepted' ? 'default' : row.status === 'rejected' ? 'outline' : 'secondary'}>
          {MEASURE_STATUS_LABELS[row.status] ?? row.status}
        </Badge>
      ),
      sortValue: (row) => row.status,
    },
  ]
  if (canEdit) {
    measureColumns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => openEdit(row)}>
            Изменить
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setDeleteTarget(row)}>
            Удалить
          </Button>
        </div>
      ),
    })
  }

  if (sharesQuery.isLoading || measuresQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const unmet = shares.filter((item) => item.has_map && item.target_defined && !item.meets_target)

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Доля ОА и меры расширения ОЭП (форма 7.8)</h2>
        <p className="text-sm text-muted-foreground">
          ρ_ОА = время в ОА / ходовое время. Основная метрика – по времени, доля по длине
          дополнительная. При недостижении цели ρ* подбираются меры по определяющему критерию k*,
          затем повторяется этап 5, при необходимости этапы 4 и 3. Непринятые меры тоже
          фиксируются с эффектом.
        </p>
      </div>

      <div className="space-y-3">
        {shares.map((share) => (
          <OaShareCard key={share.condition_key} share={share} />
        ))}
        {shares.length === 0 ? (
          <p className="text-sm text-muted-foreground">Расчётные условия не заданы.</p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canEdit || computeMutation.isPending}
          onClick={() => computeMutation.mutate()}
        >
          {computeMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Пересчитать доли ОА
        </Button>
      </div>

      {unmet.length > 0 ? (
        <Alert variant="destructive" data-testid="share-unmet-warning">
          <AlertDescription>
            Цель по доле ОА не достигнута для условий: {unmet.map((item) => item.condition_key).join(', ')}.
            Для утверждения этапа зафиксируйте меры расширения ОЭП.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Подбор мер для участков без ОА</CardTitle>
          <CardDescription>
            Система находит участки карты без ОА, определяющий критерий k* ближайших границ и
            предлагает направление меры. Подсказку можно принять в диалоге и дополнить.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <FormField label="Расчётное условие" htmlFor="share-condition">
              <Select
                id="share-condition"
                value={activeCondition}
                onChange={(event) => {
                  setSuggestCondition(event.target.value)
                  setSuggestions([])
                }}
              >
                {conditionKeys.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </Select>
            </FormField>
            <Button
              type="button"
              variant="outline"
              disabled={!activeCondition || suggestMutation.isPending}
              onClick={() => suggestMutation.mutate(activeCondition)}
            >
              {suggestMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Lightbulb className="h-4 w-4" />
              )}
              Предложить меры
            </Button>
          </div>
          {suggestions.length > 0 ? (
            <ul className="space-y-2" data-testid="measure-suggestions">
              {suggestions.map((item) => (
                <li key={`${item.start}-${item.end}`} className="rounded-md border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{item.section_label}</p>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant="secondary">Режим: {item.modes.join(', ')}</Badge>
                      <Badge variant="secondary">
                        k*: {item.k_star ? K_STAR_LABELS[item.k_star] : 'не определён'}
                      </Badge>
                      <Badge variant="outline">Доля длины: {formatPercent(item.length_share)}</Badge>
                    </div>
                  </div>
                  <p className="mt-1">{item.measure}</p>
                  <p className="text-muted-foreground">{item.expected_effect}</p>
                  <p className="text-muted-foreground">
                    Длина участка: {formatWhole(item.length)}. Фазы: {item.phase_codes.join(', ')}.
                    Адресат: {item.addressee_label}.
                  </p>
                  {canEdit ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      onClick={() => applySuggestion(item)}
                    >
                      <Plus className="h-4 w-4" />
                      Оформить меру
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Доля ОА и меры по условиям (форма 7.8)</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            data={formRows}
            columns={shareColumns}
            getRowKey={(row) => row.key}
            emptyTitle="Расчётные условия не заданы"
            minWidthClassName="min-w-[1100px]"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Меры расширения ОЭП</CardTitle>
          <CardDescription>
            Для каждой меры указывается ожидаемый эффект и адресат: этап 3, 4 или 5, регулятор
            через этап 10 либо внешний адресат.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={measures}
            columns={measureColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по мерам…"
            searchValue={(row) =>
              [row.condition_key, row.section_label, row.measure, row.expected_effect].join(' ')
            }
            emptyTitle="Меры расширения ОЭП не заданы"
            emptyDescription="Подберите меры для участков без ОА или добавьте их вручную."
            minWidthClassName="min-w-[1000px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={() => openCreate()}>
                  <Plus className="h-4 w-4" />
                  Добавить меру
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Изменение меры расширения ОЭП' : 'Новая мера расширения ОЭП'}</DialogTitle>
            <DialogDescription>
              Форма 7.8. Укажите участок, определяющий критерий, меру, ожидаемый эффект и адресата.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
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
              <FormField label="Расчётное условие" htmlFor="measure-condition" required>
                <Select
                  id="measure-condition"
                  value={form.condition_key}
                  onChange={(event) => patch({ condition_key: event.target.value })}
                >
                  {conditionKeys.map((key) => (
                    <option key={key} value={key}>
                      {key}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Определяющий критерий k*" htmlFor="measure-kstar">
                <Select
                  id="measure-kstar"
                  value={form.k_star}
                  onChange={(event) => patch({ k_star: event.target.value })}
                >
                  <option value="">– не определён –</option>
                  {K_STAR_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {K_STAR_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Участок без ОА" htmlFor="measure-section">
              <Input
                id="measure-section"
                value={form.section_label}
                onChange={(event) => patch({ section_label: event.target.value })}
              />
            </FormField>
            <FormField label="Мера расширения ОЭП" htmlFor="measure-text" required>
              <Textarea
                id="measure-text"
                rows={3}
                value={form.measure}
                onChange={(event) => patch({ measure: event.target.value })}
              />
            </FormField>
            <FormField label="Ожидаемый эффект" htmlFor="measure-effect" required>
              <Textarea
                id="measure-effect"
                rows={2}
                value={form.expected_effect}
                onChange={(event) => patch({ expected_effect: event.target.value })}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Адресат" htmlFor="measure-addressee" required>
                <Select
                  id="measure-addressee"
                  value={form.addressee}
                  onChange={(event) => patch({ addressee: event.target.value })}
                >
                  {ADDRESSEE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {ADDRESSEE_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Статус" htmlFor="measure-status">
                <Select
                  id="measure-status"
                  value={form.status}
                  onChange={(event) => patch({ status: event.target.value })}
                >
                  {MEASURE_STATUS_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {MEASURE_STATUS_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Примечание" htmlFor="measure-notes">
              <Textarea
                id="measure-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => patch({ notes: event.target.value })}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saveMutation.isPending}
              >
                Отмена
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Сохранить меру
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить меру расширения ОЭП?"
        description={deleteTarget ? deleteTarget.measure : ''}
        confirmLabel="Удалить"
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await deleteMutation.mutateAsync(deleteTarget.id)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
