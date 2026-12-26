import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Save } from 'lucide-react'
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
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage7TmrMeasurement, Stage7TmrModel } from '@/types'

import {
  NOTIFICATION_OPTIONS,
  buildTmrSubstitution,
  formatNumber,
  formatWhole,
  parseOptionalNumber,
} from './stage7'

interface TmrTabProps {
  projectId: number
  canEdit: boolean
}

interface ModelForm {
  beta0: string
  beta1: string
  beta2: string
  beta3: string
  sigma: string
  q: string
}

interface MeasurementForm {
  n_vehicles: string
  notification_type: string
  parallel_task: boolean
  trials: string
  median_sec: string
  empirical_quantile_sec: string
  accepted_mvr_sec: string
  delta_sec: string
  q: string
  notes: string
}

function modelFormFromModel(model: Stage7TmrModel): ModelForm {
  return {
    beta0: String(model.beta0),
    beta1: String(model.beta1),
    beta2: String(model.beta2),
    beta3: String(model.beta3),
    sigma: String(model.sigma),
    q: String(model.q),
  }
}

function emptyMeasurementForm(model?: Stage7TmrModel): MeasurementForm {
  return {
    n_vehicles: '1',
    notification_type: NOTIFICATION_OPTIONS[0],
    parallel_task: false,
    trials: '15',
    median_sec: '',
    empirical_quantile_sec: '',
    accepted_mvr_sec: '',
    delta_sec: model ? String(model.delta_sec) : '',
    q: model ? String(model.q) : '0.95',
    notes: '',
  }
}

function measurementFormFromRecord(record: Stage7TmrMeasurement): MeasurementForm {
  return {
    n_vehicles: record.factors.n_vehicles === null ? '' : String(record.factors.n_vehicles),
    notification_type:
      record.factors.notification_type === null
        ? NOTIFICATION_OPTIONS[0]
        : String(record.factors.notification_type),
    parallel_task: record.x_load === 1,
    trials: String(record.trials),
    median_sec: record.median_sec === null ? '' : String(record.median_sec),
    empirical_quantile_sec:
      record.empirical_quantile_sec === null ? '' : String(record.empirical_quantile_sec),
    accepted_mvr_sec: record.accepted_mvr_sec === null ? '' : String(record.accepted_mvr_sec),
    delta_sec: record.delta_sec === null ? '' : String(record.delta_sec),
    q: String(record.q),
    notes: record.notes,
  }
}

