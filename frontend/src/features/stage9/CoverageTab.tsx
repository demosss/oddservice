import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calculator, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type {
  Stage9CoverageComputeResult,
  Stage9OperationalDataCheck,
  Stage9Summary,
} from '@/types'

import { formatNumber, formatPercent } from './stage9'

interface CoverageTabProps {
  projectId: number
  canEdit: boolean
  summary: Stage9Summary | undefined
}

interface CheckFormState {
  condition_cell: string
  wc: string
  nc: string
  trips_in_data: string
  required_tests: string
  targeted_plan: string
  notes: string
}

function formFromCheck(check: Stage9OperationalDataCheck | null): CheckFormState {
  return {
    condition_cell: check?.condition_cell ?? '',
    wc: String(check?.wc ?? 0),
    nc: String(check?.nc ?? 0),
    trips_in_data: String(check?.trips_in_data ?? 0),
    required_tests: check?.required_tests === undefined ? '' : String(check.required_tests),
    targeted_plan: check?.targeted_plan ?? '',
    notes: check?.notes ?? '',
  }
}

interface CheckDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  editing: Stage9OperationalDataCheck | null
  onSaved: () => void
}

export function OperationalCheckDialog({
  open,
  onOpenChange,
  projectId,
  editing,
  onSaved,
}: CheckDialogProps) {
  const [form, setForm] = useState<CheckFormState>(() => formFromCheck(editing))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setForm(formFromCheck(editing))
      setError(null)
    }
  }, [open, editing])

  const update = <K extends keyof CheckFormState>(key: K, value: CheckFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        condition_cell: form.condition_cell.trim(),
        wc: Number(form.wc.replace(',', '.')) || 0,
        nc: Number(form.nc) || 0,
        trips_in_data: Number(form.trips_in_data) || 0,
        required_tests: form.required_tests.trim() === '' ? null : Number(form.required_tests),
        targeted_plan: form.targeted_plan.trim(),
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage9OperationalDataCheck>(
          `/projects/${projectId}/stage9/operational-checks/${editing.id}`,
          payload,
        )
      }
      return api.post<Stage9OperationalDataCheck>(`/projects/${projectId}/stage9/operational-checks`, payload)
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success('Ячейка данных эксплуатации сохранена')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить ячейку'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Изменение ячейки условий' : 'Новая ячейка условий'}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Ячейка условий" htmlFor="check-cell" className="sm:col-span-2" required>
            <Input
              id="check-cell"
              value={form.condition_cell}
              onChange={(event) => update('condition_cell', event.target.value)}
            />
          </FormField>
          <FormField label="Экспозиция wc" htmlFor="check-wc" hint="Доля времени, а не число рейсов">
            <Input id="check-wc" value={form.wc} onChange={(event) => update('wc', event.target.value)} />
          </FormField>
          <FormField label="Сценариев nc" htmlFor="check-nc">
            <Input id="check-nc" value={form.nc} onChange={(event) => update('nc', event.target.value)} />
          </FormField>
          <FormField label="Рейсов в данных" htmlFor="check-trips">
            <Input
              id="check-trips"
              value={form.trips_in_data}
              onChange={(event) => update('trips_in_data', event.target.value)}
            />
          </FormField>
          <FormField label="Требуемое число испытаний" htmlFor="check-required" hint="Пусто – рассчитать как nmin − nc">
            <Input
              id="check-required"
              value={form.required_tests}
              onChange={(event) => update('required_tests', event.target.value)}
            />
          </FormField>
          <FormField label="План целевых испытаний" htmlFor="check-plan" className="sm:col-span-2">
            <Textarea
              id="check-plan"
              value={form.targeted_plan}
              onChange={(event) => update('targeted_plan', event.target.value)}
              rows={2}
            />
          </FormField>
          <FormField label="Примечание" htmlFor="check-notes" className="sm:col-span-2">
            <Textarea
              id="check-notes"
              value={form.notes}
              onChange={(event) => update('notes', event.target.value)}
              rows={2}
            />
          </FormField>
        </div>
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
            Сохранить ячейку
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function CoverageTab({ projectId, canEdit, summary }: CoverageTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage9OperationalDataCheck | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage9OperationalDataCheck | null>(null)
  const [lastComputed, setLastComputed] = useState<Stage9CoverageComputeResult | null>(null)

  const checksQuery = useQuery({
    queryKey: ['project', projectId, 'stage9', 'operational-checks'],
    queryFn: () => api.get<Stage9OperationalDataCheck[]>(`/projects/${projectId}/stage9/operational-checks`),
  })
  const gapsQuery = useQuery({
    queryKey: ['project', projectId, 'stage9', 'operational-checks', 'gaps'],
    queryFn: () => api.get<Stage9OperationalDataCheck[]>(`/projects/${projectId}/stage9/operational-checks/gaps`),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage9'] })

  const computeMutation = useMutation({
    mutationFn: () => api.post<Stage9CoverageComputeResult>(`/projects/${projectId}/stage9/coverage/compute`),
    onSuccess: (result) => {
      setLastComputed(result)
      invalidate()
      toast.success('Покрытие рассчитано')
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось рассчитать покрытие')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage9/operational-checks/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Ячейка удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить ячейку')
    },
  })

  const rows = useMemo(() => checksQuery.data ?? [], [checksQuery.data])
  const gaps = useMemo(() => gapsQuery.data ?? [], [gapsQuery.data])
  const coverage = lastComputed?.coverage ?? summary?.coverage
  const convergence = lastComputed?.convergence ?? summary?.convergence

  const columns: DataTableColumn<Stage9OperationalDataCheck>[] = [
    { key: 'cell', header: 'Ячейка условий', render: (row) => row.condition_cell, sortValue: (row) => row.condition_cell },
    { key: 'wc', header: 'Экспозиция wc', render: (row) => formatNumber(row.wc, 4), sortValue: (row) => row.wc },
    { key: 'nc', header: 'Сценариев nc', render: (row) => row.nc, sortValue: (row) => row.nc },
    { key: 'trips', header: 'Рейсов в данных', render: (row) => row.trips_in_data, sortValue: (row) => row.trips_in_data },
    {
      key: 'nc_ge',
      header: 'nc ≥ nmin',
      render: (row) => (
        <Badge
          variant="outline"
          className={
            row.nc_ge_nmin
              ? 'border-transparent bg-emerald-100 text-emerald-800'
              : 'border-transparent bg-red-100 text-red-800'
          }
        >
          {row.nc_ge_nmin ? 'Да' : 'Нет'}
        </Badge>
      ),
      sortValue: (row) => (row.nc_ge_nmin ? 1 : 0),
    },
    { key: 'required', header: 'Требуемое число испытаний', render: (row) => row.required_tests, sortValue: (row) => row.required_tests },
    { key: 'plan', header: 'План целевых испытаний', render: (row) => <span className="text-xs">{row.targeted_plan || '–'}</span> },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(row)
              setDialogOpen(true)
            }}
          >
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
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Данные эксплуатации и пробелы (шаг 9.6, форма 9.6)</CardTitle>
              <CardDescription>
                Для каждой ячейки условий считаются nc – число подтверждающих сценариев и рейсов и wc – экспозиция
                (доля времени). Ячейки с nc &lt; nmin считаются пробелами и упорядочиваются по убыванию wc.
              </CardDescription>
            </div>
            {canEdit ? (
              <Button
                type="button"
                onClick={() => {
                  setEditing(null)
                  setDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Добавить ячейку
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {checksQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <DataTable
              data={rows}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по ячейкам условий…"
              searchValue={(row) => [row.condition_cell, row.targeted_plan].join(' ')}
              emptyTitle="Данные эксплуатации не заданы"
              emptyDescription="Добавьте ячейки условий с экспозицией и числом подтверждающих сценариев."
              minWidthClassName="min-w-[1100px]"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Пробелы по экспозиции</CardTitle>
          <CardDescription>Ячейки с nc &lt; nmin, отсортированные по убыванию wc.</CardDescription>
        </CardHeader>
        <CardContent>
          {gaps.length === 0 ? (
            <Alert>
              <AlertTitle>Пробелов нет</AlertTitle>
              <AlertDescription>Все ячейки условий подтверждены не менее nmin сценариями или рейсами.</AlertDescription>
            </Alert>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[720px] text-sm" data-testid="coverage-gaps">
                <thead>
                  <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                    <th className="px-2 py-1.5 text-left">Ячейка условий</th>
                    <th className="px-2 py-1.5 text-right">Экспозиция wc</th>
                    <th className="px-2 py-1.5 text-right">Сценариев nc</th>
                    <th className="px-2 py-1.5 text-right">Требуемое число испытаний</th>
                    <th className="px-2 py-1.5 text-left">План целевых испытаний</th>
                  </tr>
                </thead>
                <tbody>
                  {gaps.map((gap) => (
                    <tr key={gap.id} className="border-b last:border-b-0">
                      <td className="px-2 py-1.5">{gap.condition_cell}</td>
                      <td className="px-2 py-1.5 text-right">{formatNumber(gap.wc, 4)}</td>
                      <td className="px-2 py-1.5 text-right">{gap.nc}</td>
                      <td className="px-2 py-1.5 text-right">{gap.required_tests}</td>
                      <td className="px-2 py-1.5">{gap.targeted_plan || '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Покрытие и статистическая достаточность (шаг 9.7, проверка 9.7а)</CardTitle>
              <CardDescription>
                cov₂ = проверенные пары значений модификаторов / все применимые пары, требуется cov₂ = 1. Covw =
                сумма wc по ячейкам с nc ≥ nmin. n ≥ ln(1 − CL) / ln(1 − p), MTBF ≥ 2T / χ²(CL; 2).
              </CardDescription>
            </div>
            {canEdit ? (
              <Button
                type="button"
                onClick={() => computeMutation.mutate()}
                disabled={computeMutation.isPending}
              >
                {computeMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Calculator className="h-4 w-4" />
                )}
                Рассчитать покрытие
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {!coverage ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border px-4 py-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">cov₂</p>
                  <p className="text-2xl font-semibold" data-testid="coverage-cov2">
                    {formatNumber(coverage.cov2, 3)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    требуется 1 · {coverage.cov2_ok ? 'выполнено' : 'не выполнено'}
                  </p>
                </div>
                <div className="rounded-lg border px-4 py-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Covw</p>
                  <p className="text-2xl font-semibold" data-testid="coverage-covw">
                    {formatNumber(coverage.covw, 3)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    цель {formatNumber(coverage.cov_target, 2)} · {coverage.covw_ok ? 'выполнено' : 'не выполнено'}
                  </p>
                </div>
                <div className="rounded-lg border px-4 py-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">n при CL и p</p>
                  <p className="text-2xl font-semibold" data-testid="coverage-n-required">
                    {coverage.n_required}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    CL = {formatNumber(coverage.cl, 2)}, p = {formatNumber(coverage.p_fail, 4)}
                  </p>
                </div>
                <div className="rounded-lg border px-4 py-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">MTBF требуемая, ч</p>
                  <p className="text-2xl font-semibold">
                    {coverage.mtbf_required_hours === null
                      ? '–'
                      : formatNumber(coverage.mtbf_required_hours, 1)}
                  </p>
                  <p className="text-xs text-muted-foreground">nmin = {coverage.nmin}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5">
                <Badge
                  variant="outline"
                  data-testid="coverage-status"
                  className={
                    coverage.sufficient
                      ? 'border-transparent bg-emerald-100 text-emerald-800'
                      : 'border-transparent bg-red-100 text-red-800'
                  }
                >
                  {coverage.sufficient ? 'Покрытие достаточно' : 'Покрытие недостаточно'}
                </Badge>
                <span className="text-sm text-muted-foreground">
                  Проверено пар: {coverage.checked_pairs.length} из {coverage.applicable_pairs.length}. План
                  целевых испытаний: {coverage.has_plan ? 'задан' : 'не задан'}. Доля успешных протоколов:{' '}
                  {formatPercent(summary?.success_rate ?? 0)}.
                </span>
                {convergence ? (
                  <span className="text-sm text-muted-foreground">
                    Сходимость: {convergence.converged ? 'достигнута' : 'не достигнута'} (Δk ={' '}
                    {convergence.delta_k}, Punseen = {formatNumber(convergence.p_unseen, 6)}).
                  </span>
                ) : null}
              </div>

              {coverage.boundaries.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[720px] text-sm" data-testid="coverage-boundaries">
                    <thead>
                      <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                        <th className="px-2 py-1.5 text-left">Граница</th>
                        <th className="px-2 py-1.5 text-left">Группы точек</th>
                        <th className="px-2 py-1.5 text-left">Динамика</th>
                        <th className="px-2 py-1.5 text-right">Прогонов</th>
                        <th className="px-2 py-1.5 text-right">Требуется</th>
                        <th className="px-2 py-1.5 text-left">Достаточно</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coverage.boundaries.map((boundary) => (
                        <tr key={boundary.boundary_ref} className="border-b last:border-b-0">
                          <td className="px-2 py-1.5 font-mono text-xs">{boundary.boundary_ref}</td>
                          <td className="px-2 py-1.5 text-xs">{boundary.groups.join(', ') || '–'}</td>
                          <td className="px-2 py-1.5 text-xs">{boundary.has_dynamic ? 'Да' : 'Нет'}</td>
                          <td className="px-2 py-1.5 text-right">{boundary.runs}</td>
                          <td className="px-2 py-1.5 text-right">{boundary.required}</td>
                          <td className="px-2 py-1.5">
                            <Badge
                              variant="outline"
                              className={
                                boundary.sufficient
                                  ? 'border-transparent bg-emerald-100 text-emerald-800'
                                  : 'border-transparent bg-red-100 text-red-800'
                              }
                            >
                              {boundary.sufficient ? 'Да' : 'Нет'}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <OperationalCheckDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        editing={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Удалить ячейку условий?"
        description={deleteTarget ? `Ячейка «${deleteTarget.condition_cell}» будет удалена.` : undefined}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}
