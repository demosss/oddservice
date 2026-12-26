import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Trash2, Wand2 } from 'lucide-react'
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
  Stage9BoundaryCheckPoint,
  Stage9Result,
  Stage9ScenarioFamily,
} from '@/types'

import {
  GROUP_LABELS,
  OPERATOR_OPTIONS,
  RESULT_LABELS,
  RESULT_OPTIONS,
  formatNumber,
  generateBoundaryPoints,
} from './stage9'

interface BoundaryPointsTabProps {
  projectId: number
  canEdit: boolean
}

interface GenerateFormState {
  boundary_ref: string
  boundary_class: string
  family_id: string
  theta: string
  beta: string
  sigma: string
  operator: string
  runs: string
  dynamic_rate: string
  expected_reaction: string
  notes: string
}

const EMPTY_FORM: GenerateFormState = {
  boundary_ref: '',
  boundary_class: 'жёсткая',
  family_id: '',
  theta: '0',
  beta: '0',
  sigma: '0',
  operator: '>=',
  runs: '100',
  dynamic_rate: '',
  expected_reaction: '',
  notes: '',
}

interface GenerateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  families: Stage9ScenarioFamily[]
  onGenerated: () => void
}

export function BoundaryGenerateDialog({
  open,
  onOpenChange,
  projectId,
  families,
  onGenerated,
}: GenerateDialogProps) {
  const [form, setForm] = useState<GenerateFormState>({ ...EMPTY_FORM })
  const [error, setError] = useState<string | null>(null)

  const update = <K extends keyof GenerateFormState>(key: K, value: GenerateFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const theta = Number(form.theta.replace(',', '.'))
  const beta = Number(form.beta.replace(',', '.'))
  const sigma = Number(form.sigma.replace(',', '.'))
  const preview = useMemo(
    () =>
      Number.isFinite(theta) && Number.isFinite(beta) && Number.isFinite(sigma)
        ? generateBoundaryPoints(theta, beta, sigma, form.operator)
        : [],
    [theta, beta, sigma, form.operator],
  )

  const generateMutation = useMutation({
    mutationFn: () => {
      const payload = {
        boundary_ref: form.boundary_ref.trim(),
        boundary_class: form.boundary_class.trim(),
        family_id: form.family_id ? Number(form.family_id) : null,
        theta,
        beta,
        sigma,
        operator: form.operator,
        runs: form.runs.trim() ? Number(form.runs) : null,
        dynamic_rate: form.dynamic_rate.trim() ? Number(form.dynamic_rate.replace(',', '.')) : null,
        expected_reaction: form.expected_reaction.trim(),
        notes: form.notes.trim(),
      }
      return api.post<Stage9BoundaryCheckPoint[]>(
        `/projects/${projectId}/stage9/check-points/generate`,
        payload,
      )
    },
    onSuccess: (points) => {
      onGenerated()
      onOpenChange(false)
      setForm({ ...EMPTY_FORM })
      toast.success(`Создано точек: ${points.length}`)
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сгенерировать точки'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Сгенерировать 6 точек границы</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Граница (утверждение)" htmlFor="point-boundary-ref" required>
            <Input
              id="point-boundary-ref"
              value={form.boundary_ref}
              onChange={(event) => update('boundary_ref', event.target.value)}
              placeholder="П-001"
            />
          </FormField>
          <FormField label="Класс границы" htmlFor="point-boundary-class">
            <Input
              id="point-boundary-class"
              value={form.boundary_class}
              onChange={(event) => update('boundary_class', event.target.value)}
            />
          </FormField>
          <FormField label="Семейство" htmlFor="point-family">
            <Select
              id="point-family"
              value={form.family_id}
              onChange={(event) => update('family_id', event.target.value)}
            >
              <option value="">Без семейства</option>
              {families.map((family) => (
                <option key={family.id} value={family.id}>
                  {family.code} – {family.name || family.base_situation}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Оператор" htmlFor="point-operator">
            <Select
              id="point-operator"
              value={form.operator}
              onChange={(event) => update('operator', event.target.value)}
            >
              {OPERATOR_OPTIONS.map((operator) => (
                <option key={operator} value={operator}>
                  {operator}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="θ" htmlFor="point-theta" required>
            <Input id="point-theta" value={form.theta} onChange={(event) => update('theta', event.target.value)} />
          </FormField>
          <FormField label="β (буфер)" htmlFor="point-beta" required>
            <Input id="point-beta" value={form.beta} onChange={(event) => update('beta', event.target.value)} />
          </FormField>
          <FormField label="σ (ошибка)" htmlFor="point-sigma" required>
            <Input id="point-sigma" value={form.sigma} onChange={(event) => update('sigma', event.target.value)} />
          </FormField>
          <FormField label="Число прогонов" htmlFor="point-runs">
            <Input id="point-runs" value={form.runs} onChange={(event) => update('runs', event.target.value)} />
          </FormField>
          <FormField label="Скорость динамического пересечения" htmlFor="point-rate">
            <Input
              id="point-rate"
              value={form.dynamic_rate}
              onChange={(event) => update('dynamic_rate', event.target.value)}
            />
          </FormField>
          <FormField label="Ожидаемая реакция" htmlFor="point-reaction">
            <Input
              id="point-reaction"
              value={form.expected_reaction}
              onChange={(event) => update('expected_reaction', event.target.value)}
            />
          </FormField>
          <FormField label="Примечание" htmlFor="point-notes" className="sm:col-span-2">
            <Textarea
              id="point-notes"
              value={form.notes}
              onChange={(event) => update('notes', event.target.value)}
              rows={2}
            />
          </FormField>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Предварительный расчёт шести точек</p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[520px] text-sm" data-testid="boundary-points-preview">
              <thead>
                <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <th className="px-2 py-1.5 text-left">№</th>
                  <th className="px-2 py-1.5 text-left">Группа</th>
                  <th className="px-2 py-1.5 text-left">Формула</th>
                  <th className="px-2 py-1.5 text-right">Значение атрибута</th>
                </tr>
              </thead>
              <tbody>
                {preview.length === 0 ? (
                  <tr>
                    <td className="px-2 py-2 text-muted-foreground" colSpan={4}>
                      Выберите оператор границы
                    </td>
                  </tr>
                ) : (
                  preview.map((row, index) => (
                    <tr key={`${row.group}-${index}`} className="border-b last:border-b-0" data-testid="boundary-point-row">
                      <td className="px-2 py-1.5">{index + 1}</td>
                      <td className="px-2 py-1.5">{GROUP_LABELS[row.group]}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">{row.label}</td>
                      <td className="px-2 py-1.5 text-right font-mono">{formatNumber(row.value, 6)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Ошибка генерации</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            type="button"
            onClick={() => generateMutation.mutate()}
            disabled={generateMutation.isPending || !form.boundary_ref.trim()}
          >
            {generateMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            Сгенерировать 6 точек
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function BoundaryPointsTab({ projectId, canEdit }: BoundaryPointsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Stage9BoundaryCheckPoint | null>(null)

  const pointsQuery = useQuery({
    queryKey: ['project', projectId, 'stage9', 'check-points'],
    queryFn: () => api.get<Stage9BoundaryCheckPoint[]>(`/projects/${projectId}/stage9/check-points`),
  })
  const familiesQuery = useQuery({
    queryKey: ['project', projectId, 'stage9', 'families'],
    queryFn: () => api.get<Stage9ScenarioFamily[]>(`/projects/${projectId}/stage9/families`),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage9'] })

  const resultMutation = useMutation({
    mutationFn: (payload: { id: number; result: string }) =>
      api.patch<Stage9BoundaryCheckPoint>(
        `/projects/${projectId}/stage9/check-points/${payload.id}`,
        { result: payload.result || null },
      ),
    onSuccess: () => {
      invalidate()
      toast.success('Результат точки обновлён')
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось обновить результат')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage9/check-points/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Точка удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить точку')
    },
  })

  const rows = useMemo(() => pointsQuery.data ?? [], [pointsQuery.data])
  const columns: DataTableColumn<Stage9BoundaryCheckPoint>[] = [
    { key: 'boundary_ref', header: 'Граница (утверждение)', render: (row) => row.boundary_ref, sortValue: (row) => row.boundary_ref },
    { key: 'boundary_class', header: 'Класс', render: (row) => row.boundary_class || '–' },
    {
      key: 'params',
      header: 'θ, β, σ',
      render: (row) => (
        <span className="font-mono text-xs">
          {formatNumber(row.theta)}; {formatNumber(row.beta)}; {formatNumber(row.sigma)}
        </span>
      ),
    },
    {
      key: 'group',
      header: 'Группа точек',
      render: (row) => (
        <Badge variant="outline">{row.group_label || GROUP_LABELS[row.group] || row.group}</Badge>
      ),
      sortValue: (row) => row.group,
    },
    {
      key: 'value',
      header: 'Значение атрибута',
      render: (row) => <span className="font-mono">{formatNumber(row.attribute_value, 6)}</span>,
      sortValue: (row) => row.attribute_value,
    },
    { key: 'reaction', header: 'Ожидаемая реакция', render: (row) => row.expected_reaction || '–' },
    {
      key: 'dynamic',
      header: 'Динамическое пересечение (скорость)',
      render: (row) => (row.dynamic_rate === null ? '–' : formatNumber(row.dynamic_rate)),
    },
    { key: 'runs', header: 'Число прогонов', render: (row) => row.runs, sortValue: (row) => row.runs },
    {
      key: 'result',
      header: 'Результат',
      render: (row) =>
        canEdit ? (
          <Select
            aria-label={`Результат точки ${row.id}`}
            value={row.result ?? ''}
            onChange={(event) => resultMutation.mutate({ id: row.id, result: event.target.value })}
            className="h-8 min-w-[150px]"
          >
            <option value="">Не проверено</option>
            {RESULT_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {RESULT_LABELS[option]}
              </option>
            ))}
          </Select>
        ) : row.result ? (
          RESULT_LABELS[row.result as Stage9Result] ?? row.result
        ) : (
          'Не проверено'
        ),
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <Button type="button" variant="ghost" size="sm" onClick={() => setDeleteTarget(row)}>
          <Trash2 className="h-3.5 w-3.5" />
          Удалить
        </Button>
      ),
    })
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Точки проверки границ (шаг 9.2, форма 9.2)</CardTitle>
            <CardDescription>
              Шесть базовых точек для A ≥ θ и A ≤ θ: внутри, в буфере и снаружи. Динамические пересечения
              проверяются с разной скоростью изменения, включая максимальную.
            </CardDescription>
          </div>
          {canEdit ? (
            <Button type="button" onClick={() => setDialogOpen(true)}>
              <Wand2 className="h-4 w-4" />
              Сгенерировать 6 точек
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {pointsQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <DataTable
            data={rows}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по границам…"
            searchValue={(row) => [row.boundary_ref, row.boundary_class, row.expected_reaction].join(' ')}
            emptyTitle="Точки проверки границ не заданы"
            emptyDescription="Нажмите «Сгенерировать 6 точек» и укажите θ, β, σ и оператор границы."
            minWidthClassName="min-w-[1200px]"
          />
        )}
      </CardContent>

      <BoundaryGenerateDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        families={familiesQuery.data ?? []}
        onGenerated={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Удалить точку проверки границы?"
        description={deleteTarget ? `Точка границы ${deleteTarget.boundary_ref} будет удалена.` : undefined}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </Card>
  )
}
