import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calculator, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type {
  Stage10StatControl,
  Stage10StatControlCompute,
  Stage10SupervisionAction,
} from '@/types'

import {
  RACI_ROLE_KEYS,
  RACI_ROLE_LABELS,
  RACI_VALUE_OPTIONS,
  formatNumber,
  raciValid,
} from './stage10'

interface ActionFormState {
  action: string
  roles: Record<string, string>
  notes: string
}

function formFromAction(record: Stage10SupervisionAction | null): ActionFormState {
  return {
    action: record?.action ?? '',
    roles: { ...(record?.roles ?? {}) },
    notes: record?.notes ?? '',
  }
}

interface StatFormState {
  specification_version: string
  period_label: string
  lambda0: string
  t_period: string
  x_actual: string
  k_value: string
  h_value: string
  notes: string
}

const EMPTY_STAT: StatFormState = {
  specification_version: '',
  period_label: '',
  lambda0: '2',
  t_period: '1',
  x_actual: '0',
  k_value: '',
  h_value: '',
  notes: '',
}

function statPayload(form: StatFormState) {
  return {
    specification_version: form.specification_version.trim(),
    period_label: form.period_label.trim(),
    lambda0: Number(form.lambda0 || 0),
    t_period: Number(form.t_period || 1),
    x_actual: Number(form.x_actual || 0),
    k_value: form.k_value.trim() === '' ? null : Number(form.k_value),
    h_value: form.h_value.trim() === '' ? null : Number(form.h_value),
    notes: form.notes.trim(),
  }
}

