import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type {
  Stage4FunctionMode,
  TripPhase,
  WorkloadPhase,
  WorkloadSummary,
} from '@/types'

import { WorkloadResultPanel } from './WorkloadResultPanel'
import { FUNCTION_MODE_OPTIONS, defaultOmega, formatNumber } from './stage4'

interface WorkloadTabProps {
  projectId: number
  canEdit: boolean
}

const emptyForm = {
  phase_code: '',
  t_hours: '0',
  responsible_post: '',
  f6_mode: 'ВЫКЛ',
  omega: '',
  tau_hours: '0',
  notes: '',
}

export function WorkloadTab({ projectId, canEdit }: WorkloadTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<WorkloadPhase | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<WorkloadPhase | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [formErrors, setFormErrors] = useState<string[]>([])
  const [settings, setSettings] = useState({
    p: '0.1',
    q: '0.1',
    N: '1',
    T: '',
    w_star: '0.7',
    p_star: '0.05',
    discrete_tasks: '',
    dispatch_schedule: '',
  })
  const [settingsErrors, setSettingsErrors] = useState<string[]>([])
  const [settingsInitialized, setSettingsInitialized] = useState(false)

  const workloadQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'workload'],
    queryFn: () => api.get<WorkloadPhase[]>(`/projects/${projectId}/stage4/workload`),
  })
  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'workload', 'summary'],
    queryFn: () => api.get<WorkloadSummary>(`/projects/${projectId}/stage4/workload/summary`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })

  const records = useMemo(() => workloadQuery.data ?? [], [workloadQuery.data])
  const phases = useMemo(() => phasesQuery.data ?? [], [phasesQuery.data])
  const summary = summaryQuery.data ?? null

  useEffect(() => {
    if (!summary || settingsInitialized) return
    setSettings({
      p: String(summary.settings.p),
      q: String(summary.settings.q),
      N: String(summary.settings.N),
      T: String(summary.settings.T),
      w_star: String(summary.settings.w_star),
      p_star: String(summary.settings.p_star),
      discrete_tasks: summary.settings.discrete_tasks.join(', '),
      dispatch_schedule: summary.settings.dispatch_schedule ?? '',
    })
    setSettingsInitialized(true)
  }, [summary, settingsInitialized])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<WorkloadPhase>(`/stage4/workload/${editing.id}`, body)
        : api.post<WorkloadPhase>(`/projects/${projectId}/stage4/workload`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Запись формы 4.8 обновлена' : 'Запись формы 4.8 добавлена')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить запись нагрузки'
      setFormErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage4/workload/${id}`),
    onSuccess: () => {
      setDeleteTarget(null)
      invalidate()
      toast.success('Запись формы 4.8 удалена')
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить запись')
    },
  })

  const settingsMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.patch<WorkloadSummary>(`/projects/${projectId}/stage4/workload/settings`, body),
    onSuccess: () => {
      setSettingsErrors([])
      invalidate()
      toast.success('Настройки нагрузки сохранены')
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить настройки нагрузки'
      setSettingsErrors([message])
      toast.error(message)
    },
  })

  const openCreate = () => {
    setEditing(null)
    setForm({ ...emptyForm, phase_code: phases[0]?.code ?? '' })
    setFormErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: WorkloadPhase) => {
    setEditing(record)
    setForm({
      phase_code: record.phase_code,
      t_hours: String(record.t_hours),
      responsible_post: record.responsible_post,
      f6_mode: record.f6_mode,
      omega: record.omega === null || record.omega === undefined ? '' : String(record.omega),
      tau_hours: String(record.tau_hours),
      notes: record.notes,
    })
    setFormErrors([])
    setDialogOpen(true)
  }

  const submitRecord = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.phase_code) {
      setFormErrors(['Укажите фазу'])
      return
    }
    saveMutation.mutate({
      phase_code: form.phase_code,
      t_hours: Number(form.t_hours.replace(',', '.')) || 0,
      responsible_post: form.responsible_post.trim(),
      f6_mode: form.f6_mode,
      omega: form.omega.trim() === '' ? null : Number(form.omega.replace(',', '.')),
      tau_hours: Number(form.tau_hours.replace(',', '.')) || 0,
      notes: form.notes.trim(),
    })
  }

  const submitSettings = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parseNumber = (value: string): number | null => {
      const text = value.trim().replace(',', '.')
      if (!text) return null
      const parsed = Number(text)
      return Number.isFinite(parsed) ? parsed : null
    }
    const p = parseNumber(settings.p)
    const q = parseNumber(settings.q)
    const n = parseNumber(settings.N)
    const t = parseNumber(settings.T)
    const wStar = parseNumber(settings.w_star)
    const pStar = parseNumber(settings.p_star)
    if (
      p === null ||
      q === null ||
      n === null ||
      !Number.isInteger(n) ||
      wStar === null ||
      pStar === null
    ) {
      setSettingsErrors(['Проверьте числовые значения настроек нагрузки'])
      return
    }
    const tasksRaw = settings.discrete_tasks
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const tasks: number[] = []
    for (const item of tasksRaw) {
      const value = parseNumber(item)
      if (value === null || value < 0) {
        setSettingsErrors(['Дискретные задачи задаются неотрицательными числами часов через запятую'])
        return
      }
      tasks.push(value)
    }
    setSettingsErrors([])
    settingsMutation.mutate({
      p,
      q,
      N: n,
      T: t,
      w_star: wStar,
      p_star: pStar,
      discrete_tasks: tasks,
      dispatch_schedule: settings.dispatch_schedule.trim(),
    })
  }

  const columns: DataTableColumn<WorkloadPhase>[] = [
    {
      key: 'phase',
      header: 'Фаза',
      render: (row) => <span className="font-mono">{row.phase_code}</span>,
      sortValue: (row) => row.phase_code,
    },
    {
      key: 't',
      header: 't, ч',
      render: (row) => formatNumber(row.t_hours, 2),
      sortValue: (row) => row.t_hours,
    },
    {
      key: 'post',
      header: 'Ответственный пост',
      render: (row) => row.responsible_post || '–',
      sortValue: (row) => row.responsible_post,
    },
    {
      key: 'f6',
      header: 'Режим функции F6',
      render: (row) => row.f6_mode,
      sortValue: (row) => row.f6_mode,
    },
    {
      key: 'omega',
      header: 'Доля внимания ω',
      render: (row) => formatNumber(row.omega_effective, 3),
      sortValue: (row) => row.omega_effective,
    },
    {
      key: 't_omega',
      header: 't · ω',
      render: (row) => formatNumber(row.t_omega, 3),
      sortValue: (row) => row.t_omega,
    },
    {
      key: 'notes',
      header: 'Примечание',
      render: (row) =>
        [row.tau_hours > 0 ? `τ = ${formatNumber(row.tau_hours, 2)} ч` : '', row.notes]
          .filter(Boolean)
          .join('. ') || '–',
      sortValue: (row) => row.notes,
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => openEdit(row)}
            aria-label={`Изменить запись фазы ${row.phase_code}`}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDeleteTarget(row)}
            aria-label={`Удалить запись фазы ${row.phase_code}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    })
  }

  const mergedRows = useMemo(() => {
    const byPhase = new Map(records.map((record) => [record.phase_code, record]))
    if (summary?.phases?.length) {
      return summary.phases
        .map((row) => {
          const record = row.id ? records.find((item) => item.id === row.id) : undefined
          return record ?? byPhase.get(row.phase_code) ?? null
        })
        .filter((item): item is WorkloadPhase => item !== null)
    }
    return records
  }, [records, summary])

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Нагрузка оператора удалённого центра</h2>
        <p className="text-sm text-muted-foreground">
          Форма 4.8 и проверка 4.6а. Доли внимания по умолчанию: НУ – 1, КУ – 0,5, ОА – 0,05,
          надзор за транспортным средством под управлением персонала на борту – 0,1.
        </p>
      </div>

      <WorkloadResultPanel summary={summary} loading={summaryQuery.isLoading} />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Настройки расчёта</CardTitle>
          <CardDescription>
            p – вероятность запроса на одно средство, q – доля непрерывного внимания, N – число
            транспортных средств, T – суммарное время, W* и P* – допустимые пределы, дискретные
            задачи – часы через запятую.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitSettings} className="space-y-4" noValidate>
            {settingsErrors.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>
                  <ul className="list-inside list-disc space-y-0.5">
                    {settingsErrors.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <FormField label="p, вероятность запроса" htmlFor="workload-p">
                <Input
                  id="workload-p"
                  value={settings.p}
                  disabled={!canEdit}
                  onChange={(event) =>
                    setSettings((previous) => ({ ...previous, p: event.target.value }))
                  }
                />
              </FormField>
              <FormField label="q, доля непрерывного внимания" htmlFor="workload-q">
                <Input
                  id="workload-q"
                  value={settings.q}
                  disabled={!canEdit}
                  onChange={(event) =>
                    setSettings((previous) => ({ ...previous, q: event.target.value }))
                  }
                />
              </FormField>
              <FormField label="N, число средств" htmlFor="workload-n">
                <Input
                  id="workload-n"
                  type="number"
                  min={0}
                  value={settings.N}
                  disabled={!canEdit}
                  onChange={(event) =>
                    setSettings((previous) => ({ ...previous, N: event.target.value }))
                  }
                />
              </FormField>
              <FormField
                label="T, суммарное время, ч"
                htmlFor="workload-t"
                hint="Пусто – сумма времени фаз."
              >
                <Input
                  id="workload-t"
                  value={settings.T}
                  disabled={!canEdit}
                  onChange={(event) =>
                    setSettings((previous) => ({ ...previous, T: event.target.value }))
                  }
                />
              </FormField>
              <FormField label="W*, допустимая средняя нагрузка" htmlFor="workload-wstar">
                <Input
                  id="workload-wstar"
                  value={settings.w_star}
                  disabled={!canEdit}
                  onChange={(event) =>
                    setSettings((previous) => ({ ...previous, w_star: event.target.value }))
                  }
                />
              </FormField>
              <FormField label="P*, допустимая вероятность" htmlFor="workload-pstar">
                <Input
                  id="workload-pstar"
                  value={settings.p_star}
                  disabled={!canEdit}
                  onChange={(event) =>
                    setSettings((previous) => ({ ...previous, p_star: event.target.value }))
                  }
                />
              </FormField>
              <FormField
                label="Дискретные задачи τ, ч"
                htmlFor="workload-tasks"
                hint="Список часов через запятую, например 0.2, 0.1."
              >
                <Input
                  id="workload-tasks"
                  value={settings.discrete_tasks}
                  disabled={!canEdit}
                  onChange={(event) =>
                    setSettings((previous) => ({
                      ...previous,
                      discrete_tasks: event.target.value,
                    }))
                  }
                />
              </FormField>
            </div>
            <FormField
              label="Расписание диспетчеризации"
              htmlFor="workload-dispatch"
              hint="Заполняется, если превышено только P при допустимой средней нагрузке и ρ < 1."
            >
              <Textarea
                id="workload-dispatch"
                rows={2}
                value={settings.dispatch_schedule}
                disabled={!canEdit}
                onChange={(event) =>
                  setSettings((previous) => ({
                    ...previous,
                    dispatch_schedule: event.target.value,
                  }))
                }
              />
            </FormField>
            {canEdit ? (
              <Button type="submit" disabled={settingsMutation.isPending}>
                {settingsMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Сохранить настройки
              </Button>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Форма 4.8. Нагрузка по фазам</CardTitle>
          <CardDescription>
            t – время фазы, ответственный пост, режим функции F6, доля внимания ω и произведение
            t · ω.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={mergedRows}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по фазам…"
            searchValue={(row) =>
              [row.phase_code, row.responsible_post, row.f6_mode, row.notes].join(' ')
            }
            emptyTitle="Записи формы 4.8 отсутствуют"
            emptyDescription="Добавьте фазы и время для расчёта нагрузки оператора."
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить запись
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
              {editing
                ? `Редактирование записи фазы ${editing.phase_code}`
                : 'Новая запись формы 4.8'}
            </DialogTitle>
            <DialogDescription>
              Если доля внимания ω не задана, она определяется по режиму функции F6: НУ – 1,
              КУ – 0,5, ОА – 0,05, ВЫКЛ (надзор) – 0,1.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitRecord} className="space-y-4" noValidate>
            {formErrors.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>
                  <ul className="list-inside list-disc space-y-0.5">
                    {formErrors.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Фаза" htmlFor="workload-phase" required>
                <Select
                  id="workload-phase"
                  value={form.phase_code}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, phase_code: event.target.value }))
                  }
                >
                  <option value="">– выберите фазу –</option>
                  {phases.map((phase) => (
                    <option key={phase.code} value={phase.code}>
                      {phase.code} – {phase.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Время фазы t, ч" htmlFor="workload-thours" required>
                <Input
                  id="workload-thours"
                  value={form.t_hours}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, t_hours: event.target.value }))
                  }
                />
              </FormField>
              <FormField label="Ответственный пост" htmlFor="workload-post">
                <Input
                  id="workload-post"
                  value={form.responsible_post}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      responsible_post: event.target.value,
                    }))
                  }
                  placeholder="Оператор удалённого центра"
                />
              </FormField>
              <FormField label="Режим функции F6" htmlFor="workload-f6">
                <Select
                  id="workload-f6"
                  value={form.f6_mode}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, f6_mode: event.target.value }))
                  }
                >
                  {FUNCTION_MODE_OPTIONS.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField
                label="Доля внимания ω (необязательно)"
                htmlFor="workload-omega"
                hint={`По умолчанию для режима ${form.f6_mode}: ${formatNumber(
                  defaultOmega(form.f6_mode as Stage4FunctionMode),
                  3,
                )}.`}
              >
                <Input
                  id="workload-omega"
                  value={form.omega}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, omega: event.target.value }))
                  }
                />
              </FormField>
              <FormField label="Дискретные задачи τ, ч" htmlFor="workload-tau">
                <Input
                  id="workload-tau"
                  value={form.tau_hours}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, tau_hours: event.target.value }))
                  }
                />
              </FormField>
            </div>
            <FormField label="Примечание" htmlFor="workload-notes">
              <Textarea
                id="workload-notes"
                rows={2}
                value={form.notes}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, notes: event.target.value }))
                }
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
                Сохранить запись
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
        title="Удалить запись формы 4.8?"
        description={
          deleteTarget
            ? `Запись фазы ${deleteTarget.phase_code} будет удалена из расчёта нагрузки.`
            : ''
        }
        confirmLabel="Удалить запись"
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
