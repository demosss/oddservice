import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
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
  Stage8MonitorConfig,
  Stage8MonitorGenerateResult,
  Stage8Specification,
  Stage8Statement,
} from '@/types'

import { formatFuzzyInterval, formatNumber, thresholdsWarning } from './stage8'

interface MonitorTabProps {
  projectId: number
  canEdit: boolean
}

interface MonitorFormState {
  statement_id: string
  parameter_code: string
  source: string
  error_value: string
  frequency_hz: string
  fuzzy_support_low: string
  fuzzy_support_high: string
  fuzzy_core_low: string
  fuzzy_core_high: string
  lambda_out: string
  lambda_in: string
  forecast_horizon_sec: string
  reaction: string
  request_rule: string
  tick_sec: string
  notes: string
}

const EMPTY_FORM: MonitorFormState = {
  statement_id: '',
  parameter_code: '',
  source: '',
  error_value: '0',
  frequency_hz: '',
  fuzzy_support_low: '',
  fuzzy_support_high: '',
  fuzzy_core_low: '',
  fuzzy_core_high: '',
  lambda_out: '',
  lambda_in: '',
  forecast_horizon_sec: '',
  reaction: '',
  request_rule: '',
  tick_sec: '',
  notes: '',
}

function toText(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

function formFromRecord(row: Stage8MonitorConfig | null): MonitorFormState {
  if (!row) return { ...EMPTY_FORM }
  return {
    statement_id: row.statement_id === null ? '' : String(row.statement_id),
    parameter_code: row.parameter_code,
    source: row.source,
    error_value: toText(row.error_value),
    frequency_hz: toText(row.frequency_hz),
    fuzzy_support_low: toText(row.fuzzy_support_low),
    fuzzy_support_high: toText(row.fuzzy_support_high),
    fuzzy_core_low: toText(row.fuzzy_core_low),
    fuzzy_core_high: toText(row.fuzzy_core_high),
    lambda_out: toText(row.lambda_out),
    lambda_in: toText(row.lambda_in),
    forecast_horizon_sec: toText(row.forecast_horizon_sec),
    reaction: row.reaction,
    request_rule: row.request_rule,
    tick_sec: toText(row.tick_sec),
    notes: row.notes,
  }
}

function optionalNumber(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (!text) return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

interface MonitorDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  specId: number
  editing: Stage8MonitorConfig | null
  statements: Stage8Statement[]
  onSaved: () => void
}

export function MonitorDialog({
  open,
  onOpenChange,
  projectId,
  specId,
  editing,
  statements,
  onSaved,
}: MonitorDialogProps) {
  const [form, setForm] = useState<MonitorFormState>(() => formFromRecord(editing))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setForm(formFromRecord(editing))
      setError(null)
    }
  }, [open, editing])

  const update = <K extends keyof MonitorFormState>(key: K, value: MonitorFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const lambdaOut = optionalNumber(form.lambda_out)
  const lambdaIn = optionalNumber(form.lambda_in)
  const warning = thresholdsWarning({ lambda_out: lambdaOut, lambda_in: lambdaIn })

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        statement_id: form.statement_id ? Number(form.statement_id) : null,
        parameter_code: form.parameter_code.trim(),
        source: form.source.trim(),
        error_value: optionalNumber(form.error_value) ?? 0,
        frequency_hz: optionalNumber(form.frequency_hz),
        fuzzy_support_low: optionalNumber(form.fuzzy_support_low),
        fuzzy_support_high: optionalNumber(form.fuzzy_support_high),
        fuzzy_core_low: optionalNumber(form.fuzzy_core_low),
        fuzzy_core_high: optionalNumber(form.fuzzy_core_high),
        lambda_out: lambdaOut,
        lambda_in: lambdaIn,
        forecast_horizon_sec: optionalNumber(form.forecast_horizon_sec),
        reaction: form.reaction.trim(),
        request_rule: form.request_rule.trim(),
        tick_sec: optionalNumber(form.tick_sec),
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage8MonitorConfig>(`/projects/${projectId}/stage8/monitor/${editing.id}`, payload)
      }
      return api.post<Stage8MonitorConfig>(
        `/projects/${projectId}/stage8/monitor?spec_id=${specId}`,
        payload,
      )
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success('Конфигурация монитора сохранена')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить запись монитора'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Изменение записи монитора' : 'Новая запись монитора'}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Утверждение спецификации" htmlFor="monitor-statement" className="sm:col-span-2">
            <Select
              id="monitor-statement"
              value={form.statement_id}
              onChange={(event) => update('statement_id', event.target.value)}
            >
              <option value="">Без привязки (пороги задаются вручную)</option>
              {statements.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.code} – {item.kind_label}
                  {item.mode ? ` (${item.mode})` : ''}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Контролируемый параметр" htmlFor="monitor-parameter" required>
            <Input
              id="monitor-parameter"
              value={form.parameter_code}
              onChange={(event) => update('parameter_code', event.target.value)}
              placeholder="C1.visibility_m"
            />
          </FormField>
          <FormField label="Источник и паспорт" htmlFor="monitor-source">
            <Input
              id="monitor-source"
              value={form.source}
              onChange={(event) => update('source', event.target.value)}
              placeholder="Датчик видимости, паспорт"
            />
          </FormField>
          <FormField label="Погрешность σ" htmlFor="monitor-error">
            <Input
              id="monitor-error"
              value={form.error_value}
              onChange={(event) => update('error_value', event.target.value)}
            />
          </FormField>
          <FormField label="Частота, Гц" htmlFor="monitor-frequency">
            <Input
              id="monitor-frequency"
              value={form.frequency_hz}
              onChange={(event) => update('frequency_hz', event.target.value)}
            />
          </FormField>
          <FormField label="Носитель от" htmlFor="monitor-support-low">
            <Input
              id="monitor-support-low"
              value={form.fuzzy_support_low}
              onChange={(event) => update('fuzzy_support_low', event.target.value)}
            />
          </FormField>
          <FormField label="Носитель до" htmlFor="monitor-support-high">
            <Input
              id="monitor-support-high"
              value={form.fuzzy_support_high}
              onChange={(event) => update('fuzzy_support_high', event.target.value)}
            />
          </FormField>
          <FormField label="Ядро от" htmlFor="monitor-core-low">
            <Input
              id="monitor-core-low"
              value={form.fuzzy_core_low}
              onChange={(event) => update('fuzzy_core_low', event.target.value)}
            />
          </FormField>
          <FormField label="Ядро до" htmlFor="monitor-core-high">
            <Input
              id="monitor-core-high"
              value={form.fuzzy_core_high}
              onChange={(event) => update('fuzzy_core_high', event.target.value)}
            />
          </FormField>
          <FormField label="λ_out" htmlFor="monitor-lambda-out" hint="При привязке к утверждению рассчитывается заново">
            <Input
              id="monitor-lambda-out"
              value={form.lambda_out}
              onChange={(event) => update('lambda_out', event.target.value)}
            />
          </FormField>
          <FormField label="λ_in" htmlFor="monitor-lambda-in" hint="Требуется λ_out < λ_in">
            <Input
              id="monitor-lambda-in"
              value={form.lambda_in}
              onChange={(event) => update('lambda_in', event.target.value)}
            />
          </FormField>
          <FormField label="Горизонт прогноза, с" htmlFor="monitor-horizon">
            <Input
              id="monitor-horizon"
              value={form.forecast_horizon_sec}
              onChange={(event) => update('forecast_horizon_sec', event.target.value)}
            />
          </FormField>
          <FormField label="Такт монитора, с" htmlFor="monitor-tick">
            <Input
              id="monitor-tick"
              value={form.tick_sec}
              onChange={(event) => update('tick_sec', event.target.value)}
            />
          </FormField>
          <FormField label="Реакция при выходе" htmlFor="monitor-reaction" className="sm:col-span-2">
            <Textarea
              id="monitor-reaction"
              value={form.reaction}
              onChange={(event) => update('reaction', event.target.value)}
              rows={2}
            />
          </FormField>
          <FormField label="Правило запроса" htmlFor="monitor-request" className="sm:col-span-2">
            <Textarea
              id="monitor-request"
              value={form.request_rule}
              onChange={(event) => update('request_rule', event.target.value)}
              rows={2}
            />
          </FormField>
          <FormField label="Примечание" htmlFor="monitor-notes" className="sm:col-span-2">
            <Textarea
              id="monitor-notes"
              value={form.notes}
              onChange={(event) => update('notes', event.target.value)}
              rows={2}
            />
          </FormField>
        </div>
        {warning ? (
          <Alert variant="destructive" data-testid="monitor-threshold-warning">
            <AlertTitle>Недопустимые пороги</AlertTitle>
            <AlertDescription>{warning}</AlertDescription>
          </Alert>
        ) : null}
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Ошибка сохранения</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button type="button" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Сохранить запись
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function MonitorTab({ projectId, canEdit }: MonitorTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage8MonitorConfig | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage8MonitorConfig | null>(null)

  const specQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'specification'],
    queryFn: () => api.get<Stage8Specification | null>(`/projects/${projectId}/stage8/specification`),
  })
  const specification = specQuery.data ?? null
  const specId = specification?.id

  const monitorQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'monitor', specId],
    queryFn: () =>
      api.get<Stage8MonitorConfig[]>(`/projects/${projectId}/stage8/specification/${specId}/monitor`),
    enabled: Boolean(specId),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
  }

  const generateMutation = useMutation({
    mutationFn: () =>
      api.post<Stage8MonitorGenerateResult>(
        `/projects/${projectId}/stage8/specification/${specId}/monitor/generate`,
      ),
    onSuccess: (result) => {
      invalidate()
      if (result.created.length > 0) {
        toast.success(`Создано записей монитора: ${result.created.length}`)
      } else if (result.warnings.length > 0) {
        toast.warning(result.warnings[0])
      } else {
        toast.info('Записи монитора по утверждениям стратегии IV уже созданы')
      }
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сформировать монитор')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage8/monitor/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Запись монитора удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить запись')
    },
  })

  const statements = useMemo(() => specification?.statements ?? [], [specification?.statements])
  const rows = useMemo(() => monitorQuery.data ?? [], [monitorQuery.data])
  const warnings = useMemo(
    () =>
      rows
        .map((row) => {
          const text = thresholdsWarning(row)
          return text ? `${row.statement_code ?? row.parameter_code}: ${text}` : null
        })
        .filter((value): value is string => value !== null),
    [rows],
  )

  const openDialog = (row: Stage8MonitorConfig | null) => {
    setEditing(row)
    setDialogOpen(true)
  }

  const columns: DataTableColumn<Stage8MonitorConfig>[] = [
    {
      key: 'statement',
      header: 'Утверждение',
      render: (row) => (
        <span className="font-mono">{row.statement_code ?? '–'}</span>
      ),
      sortValue: (row) => row.statement_code ?? '',
    },
    {
      key: 'parameter',
      header: 'Атрибут, источник',
      render: (row) => (
        <div>
          <div className="font-mono text-xs">{row.parameter_code}</div>
          <div className="text-xs text-muted-foreground">{row.source || '–'}</div>
        </div>
      ),
      sortValue: (row) => row.parameter_code,
    },
    {
      key: 'error',
      header: 'Погрешность',
      render: (row) => formatNumber(row.error_value),
      sortValue: (row) => row.error_value,
    },
    {
      key: 'frequency',
      header: 'Частота',
      render: (row) => (row.frequency_hz === null ? '–' : `${formatNumber(row.frequency_hz)} Гц`),
      sortValue: (row) => row.frequency_hz,
    },
    {
      key: 'fuzzy',
      header: 'Нечёткий интервал',
      render: (row) => <span className="text-xs">{formatFuzzyInterval(row)}</span>,
    },
    {
      key: 'lambda_out',
      header: 'λ_out',
      render: (row) => formatNumber(row.lambda_out),
      sortValue: (row) => row.lambda_out,
    },
    {
      key: 'lambda_in',
      header: 'λ_in',
      render: (row) => (
        <span className={row.lambda_out !== null && row.lambda_in !== null && row.lambda_out >= row.lambda_in ? 'font-medium text-destructive' : undefined}>
          {formatNumber(row.lambda_in)}
        </span>
      ),
      sortValue: (row) => row.lambda_in,
    },
    {
      key: 'horizon',
      header: 'Горизонт прогноза',
      render: (row) =>
        row.forecast_horizon_sec === null ? '–' : `${formatNumber(row.forecast_horizon_sec)} с`,
      sortValue: (row) => row.forecast_horizon_sec,
    },
    {
      key: 'reaction',
      header: 'Реакция при выходе',
      render: (row) => <span className="text-xs">{row.reaction || '–'}</span>,
    },
    {
      key: 'request_rule',
      header: 'Правило запроса',
      render: (row) => <span className="text-xs">{row.request_rule || '–'}</span>,
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => openDialog(row)}>
            <Pencil className="h-3.5 w-3.5" />
            Изменить
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setDeleteTarget(row)}>
            <Trash2 className="h-3.5 w-3.5" />
            Удалить
          </Button>
        </div>
      ),
    })
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Монитор ОЭП (шаг 8.4, форма 8.4)</CardTitle>
            <CardDescription>
              Контролируемые параметры утверждений стратегии IV, степень принадлежности μ, пороги
              выхода λ_out и возврата λ_in, ВВО и правило запроса. Требуется λ_out &lt; λ_in.
            </CardDescription>
          </div>
          {canEdit && specification ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => generateMutation.mutate()}
                disabled={generateMutation.isPending}
              >
                {generateMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Wand2 className="h-4 w-4" />
                )}
                Сформировать из спецификации
              </Button>
              <Button type="button" onClick={() => openDialog(null)}>
                <Plus className="h-4 w-4" />
                Добавить запись
              </Button>
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {specQuery.isLoading || monitorQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : !specification ? (
          <Alert>
            <AlertTitle>Спецификация не создана</AlertTitle>
            <AlertDescription>
              Создайте черновик на вкладке «Спецификация», чтобы настроить монитор ОЭП.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {warnings.length > 0 ? (
              <Alert variant="destructive" data-testid="monitor-warning">
                <AlertTitle>Пороги монитора требуют исправления</AlertTitle>
                <AlertDescription>
                  <ul className="list-inside list-disc space-y-0.5">
                    {warnings.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            <DataTable
              data={rows}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по параметрам и утверждениям…"
              searchValue={(row) =>
                [row.statement_code, row.parameter_code, row.source, row.reaction, row.request_rule].join(' ')
              }
              emptyTitle="Записи монитора не заданы"
              emptyDescription="Нажмите «Сформировать из спецификации» или добавьте запись вручную."
              minWidthClassName="min-w-[1300px]"
            />
          </>
        )}
      </CardContent>

      {specification ? (
        <MonitorDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          projectId={projectId}
          specId={specification.id}
          editing={editing}
          statements={statements}
          onSaved={invalidate}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Удалить запись монитора?"
        description={
          deleteTarget
            ? `Запись по параметру ${deleteTarget.parameter_code} будет удалена.`
            : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </Card>
  )
}