export function SupervisionTab({ projectId, canEdit }: { projectId: number; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const [actionDialogOpen, setActionDialogOpen] = useState(false)
  const [editingAction, setEditingAction] = useState<Stage10SupervisionAction | null>(null)
  const [deletingAction, setDeletingAction] = useState<Stage10SupervisionAction | null>(null)
  const [actionForm, setActionForm] = useState<ActionFormState>(() => formFromAction(null))
  const [actionError, setActionError] = useState<string | null>(null)

  const [statForm, setStatForm] = useState<StatFormState>(EMPTY_STAT)
  const [statError, setStatError] = useState<string | null>(null)
  const [preview, setPreview] = useState<Stage10StatControlCompute | null>(null)

  const actionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'supervision-actions'],
    queryFn: () => api.get<Stage10SupervisionAction[]>(`/projects/${projectId}/stage10/supervision-actions`),
  })
  const periodsQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'stat-control'],
    queryFn: () => api.get<Stage10StatControl[]>(`/projects/${projectId}/stage10/stat-control`),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage10'] })
  }

  const openCreateAction = () => {
    setEditingAction(null)
    setActionForm(formFromAction(null))
    setActionError(null)
    setActionDialogOpen(true)
  }

  const openEditAction = (record: Stage10SupervisionAction) => {
    setEditingAction(record)
    setActionForm(formFromAction(record))
    setActionError(null)
    setActionDialogOpen(true)
  }

  const saveActionMutation = useMutation({
    mutationFn: () => {
      const payload = {
        action: actionForm.action.trim(),
        roles: Object.fromEntries(
          Object.entries(actionForm.roles).filter(([, value]) => value.trim() !== ''),
        ),
        notes: actionForm.notes.trim(),
      }
      if (editingAction) {
        return api.patch<Stage10SupervisionAction>(
          `/projects/${projectId}/stage10/supervision-actions/${editingAction.id}`,
          payload,
        )
      }
      return api.post<Stage10SupervisionAction>(`/projects/${projectId}/stage10/supervision-actions`, payload)
    },
    onSuccess: () => {
      invalidate()
      setActionDialogOpen(false)
      toast.success(editingAction ? 'Действие обновлено' : 'Действие добавлено')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить действие'
      setActionError(message)
      toast.error(message)
    },
  })

  const deleteActionMutation = useMutation({
    mutationFn: (record: Stage10SupervisionAction) =>
      api.delete(`/projects/${projectId}/stage10/supervision-actions/${record.id}`),
    onSuccess: () => {
      invalidate()
      setDeletingAction(null)
      toast.success('Действие удалено')
    },
    onError: (cause) => {
      setDeletingAction(null)
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось удалить действие')
    },
  })

  const computeMutation = useMutation({
    mutationFn: () => api.post<Stage10StatControlCompute>(`/projects/${projectId}/stage10/stat-control/compute`, statPayload(statForm)),
    onSuccess: (result) => {
      setPreview(result)
      setStatError(null)
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось выполнить расчёт'
      setStatError(message)
      toast.error(message)
    },
  })

  const createPeriodMutation = useMutation({
    mutationFn: () => api.post<Stage10StatControl>(`/projects/${projectId}/stage10/stat-control`, statPayload(statForm)),
    onSuccess: (record) => {
      invalidate()
      setPreview({
        expected: record.expected,
        ucl: record.ucl,
        cusum_c: record.cusum_c,
        k_value: record.k_value,
        h_value: record.h_value,
        signal: record.signal,
      })
      setStatError(null)
      toast.success('Период статистического контроля сохранён')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить период'
      setStatError(message)
      toast.error(message)
    },
  })

  const deletePeriodMutation = useMutation({
    mutationFn: (record: Stage10StatControl) =>
      api.delete(`/projects/${projectId}/stage10/stat-control/${record.id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Период удалён')
    },
    onError: (cause) => {
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось удалить период')
    },
  })

  const actionColumns = useMemo<DataTableColumn<Stage10SupervisionAction>[]>(() => {
    const base: DataTableColumn<Stage10SupervisionAction>[] = [
      { key: 'action', header: 'Действие', render: (row) => row.action, sortValue: (row) => row.action },
      ...RACI_ROLE_KEYS.map((roleKey) => ({
        key: roleKey,
        header: RACI_ROLE_LABELS[roleKey],
        render: (row: Stage10SupervisionAction) => (
          <span className="font-mono">{(row.roles[roleKey] ?? '–').toUpperCase()}</span>
        ),
        sortValue: (row: Stage10SupervisionAction) => row.roles[roleKey] ?? '',
      })),
      {
        key: 'valid',
        header: 'Проверка RACI',
        render: (row) =>
          row.valid && raciValid(row.roles) ? (
            <Badge className="bg-emerald-100 text-emerald-800">Один A, есть R</Badge>
          ) : (
            <Badge variant="destructive">Нарушение</Badge>
          ),
        sortValue: (row) => (row.valid ? 1 : 0),
      },
    ]
    if (!canEdit) return base
    base.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label={`Редактировать действие ${row.action}`} onClick={() => openEditAction(row)}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" aria-label={`Удалить действие ${row.action}`} onClick={() => setDeletingAction(row)}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    })
    return base
  }, [canEdit])

  const periodColumns: DataTableColumn<Stage10StatControl>[] = [
      { key: 'label', header: 'Период', render: (row) => row.period_label || `#${row.id}`, sortValue: (row) => row.period_label },
      { key: 'spec', header: 'Версия спецификации', render: (row) => row.specification_version || '–' },
      { key: 'lambda', header: 'λ0', render: (row) => formatNumber(row.lambda0, 4) },
      { key: 't', header: 'T', render: (row) => formatNumber(row.t_period, 3) },
      { key: 'x', header: 'x', render: (row) => formatNumber(row.x_actual, 3) },
      { key: 'expected', header: 'E[x]', render: (row) => formatNumber(row.expected, 3) },
      { key: 'ucl', header: 'UCL', render: (row) => formatNumber(row.ucl, 3) },
      { key: 'cusum', header: 'C⁺', render: (row) => formatNumber(row.cusum_c, 3) },
      {
        key: 'signal',
        header: 'Сигнал',
        render: (row) =>
          row.signal ? <Badge variant="destructive">Сигнал</Badge> : <Badge variant="secondary">Нет сигнала</Badge>,
        sortValue: (row) => (row.signal ? 1 : 0),
      },
      {
        key: 'actions',
        header: '',
        render: (row) =>
          canEdit ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Удалить период ${row.id}`}
              onClick={() => deletePeriodMutation.mutate(row)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          ) : (
            '–'
          ),
      },
  ]

  if (actionsQuery.isLoading || periodsQuery.isLoading) return <Skeleton className="h-64 w-full" />
  if (actionsQuery.isError || periodsQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить модель надзора</AlertTitle>
        <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
      </Alert>
    )
  }

  const updateAction = (key: keyof ActionFormState, value: string | Record<string, string>) => {
    setActionForm((current) => ({ ...current, [key]: value }))
  }

  const updateStat = (key: keyof StatFormState, value: string) => {
    setStatForm((current) => ({ ...current, [key]: value }))
    setPreview(null)
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Модель надзора RACI (форма 10.7)</CardTitle>
            <CardDescription>
              Для каждого действия ровно один A и хотя бы один R. Оператор центра управления отвечает за соблюдение ОЭП
              в рейсе, но не за её изменение.
            </CardDescription>
          </div>
          {canEdit ? (
            <Button onClick={openCreateAction}>
              <Plus className="mr-1.5 h-4 w-4" />
              Добавить действие
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          <DataTable
            data={actionsQuery.data ?? []}
            columns={actionColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по действиям…"
            searchValue={(row) => row.action}
            emptyTitle="Модель надзора не задана"
            emptyDescription="Добавьте действия RACI: техническая проверка, одобрение, соблюдение ОЭП, регистрация, контроль, изменения."
            minWidthClassName="min-w-[1000px]"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Статистический контроль</CardTitle>
          <CardDescription>
            E[x] = λ0 · T. UCL = λ0 · T + 3 · sqrt(λ0 · T). CUSUM: C⁺ = max(0, C⁺пред + x − E[x] − k), сигнал при C⁺ &gt; h.
            Период по умолчанию – месяц наработки.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Обозначение периода" htmlFor="stat-label">
              <Input id="stat-label" value={statForm.period_label} onChange={(event) => updateStat('period_label', event.target.value)} />
            </FormField>
            <FormField label="Версия спецификации" htmlFor="stat-spec">
              <Input
                id="stat-spec"
                value={statForm.specification_version}
                onChange={(event) => updateStat('specification_version', event.target.value)}
              />
            </FormField>
            <FormField label="λ0 – расчётная частота" htmlFor="stat-lambda" required>
              <Input
                id="stat-lambda"
                type="number"
                step="0.01"
                min={0}
                value={statForm.lambda0}
                onChange={(event) => updateStat('lambda0', event.target.value)}
              />
            </FormField>
            <FormField label="T – наработка периода" htmlFor="stat-t" required>
              <Input
                id="stat-t"
                type="number"
                step="0.01"
                min={0.01}
                value={statForm.t_period}
                onChange={(event) => updateStat('t_period', event.target.value)}
              />
            </FormField>
            <FormField label="x – фактические события" htmlFor="stat-x" required>
              <Input
                id="stat-x"
                type="number"
                step="0.01"
                min={0}
                value={statForm.x_actual}
                onChange={(event) => updateStat('x_actual', event.target.value)}
              />
            </FormField>
            <FormField label="k – допуск CUSUM" htmlFor="stat-k" hint="Пусто – sqrt(E[x]) / 2">
              <Input
                id="stat-k"
                type="number"
                step="0.01"
                value={statForm.k_value}
                onChange={(event) => updateStat('k_value', event.target.value)}
              />
            </FormField>
            <FormField label="h – порог сигнала" htmlFor="stat-h">
              <Input
                id="stat-h"
                type="number"
                step="0.01"
                value={statForm.h_value}
                onChange={(event) => updateStat('h_value', event.target.value)}
              />
            </FormField>
            <FormField label="Примечания" htmlFor="stat-notes">
              <Input id="stat-notes" value={statForm.notes} onChange={(event) => updateStat('notes', event.target.value)} />
            </FormField>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => computeMutation.mutate()} disabled={computeMutation.isPending}>
              <Calculator className="mr-1.5 h-4 w-4" />
              {computeMutation.isPending ? 'Расчёт…' : 'Рассчитать'}
            </Button>
            {canEdit ? (
              <Button onClick={() => createPeriodMutation.mutate()} disabled={createPeriodMutation.isPending}>
                {createPeriodMutation.isPending ? 'Сохранение…' : 'Сохранить период'}
              </Button>
            ) : null}
          </div>
          {preview ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="stat-preview">
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">E[x]</p>
                <p className="text-lg font-semibold">{formatNumber(preview.expected, 3)}</p>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">UCL</p>
                <p className="text-lg font-semibold">{formatNumber(preview.ucl, 3)}</p>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">C⁺</p>
                <p className="text-lg font-semibold">{formatNumber(preview.cusum_c, 3)}</p>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">k / h</p>
                <p className="text-lg font-semibold">
                  {formatNumber(preview.k_value, 2)} / {formatNumber(preview.h_value, 2)}
                </p>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">Сигнал</p>
                <p className="text-lg font-semibold">
                  {preview.signal ? (
                    <Badge variant="destructive">Сигнал</Badge>
                  ) : (
                    <Badge variant="secondary">Нет сигнала</Badge>
                  )}
                </p>
              </div>
            </div>
          ) : null}
          {statError ? (
            <Alert variant="destructive">
              <AlertDescription>{statError}</AlertDescription>
            </Alert>
          ) : null}
          <DataTable
            data={periodsQuery.data ?? []}
            columns={periodColumns}
            getRowKey={(row) => row.id}
            emptyTitle="Периоды статистического контроля не заданы"
            emptyDescription="Рассчитайте и сохраните первый период наблюдения."
            minWidthClassName="min-w-[1000px]"
          />
        </CardContent>
      </Card>

      <Dialog open={actionDialogOpen} onOpenChange={setActionDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingAction ? 'Редактирование действия' : 'Новое действие модели надзора'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <FormField label="Действие" htmlFor="raci-action" required>
              <Input
                id="raci-action"
                value={actionForm.action}
                onChange={(event) => updateAction('action', event.target.value)}
              />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              {RACI_ROLE_KEYS.map((roleKey) => (
                <FormField key={roleKey} label={RACI_ROLE_LABELS[roleKey]} htmlFor={`raci-${roleKey}`}>
                  <Select
                    id={`raci-${roleKey}`}
                    value={actionForm.roles[roleKey] ?? ''}
                    onChange={(event) =>
                      updateAction('roles', { ...actionForm.roles, [roleKey]: event.target.value })
                    }
                  >
                    <option value="">Не назначена</option>
                    {RACI_VALUE_OPTIONS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </Select>
                </FormField>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              R – исполняет, A – отвечает (ровно одна роль), C – консультирует, I – информируется.
            </p>
            <FormField label="Примечание" htmlFor="raci-notes">
              <Textarea
                id="raci-notes"
                rows={2}
                value={actionForm.notes}
                onChange={(event) => updateAction('notes', event.target.value)}
              />
            </FormField>
          </div>
          {actionError ? (
            <Alert variant="destructive">
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setActionDialogOpen(false)}>
              Отмена
            </Button>
            <Button onClick={() => saveActionMutation.mutate()} disabled={saveActionMutation.isPending}>
              {saveActionMutation.isPending ? 'Сохранение…' : 'Сохранить'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletingAction)}
        onOpenChange={(open) => {
          if (!open) setDeletingAction(null)
        }}
        title="Удалить действие?"
        description={deletingAction ? `Действие «${deletingAction.action}» будет удалено.` : ''}
        confirmLabel="Удалить"
        onConfirm={async () => {
          if (deletingAction) await deleteActionMutation.mutateAsync(deletingAction)
        }}
      />
    </div>
  )
}
