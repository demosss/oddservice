import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calculator, Loader2, Plus } from 'lucide-react'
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
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage6Indicator, Stage6MarkovResult, Stage6Summary } from '@/types'

import { MarkovResultPanel } from './MarkovResultPanel'
import {
  formatNumber,
  MARKOV_TRANSITIONS,
  parseOptionalNumber,
  TRANSITION_LABELS,
} from './stage6'

interface IndicatorsTabProps {
  projectId: number
  canEdit: boolean
  summary: Stage6Summary | undefined
}

interface IndicatorForm {
  transition: string
  intensity_per_hour: string
  source: string
  notes: string
}

function emptyForm(): IndicatorForm {
  return { transition: '0->1', intensity_per_hour: '', source: '', notes: '' }
}

function formFromRecord(record: Stage6Indicator): IndicatorForm {
  return {
    transition: record.transition,
    intensity_per_hour: String(record.intensity_per_hour),
    source: record.source,
    notes: record.notes,
  }
}

export function IndicatorsTab({ projectId, canEdit, summary }: IndicatorsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage6Indicator | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage6Indicator | null>(null)
  const [form, setForm] = useState<IndicatorForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])
  const [tEnd, setTEnd] = useState('')
  const [markov, setMarkov] = useState<Stage6MarkovResult | null>(null)
  const [markovError, setMarkovError] = useState('')

  const recordsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'indicators'],
    queryFn: () => api.get<Stage6Indicator[]>(`/projects/${projectId}/stage6/indicators`),
  })
  const records = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])

  useEffect(() => {
    const defaultT = summary?.defaults?.t_end_hours
    if (defaultT !== undefined && !tEnd) setTEnd(String(defaultT))
  }, [summary, tEnd])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage6'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage6Indicator) => {
    setEditing(record)
    setForm(formFromRecord(record))
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage6Indicator>(
            `/projects/${projectId}/stage6/indicators/${editing.id}`,
            body,
          )
        : api.post<Stage6Indicator>(`/projects/${projectId}/stage6/indicators`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Интенсивность обновлена' : 'Интенсивность добавлена')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить интенсивность'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage6/indicators/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Интенсивность удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить интенсивность')
    },
  })

  const markovMutation = useMutation({
    mutationFn: () => {
      const horizon = parseOptionalNumber(tEnd)
      const query = horizon === null ? '' : `?t_end=${horizon}`
      return api.get<Stage6MarkovResult>(
        `/projects/${projectId}/stage6/indicators/markov${query}`,
      )
    },
    onSuccess: (result) => {
      setMarkov(result)
      setMarkovError('')
      toast.success('Марковская модель рассчитана')
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось рассчитать марковскую модель'
      setMarkovError(message)
      toast.error(message)
    },
  })

  const update = <K extends keyof IndicatorForm>(key: K, value: IndicatorForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    saveMutation.mutate({
      transition: form.transition,
      intensity_per_hour: parseOptionalNumber(form.intensity_per_hour) ?? 0,
      source: form.source.trim(),
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage6Indicator>[] = [
    {
      key: 'transition',
      header: 'Переход',
      render: (row) => TRANSITION_LABELS[row.transition] ?? row.transition,
      sortValue: (row) => row.transition,
    },
    {
      key: 'intensity',
      header: 'Интенсивность, 1/ч',
      render: (row) => formatNumber(row.intensity_per_hour, 6),
      sortValue: (row) => row.intensity_per_hour,
    },
    { key: 'source', header: 'Источник данных', render: (row) => row.source || '–', sortValue: (row) => row.source },
    { key: 'notes', header: 'Примечание', render: (row) => row.notes || '–', sortValue: (row) => row.notes },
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

  if (recordsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  const missing = summary?.markov_missing ?? []

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Показатели ограниченной функциональности (форма 6.8)</CardTitle>
          <CardDescription>
            Марковская модель состояний 0 (норма), 1 (СОЭП), 2 (СМР), 3 (аварийное состояние).
            Переходы: 0→1 (λ), 1→0 (μ), 1→2 (ν), 2→3 (ξ). P_рез = P2 + P3, E[N_СОЭП] = λ · T.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={records}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по переходам…"
            searchValue={(row) => [row.transition, row.source, row.notes].join(' ')}
            emptyTitle="Интенсивности переходов не заданы"
            emptyDescription="Добавьте интенсивности переходов 0→1, 1→0, 1→2 и 2→3."
            minWidthClassName="min-w-[800px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить интенсивность
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Расчёт марковской модели</CardTitle>
          <CardDescription>
            Горизонт операции T задаётся в часах. Если переходы не заданы, сервер сообщит их
            перечень.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <FormField label="Горизонт операции T, ч" htmlFor="stage6-markov-t">
            <Input
              id="stage6-markov-t"
              value={tEnd}
              onChange={(event) => setTEnd(event.target.value)}
              placeholder={String(summary?.defaults?.t_end_hours ?? 1)}
            />
          </FormField>
          <Button
            type="button"
            onClick={() => markovMutation.mutate()}
            disabled={markovMutation.isPending}
          >
            {markovMutation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Calculator className="mr-2 h-4 w-4" />
            )}
            Рассчитать марковскую модель
          </Button>
          {markovError ? (
            <p className="text-sm text-destructive" data-testid="markov-error">
              {markovError}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {missing.length > 0 ? (
        <Alert variant="destructive">
          <AlertDescription>
            Не заданы интенсивности переходов: {missing.join(', ')}.
          </AlertDescription>
        </Alert>
      ) : null}

      <MarkovResultPanel result={markov ?? summary?.markov} missing={missing} />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? 'Редактирование интенсивности' : 'Новая интенсивность перехода'}
            </DialogTitle>
            <DialogDescription>Форма 6.8. Интенсивность перехода задаётся в 1/ч.</DialogDescription>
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
            <FormField label="Переход" htmlFor="stage6-indicator-transition" required>
              <Select
                id="stage6-indicator-transition"
                value={form.transition}
                onChange={(event) => update('transition', event.target.value)}
              >
                {MARKOV_TRANSITIONS.map((option) => (
                  <option key={option} value={option}>
                    {TRANSITION_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Интенсивность, 1/ч" htmlFor="stage6-indicator-intensity" required>
              <Input
                id="stage6-indicator-intensity"
                value={form.intensity_per_hour}
                onChange={(event) => update('intensity_per_hour', event.target.value)}
              />
            </FormField>
            <FormField label="Источник данных" htmlFor="stage6-indicator-source">
              <Input
                id="stage6-indicator-source"
                value={form.source}
                onChange={(event) => update('source', event.target.value)}
              />
            </FormField>
            <FormField label="Примечание" htmlFor="stage6-indicator-notes">
              <Input
                id="stage6-indicator-notes"
                value={form.notes}
                onChange={(event) => update('notes', event.target.value)}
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
                Сохранить интенсивность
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
        title="Удалить интенсивность?"
        description={
          deleteTarget ? `Интенсивность перехода ${deleteTarget.transition} будет удалена.` : ''
        }
        confirmLabel="Удалить интенсивность"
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
