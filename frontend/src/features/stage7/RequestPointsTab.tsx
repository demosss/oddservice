import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calculator, Loader2, Plus } from 'lucide-react'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type {
  Stage7KsrStates,
  Stage7RequestPoint,
  Stage7RequestPointComputed,
} from '@/types'

import { formatNumber, formatWhole, parseOptionalNumber } from './stage7'

interface RequestPointsTabProps {
  projectId: number
  canEdit: boolean
}

interface PointForm {
  boundary_or_state: string
  v: string
  d_rs: string
  t_per: string
  ksr_sec: string
  measure: string
  notes: string
}

function emptyForm(): PointForm {
  return {
    boundary_or_state: '',
    v: '4.2',
    d_rs: '500',
    t_per: '60',
    ksr_sec: '190',
    measure: '',
    notes: '',
  }
}

export function RequestPointsTab({ projectId, canEdit }: RequestPointsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage7RequestPoint | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage7RequestPoint | null>(null)
  const [form, setForm] = useState<PointForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])
  const [preview, setPreview] = useState<Stage7RequestPointComputed | null>(null)

  const ksrQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'ksr-states'],
    queryFn: () => api.get<Stage7KsrStates>(`/projects/${projectId}/stage7/ksr-states`),
  })
  const pointsQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'request-points'],
    queryFn: () => api.get<Stage7RequestPoint[]>(`/projects/${projectId}/stage7/request-points`),
  })

  const ksr = ksrQuery.data
  const points = useMemo(() => pointsQuery.data ?? [], [pointsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }

  const computeMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<Stage7RequestPointComputed>(
        `/projects/${projectId}/stage7/request-points/compute`,
        body,
      ),
    onSuccess: (result) => {
      setPreview(result)
      setErrors([])
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось рассчитать точку'
      setErrors([message])
      toast.error(message)
    },
  })

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage7RequestPoint>(
            `/projects/${projectId}/stage7/request-points/${editing.id}`,
            body,
          )
        : api.post<Stage7RequestPoint>(`/projects/${projectId}/stage7/request-points`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Точка запроса обновлена' : 'Точка запроса создана')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить точку'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage7/request-points/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Точка запроса удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить точку')
    },
  })

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setPreview(null)
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (point: Stage7RequestPoint) => {
    setEditing(point)
    setForm({
      boundary_or_state: point.boundary_or_state,
      v: String(point.v),
      d_rs: String(point.d_rs),
      t_per: String(point.t_per),
      ksr_sec: point.ksr_sec === null ? '' : String(point.ksr_sec),
      measure: point.measure,
      notes: point.notes,
    })
    setPreview(null)
    setErrors([])
    setDialogOpen(true)
  }

  const updateForm = <K extends keyof PointForm>(key: K, value: PointForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const computeBody = (): Record<string, unknown> | null => {
    const v = parseOptionalNumber(form.v)
    const dRs = parseOptionalNumber(form.d_rs)
    const tPer = parseOptionalNumber(form.t_per)
    if (v === null || dRs === null || tPer === null) {
      setErrors(['Скорость v, путь d_рс и время t_пер должны быть числами'])
      return null
    }
    return {
      v,
      d_rs: dRs,
      t_per: tPer,
      ksr_sec: parseOptionalNumber(form.ksr_sec),
    }
  }

  const calculate = () => {
    const body = computeBody()
    if (!body) return
    computeMutation.mutate(body)
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const body = computeBody()
    if (!body) return
    saveMutation.mutate({
      ...body,
      boundary_or_state: form.boundary_or_state.trim(),
      measure: form.measure,
      notes: form.notes,
    })
  }

  const satisfiedBadge = (value: boolean | null) =>
    value === null ? (
      <Badge variant="secondary">–</Badge>
    ) : value ? (
      <Badge variant="default">выполнено</Badge>
    ) : (
      <Badge variant="destructive">нарушено</Badge>
    )

  const columns: DataTableColumn<Stage7RequestPoint>[] = [
    {
      key: 'boundary',
      header: 'Граница или состояние',
      render: (row) => row.boundary_or_state || '–',
      sortValue: (row) => row.boundary_or_state,
    },
    { key: 'v', header: 'v, м/с', render: (row) => formatNumber(row.v), sortValue: (row) => row.v },
    {
      key: 'd_rs',
      header: 'd_рс, м',
      render: (row) => formatWhole(row.d_rs),
      sortValue: (row) => row.d_rs,
    },
    {
      key: 't_per',
      header: 't_пер, с',
      render: (row) => formatWhole(row.t_per),
      sortValue: (row) => row.t_per,
    },
    {
      key: 'd_req',
      header: 'd_req, м',
      render: (row) => (
        <span data-testid={`request-dreq-${row.id}`}>{formatWhole(row.d_req)}</span>
      ),
      sortValue: (row) => row.d_req,
    },
    {
      key: 'ksr',
      header: 'КСР, с',
      render: (row) => formatWhole(row.ksr_sec),
      sortValue: (row) => row.ksr_sec,
    },
    {
      key: 'mvr_delta',
      header: 'МВР + Δ, с',
      render: (row) => formatWhole(row.mvr_plus_delta_sec),
      sortValue: (row) => row.mvr_plus_delta_sec,
    },
    {
      key: 'satisfied',
      header: 'Выполнено',
      render: (row) => (
        <span data-testid={`request-status-${row.id}`}>{satisfiedBadge(row.satisfied)}</span>
      ),
      sortValue: (row) => (row.satisfied ? 1 : 0),
    },
    {
      key: 'measure',
      header: 'Мера',
      render: (row) => row.measure || '–',
      sortValue: (row) => row.measure,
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

  if (ksrQuery.isLoading || pointsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  const stateEntries = Object.entries(ksr?.states ?? {})

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">КСР по состояниям автомата</CardTitle>
          <CardDescription>
            {ksr?.formula || 'КСР(s) = min по путям s → СМР/АСт суммы длительностей переходов'}.
            Переходов: {ksr?.transitions_count ?? 0}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {stateEntries.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
              {stateEntries.map(([state, value]) => (
                <div key={state} className="rounded-lg border px-3 py-2" data-testid={`ksr-state-${state}`}>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{state}</p>
                  <p className="text-xl font-semibold">
                    {value === null ? 'недостижимо' : `${formatWhole(value)} с`}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <Alert>
              <AlertDescription>
                Переходы автомата не заданы. Заполните вкладку «Автомат режимов».
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Точки запроса (форма 7.5)</CardTitle>
          <CardDescription>
            d_req = v·(МВР + Δ) + max(v·t_пер; d_рс). Общее условие ООА: КСР &gt; МВР + Δ;
            передача успевает, если КСР ≥ МВР + t_пер.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={points}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по точкам запроса…"
            searchValue={(row) => [row.boundary_or_state, row.measure].join(' ')}
            emptyTitle="Точки запроса не заданы"
            emptyDescription="Рассчитайте расстояние точки запроса перед границей или состоянием."
            minWidthClassName="min-w-[1200px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить точку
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
              {editing ? 'Редактирование точки запроса' : 'Новая точка запроса'}
            </DialogTitle>
            <DialogDescription>
              Форма 7.5. Укажите границу или состояние, скорость, путь до резервного состояния,
              время передачи и КСР. Кнопка «Рассчитать» показывает d_req и результат проверки.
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
            <FormField label="Граница или состояние" htmlFor="stage7-point-boundary">
              <Input
                id="stage7-point-boundary"
                value={form.boundary_or_state}
                onChange={(event) => updateForm('boundary_or_state', event.target.value)}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-4">
              <FormField label="v, м/с" htmlFor="stage7-point-v" required>
                <Input
                  id="stage7-point-v"
                  inputMode="decimal"
                  value={form.v}
                  onChange={(event) => updateForm('v', event.target.value)}
                />
              </FormField>
              <FormField label="d_рс, м" htmlFor="stage7-point-drs" required>
                <Input
                  id="stage7-point-drs"
                  inputMode="decimal"
                  value={form.d_rs}
                  onChange={(event) => updateForm('d_rs', event.target.value)}
                />
              </FormField>
              <FormField label="t_пер, с" htmlFor="stage7-point-tper" required>
                <Input
                  id="stage7-point-tper"
                  inputMode="decimal"
                  value={form.t_per}
                  onChange={(event) => updateForm('t_per', event.target.value)}
                />
              </FormField>
              <FormField label="КСР, с" htmlFor="stage7-point-ksr">
                <Input
                  id="stage7-point-ksr"
                  inputMode="decimal"
                  value={form.ksr_sec}
                  onChange={(event) => updateForm('ksr_sec', event.target.value)}
                />
              </FormField>
            </div>
            {preview ? (
              <div className="space-y-2 rounded-md border px-3 py-2 text-sm">
                <p className="font-mono text-xs text-muted-foreground">{preview.formula}</p>
                <p className="font-mono text-xs" data-testid="request-preview-substitution">
                  {preview.substitution}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary" data-testid="request-preview-dreq">
                    d_req = {formatWhole(preview.d_req_m)} м
                  </Badge>
                  <Badge variant="secondary">МВР + Δ = {formatWhole(preview.mvr_plus_delta_sec)} с</Badge>
                  <span data-testid="request-preview-status">
                    {satisfiedBadge(preview.satisfied)}
                  </span>
                  {preview.transfer_ok === false ? (
                    <Badge variant="destructive">передача не успевает: КСР &lt; МВР + t_пер</Badge>
                  ) : null}
                </div>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={calculate}
                disabled={computeMutation.isPending}
              >
                {computeMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Calculator className="h-4 w-4" />
                )}
                Рассчитать
              </Button>
              <span className="text-xs text-muted-foreground">
                МВР и Δ берутся из подтверждённого эксперимента или настроек проекта.
              </span>
            </div>
            <FormField label="Мера при нарушении" htmlFor="stage7-point-measure">
              <Textarea
                id="stage7-point-measure"
                rows={2}
                value={form.measure}
                onChange={(event) => updateForm('measure', event.target.value)}
                placeholder="Более ранний запрос, снижение скорости, сокращение t_пер…"
              />
            </FormField>
            <FormField label="Примечание" htmlFor="stage7-point-notes">
              <Textarea
                id="stage7-point-notes"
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
                Сохранить точку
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
        title="Удалить точку запроса?"
        description={
          deleteTarget
            ? `Точка «${deleteTarget.boundary_or_state || deleteTarget.id}» будет удалена.`
            : ''
        }
        confirmLabel="Удалить точку"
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