export function TmrTab({ projectId, canEdit }: TmrTabProps) {
  const queryClient = useQueryClient()
  const [modelForm, setModelForm] = useState<ModelForm | null>(null)
  const [modelErrors, setModelErrors] = useState<string[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage7TmrMeasurement | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage7TmrMeasurement | null>(null)
  const [form, setForm] = useState<MeasurementForm>(emptyMeasurementForm)
  const [errors, setErrors] = useState<string[]>([])

  const modelQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'tmr-model'],
    queryFn: () => api.get<Stage7TmrModel>(`/projects/${projectId}/stage7/tmr/model`),
  })
  const tmrQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'tmr'],
    queryFn: () => api.get<Stage7TmrMeasurement[]>(`/projects/${projectId}/stage7/tmr`),
  })

  const model = modelQuery.data
  const records = useMemo(() => tmrQuery.data ?? [], [tmrQuery.data])

  useEffect(() => {
    if (model && modelForm === null) {
      setModelForm(modelFormFromModel(model))
    }
  }, [model, modelForm])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }

  const modelMutation = useMutation({
    mutationFn: (body: Record<string, number>) =>
      api.put<Stage7TmrModel>(`/projects/${projectId}/stage7/tmr/model`, body),
    onSuccess: (updated) => {
      setModelForm(modelFormFromModel(updated))
      setModelErrors([])
      invalidate()
      toast.success('Параметры модели МВР сохранены')
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить модель'
      setModelErrors([message])
      toast.error(message)
    },
  })

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage7TmrMeasurement>(`/projects/${projectId}/stage7/tmr/${editing.id}`, body)
        : api.post<Stage7TmrMeasurement>(`/projects/${projectId}/stage7/tmr`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Замер МВР обновлён' : 'Замер МВР создан')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить замер'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage7/tmr/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Замер МВР удалён')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить замер')
    },
  })

  const submitModel = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!modelForm) return
    const body: Record<string, number> = {}
    const labels: Record<keyof ModelForm, string> = {
      beta0: 'β0',
      beta1: 'β1',
      beta2: 'β2',
      beta3: 'β3',
      sigma: 'σ',
      q: 'q',
    }
    const problems: string[] = []
    for (const key of Object.keys(labels) as (keyof ModelForm)[]) {
      const value = parseOptionalNumber(modelForm[key])
      if (value === null) {
        problems.push(`Поле «${labels[key]}» должно быть числом`)
      } else {
        body[key] = value
      }
    }
    if (problems.length > 0) {
      setModelErrors(problems)
      return
    }
    modelMutation.mutate(body)
  }

  const openCreate = () => {
    setEditing(null)
    setForm(emptyMeasurementForm(model))
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage7TmrMeasurement) => {
    setEditing(record)
    setForm(measurementFormFromRecord(record))
    setErrors([])
    setDialogOpen(true)
  }

  const updateForm = <K extends keyof MeasurementForm>(key: K, value: MeasurementForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submitMeasurement = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nVehicles = parseOptionalNumber(form.n_vehicles)
    if (nVehicles === null || nVehicles < 1) {
      setErrors(['Число транспортных средств N должно быть числом не меньше 1'])
      return
    }
    const trials = parseOptionalNumber(form.trials)
    if (trials === null || trials < 0) {
      setErrors(['Число испытаний должно быть неотрицательным числом'])
      return
    }
    saveMutation.mutate({
      factors: {
        n_vehicles: nVehicles,
        notification_type: form.notification_type,
        parallel_task: form.parallel_task,
      },
      trials: Math.round(trials),
      median_sec: parseOptionalNumber(form.median_sec),
      empirical_quantile_sec: parseOptionalNumber(form.empirical_quantile_sec),
      accepted_mvr_sec: parseOptionalNumber(form.accepted_mvr_sec),
      delta_sec: parseOptionalNumber(form.delta_sec),
      q: parseOptionalNumber(form.q),
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage7TmrMeasurement>[] = [
    {
      key: 'factors',
      header: 'Сочетание факторов (N, оповещение, задача)',
      render: (row) =>
        `N = ${row.factors.n_vehicles ?? '–'}; ${
          row.factors.notification_type ?? '–'
        }; параллельная задача: ${row.x_load === 1 ? 'да' : 'нет'}`,
      sortValue: (row) =>
        `${row.factors.n_vehicles ?? 0} ${row.factors.notification_type ?? ''} ${row.x_load}`,
    },
    {
      key: 'trials',
      header: 'Число испытаний',
      render: (row) => (
        <Badge variant={row.trials >= 15 ? 'secondary' : 'destructive'}>{row.trials}</Badge>
      ),
      sortValue: (row) => row.trials,
    },
    {
      key: 'median',
      header: 'Медиана, с',
      render: (row) => formatNumber(row.median_sec),
      sortValue: (row) => row.median_sec,
    },
    {
      key: 'empirical',
      header: 'Эмпирический квантиль, с',
      render: (row) => formatNumber(row.empirical_quantile_sec),
      sortValue: (row) => row.empirical_quantile_sec,
    },
    {
      key: 'model_mvr',
      header: 'МВР по модели, с',
      render: (row) => (
        <span data-testid={`tmr-model-mvr-${row.id}`}>{formatWhole(row.model_mvr_sec)}</span>
      ),
      sortValue: (row) => row.model_mvr_sec,
    },
    {
      key: 'accepted',
      header: 'Принятое МВР, с',
      render: (row) => formatWhole(row.accepted_mvr_sec),
      sortValue: (row) => row.accepted_mvr_sec,
    },
    {
      key: 'delta',
      header: 'Δ, с',
      render: (row) => formatWhole(row.delta_sec),
      sortValue: (row) => row.delta_sec,
    },
    {
      key: 'comparison',
      header: 'Сравнение с этапом 5',
      render: (row) =>
        row.exceeds_preliminary === null ? (
          '–'
        ) : row.exceeds_preliminary ? (
          <Badge variant="destructive">больше предварительного</Badge>
        ) : (
          <Badge variant="secondary">не больше предварительного</Badge>
        ),
      sortValue: (row) => (row.exceeds_preliminary ? 1 : 0),
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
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

  const latest = records.length > 0 ? records[records.length - 1] : null

  if (modelQuery.isLoading || tmrQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Модель МВР (форма 7.2)</CardTitle>
          <CardDescription>
            ln t = β0 + β1·(N − 1) + β2·x_тип + β3·x_нагр + ε. Тип оповещения: 0 – штатное (только
            визуальное), 1 – с дополнительным сигналом. Параллельная задача: 0 – нет, 1 – есть.
            Квантиль z_q = 1,645 при q = 0,95 и 2,326 при q = 0,99.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {modelForm ? (
            <form onSubmit={submitModel} className="space-y-4" noValidate>
              {modelErrors.length > 0 ? (
                <Alert variant="destructive">
                  <AlertDescription>
                    <ul className="list-inside list-disc space-y-0.5">
                      {modelErrors.map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
                {(
                  [
                    ['beta0', 'β0'],
                    ['beta1', 'β1'],
                    ['beta2', 'β2 (тип оповещения)'],
                    ['beta3', 'β3 (параллельная задача)'],
                    ['sigma', 'σ остатков'],
                    ['q', 'q по умолчанию'],
                  ] as [keyof ModelForm, string][]
                ).map(([key, label]) => (
                  <FormField key={key} label={label} htmlFor={`stage7-model-${key}`}>
                    <Input
                      id={`stage7-model-${key}`}
                      inputMode="decimal"
                      value={modelForm[key]}
                      onChange={(event) =>
                        setModelForm((current) =>
                          current ? { ...current, [key]: event.target.value } : current,
                        )
                      }
                      disabled={!canEdit}
                    />
                  </FormField>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                <span>Предварительное МВР этапа 5: {formatWhole(model?.preliminary_mvr_sec)} с</span>
                <span>Δ по умолчанию: {formatWhole(model?.delta_sec)} с</span>
                <span>t_пер: {formatWhole(model?.t_per_sec)} с</span>
                {canEdit ? (
                  <Button type="submit" size="sm" disabled={modelMutation.isPending}>
                    {modelMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Сохранить модель
                  </Button>
                ) : null}
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>

      {latest && model ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Результат модели МВР</CardTitle>
            <CardDescription>
              Подстановка коэффициентов в модель для последнего замера.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="font-mono text-xs text-muted-foreground">
              ln t = β0 + β1·(N − 1) + β2·x_тип + β3·x_нагр + z_q·σ; МВР = exp(ln t)
            </p>
            <p className="rounded-md bg-muted/60 px-3 py-2 font-mono text-xs" data-testid="tmr-substitution">
              {buildTmrSubstitution(model, latest)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">z_q = {latest.z_q ?? '–'}</Badge>
              <Badge variant="secondary">ln t = {formatNumber(latest.ln_mvr, 4)}</Badge>
              <Badge variant="secondary">
                exp(ln t) = {formatNumber(latest.model_mvr_raw_sec, 2)} с
              </Badge>
              <Badge variant="default" data-testid="tmr-result-model-mvr">
                МВР по модели = {formatWhole(latest.model_mvr_sec)} с
              </Badge>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Замеры экспериментального МВР</CardTitle>
          <CardDescription>
            Не менее 15 повторений в каждом сочетании факторов; округление вверх до 1 с.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={records}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по замерам…"
            searchValue={(row) =>
              [row.factors.n_vehicles, row.factors.notification_type, row.notes].join(' ')
            }
            emptyTitle="Замеры МВР не заданы"
            emptyDescription="Добавьте результаты эксперимента по времени реакции операторов."
            minWidthClassName="min-w-[1200px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить замер
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? 'Редактирование замера МВР' : 'Новый замер МВР'}
            </DialogTitle>
            <DialogDescription>
              Форма 7.2. Укажите сочетание факторов, число испытаний, медиану и эмпирический
              квантиль. МВР по модели рассчитывается сервером.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitMeasurement} className="space-y-4" noValidate>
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
              <FormField label="Число транспортных средств N" htmlFor="stage7-tmr-n" required>
                <Input
                  id="stage7-tmr-n"
                  inputMode="numeric"
                  value={form.n_vehicles}
                  onChange={(event) => updateForm('n_vehicles', event.target.value)}
                />
              </FormField>
              <FormField label="Тип оповещения" htmlFor="stage7-tmr-notification">
                <Select
                  id="stage7-tmr-notification"
                  value={form.notification_type}
                  onChange={(event) => updateForm('notification_type', event.target.value)}
                >
                  {NOTIFICATION_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Число испытаний" htmlFor="stage7-tmr-trials" required>
                <Input
                  id="stage7-tmr-trials"
                  inputMode="numeric"
                  value={form.trials}
                  onChange={(event) => updateForm('trials', event.target.value)}
                />
              </FormField>
              <FormField label="Медиана, с" htmlFor="stage7-tmr-median">
                <Input
                  id="stage7-tmr-median"
                  inputMode="decimal"
                  value={form.median_sec}
                  onChange={(event) => updateForm('median_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Эмпирический квантиль, с" htmlFor="stage7-tmr-empirical">
                <Input
                  id="stage7-tmr-empirical"
                  inputMode="decimal"
                  value={form.empirical_quantile_sec}
                  onChange={(event) => updateForm('empirical_quantile_sec', event.target.value)}
                />
              </FormField>
              <FormField
                label="Принятое МВР, с"
                htmlFor="stage7-tmr-accepted"
                hint="Пусто – округлённый вверх эмпирический квантиль или модель"
              >
                <Input
                  id="stage7-tmr-accepted"
                  inputMode="decimal"
                  value={form.accepted_mvr_sec}
                  onChange={(event) => updateForm('accepted_mvr_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Δ, с" htmlFor="stage7-tmr-delta" hint="Пусто – из настроек проекта">
                <Input
                  id="stage7-tmr-delta"
                  inputMode="decimal"
                  value={form.delta_sec}
                  onChange={(event) => updateForm('delta_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Квантиль q" htmlFor="stage7-tmr-q" hint="0,95 или 0,99 для жёстких границ">
                <Input
                  id="stage7-tmr-q"
                  inputMode="decimal"
                  value={form.q}
                  onChange={(event) => updateForm('q', event.target.value)}
                />
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.parallel_task}
                onChange={(event) => updateForm('parallel_task', event.target.checked)}
              />
              Параллельная задача присутствует
            </label>
            <FormField label="Примечание" htmlFor="stage7-tmr-notes">
              <Textarea
                id="stage7-tmr-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => updateForm('notes', event.target.value)}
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
                Сохранить замер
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
        title="Удалить замер МВР?"
        description={
          deleteTarget
            ? `Замер с N = ${deleteTarget.factors.n_vehicles ?? '–'} будет удалён.`
            : ''
        }
        confirmLabel="Удалить замер"
        onConfirm={async () => {
          if (deleteTarget) {
            try {
              await deleteMutation.mutateAsync(deleteTarget.id)
            } catch {
              // Текст ошибки показывает обработчик onError.
            }
          }
        }}
      />
    </div>
  )
}
