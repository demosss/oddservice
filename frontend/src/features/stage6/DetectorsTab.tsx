import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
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
import type { Stage6Detector } from '@/types'

import { formatNumber, parseOptionalNumber } from './stage6'

interface DetectorsTabProps {
  projectId: number
  canEdit: boolean
}

interface DetectorForm {
  code: string
  quantity: string
  source1_sigma: string
  source2_sigma: string
  alpha: string
  n_consecutive: string
  tick_sec: string
  drift_rate: string
  width_margin: string
  mvr_sec: string
  delta_sec: string
  requirement_text: string
  notes: string
}

function emptyForm(): DetectorForm {
  return {
    code: '',
    quantity: '',
    source1_sigma: '',
    source2_sigma: '',
    alpha: '0.001',
    n_consecutive: '3',
    tick_sec: '0.1',
    drift_rate: '',
    width_margin: '',
    mvr_sec: '',
    delta_sec: '',
    requirement_text: '',
    notes: '',
  }
}

function formFromRecord(record: Stage6Detector): DetectorForm {
  const num = (value: number | null) => (value === null ? '' : String(value))
  return {
    code: record.code,
    quantity: record.quantity,
    source1_sigma: String(record.source1_sigma),
    source2_sigma: String(record.source2_sigma),
    alpha: String(record.alpha),
    n_consecutive: String(record.n_consecutive),
    tick_sec: String(record.tick_sec),
    drift_rate: String(record.drift_rate),
    width_margin: num(record.width_margin),
    mvr_sec: num(record.mvr_sec),
    delta_sec: num(record.delta_sec),
    requirement_text: record.requirement_text,
    notes: record.notes,
  }
}

function parseInteger(raw: string): number | null {
  const value = parseOptionalNumber(raw)
  if (value === null || !Number.isInteger(value)) return null
  return value
}

export function DetectorsTab({ projectId, canEdit }: DetectorsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage6Detector | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage6Detector | null>(null)
  const [form, setForm] = useState<DetectorForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])

  const recordsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'detectors'],
    queryFn: () => api.get<Stage6Detector[]>(`/projects/${projectId}/stage6/detectors`),
  })
  const records = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage6'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: Stage6Detector) => {
    setEditing(record)
    setForm(formFromRecord(record))
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage6Detector>(`/projects/${projectId}/stage6/detectors/${editing.id}`, body)
        : api.post<Stage6Detector>(`/projects/${projectId}/stage6/detectors`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Детектор обновлён' : 'Детектор добавлен')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить детектор'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage6/detectors/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Детектор удалён')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить детектор')
    },
  })

  const update = <K extends keyof DetectorForm>(key: K, value: DetectorForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    saveMutation.mutate({
      code: form.code.trim() || null,
      quantity: form.quantity.trim(),
      source1_sigma: parseOptionalNumber(form.source1_sigma),
      source2_sigma: parseOptionalNumber(form.source2_sigma),
      alpha: parseOptionalNumber(form.alpha),
      n_consecutive: parseInteger(form.n_consecutive),
      tick_sec: parseOptionalNumber(form.tick_sec),
      drift_rate: parseOptionalNumber(form.drift_rate),
      width_margin: parseOptionalNumber(form.width_margin),
      mvr_sec: parseOptionalNumber(form.mvr_sec),
      delta_sec: parseOptionalNumber(form.delta_sec),
      requirement_text: form.requirement_text,
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage6Detector>[] = [
    {
      key: 'code',
      header: 'Код / величина',
      render: (row) => (
        <div>
          <p className="font-mono text-xs">{row.code}</p>
          <p>{row.quantity || '–'}</p>
        </div>
      ),
      sortValue: (row) => `${row.code} ${row.quantity}`,
    },
    {
      key: 'sigma1',
      header: 'Источник 1 (σ₁)',
      render: (row) => formatNumber(row.source1_sigma, 3),
      sortValue: (row) => row.source1_sigma,
    },
    {
      key: 'sigma2',
      header: 'Источник 2 (σ₂)',
      render: (row) => formatNumber(row.source2_sigma, 3),
      sortValue: (row) => row.source2_sigma,
    },
    { key: 'alpha', header: 'α', render: (row) => row.alpha, sortValue: (row) => row.alpha },
    { key: 'n', header: 'n', render: (row) => row.n_consecutive, sortValue: (row) => row.n_consecutive },
    {
      key: 'threshold',
      header: 'Порог',
      render: (row) => formatNumber(row.threshold_value, 3),
      sortValue: (row) => row.threshold_value,
    },
    {
      key: 'time',
      header: 'Время обнаружения, с',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span>{formatNumber(row.detection_time_sec, 2)}</span>
          <Badge variant={row.condition_ok ? 'default' : 'destructive'}>
            {row.condition_ok ? 't_обн < МВР + Δ' : 'нарушено'}
          </Badge>
        </div>
      ),
      sortValue: (row) => row.detection_time_sec,
    },
    {
      key: 'drift',
      header: 'Смещение к моменту обнаружения',
      render: (row) => formatNumber(row.drift_at_detection, 3),
      sortValue: (row) => row.drift_at_detection,
    },
    {
      key: 'margin',
      header: 'Запас ширины',
      render: (row) => formatNumber(row.width_margin, 3),
      sortValue: (row) => row.width_margin,
    },
    {
      key: 'requirement',
      header: 'Требование',
      render: (row) => row.requirement_text || '–',
      sortValue: (row) => row.requirement_text,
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

  if (recordsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Детекторы рассогласования и подмены (форма 6.7)</CardTitle>
          <CardDescription>
            Порог = sqrt(χ² · (σ₁² + σ₂²)), χ² = 13,8 при α = 10⁻³. t_обн = порог / скорость увода
            + n · такт. Условие t_обн &lt; МВР + Δ. Смещение к моменту обнаружения должно быть
            меньше свободного запаса ширины; для ОА при малом запасе требуются три независимых
            источника.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={records}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по детекторам…"
            searchValue={(row) => [row.code, row.quantity, row.requirement_text].join(' ')}
            emptyTitle="Детекторы не заданы"
            emptyDescription="Добавьте детекторы рассогласования и подмены с расчётом порога и времени обнаружения."
            minWidthClassName="min-w-[1300px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить детектор
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Редактирование детектора ${editing.code}` : 'Новый детектор'}
            </DialogTitle>
            <DialogDescription>
              Форма 6.7. Порог, время обнаружения и смещение пересчитываются сервером при
              сохранении.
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
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Код детектора" htmlFor="stage6-detector-code" hint="Пусто – автоматически ДТ-NN">
                <Input
                  id="stage6-detector-code"
                  value={form.code}
                  onChange={(event) => update('code', event.target.value)}
                  placeholder="ДТ-01"
                />
              </FormField>
              <FormField label="Контролируемая величина" htmlFor="stage6-detector-quantity">
                <Input
                  id="stage6-detector-quantity"
                  value={form.quantity}
                  onChange={(event) => update('quantity', event.target.value)}
                  placeholder="Δx положения"
                />
              </FormField>
              <FormField label="α" htmlFor="stage6-detector-alpha">
                <Input
                  id="stage6-detector-alpha"
                  value={form.alpha}
                  onChange={(event) => update('alpha', event.target.value)}
                />
              </FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Источник 1 (σ₁)" htmlFor="stage6-detector-s1" required>
                <Input
                  id="stage6-detector-s1"
                  value={form.source1_sigma}
                  onChange={(event) => update('source1_sigma', event.target.value)}
                />
              </FormField>
              <FormField label="Источник 2 (σ₂)" htmlFor="stage6-detector-s2" required>
                <Input
                  id="stage6-detector-s2"
                  value={form.source2_sigma}
                  onChange={(event) => update('source2_sigma', event.target.value)}
                />
              </FormField>
              <FormField label="Число превышений n" htmlFor="stage6-detector-n">
                <Input
                  id="stage6-detector-n"
                  value={form.n_consecutive}
                  onChange={(event) => update('n_consecutive', event.target.value)}
                />
              </FormField>
              <FormField label="Такт, с" htmlFor="stage6-detector-tick">
                <Input
                  id="stage6-detector-tick"
                  value={form.tick_sec}
                  onChange={(event) => update('tick_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Скорость увода" htmlFor="stage6-detector-drift" required>
                <Input
                  id="stage6-detector-drift"
                  value={form.drift_rate}
                  onChange={(event) => update('drift_rate', event.target.value)}
                />
              </FormField>
              <FormField label="Свободный запас ширины" htmlFor="stage6-detector-margin">
                <Input
                  id="stage6-detector-margin"
                  value={form.width_margin}
                  onChange={(event) => update('width_margin', event.target.value)}
                />
              </FormField>
              <FormField label="МВР, с" htmlFor="stage6-detector-mvr" hint="Пусто – значение проекта">
                <Input
                  id="stage6-detector-mvr"
                  value={form.mvr_sec}
                  onChange={(event) => update('mvr_sec', event.target.value)}
                />
              </FormField>
              <FormField label="Запас Δ, с" htmlFor="stage6-detector-delta" hint="Пусто – значение проекта">
                <Input
                  id="stage6-detector-delta"
                  value={form.delta_sec}
                  onChange={(event) => update('delta_sec', event.target.value)}
                />
              </FormField>
            </div>
            <FormField label="Требование" htmlFor="stage6-detector-requirement">
              <Textarea
                id="stage6-detector-requirement"
                rows={2}
                value={form.requirement_text}
                onChange={(event) => update('requirement_text', event.target.value)}
              />
            </FormField>
            <FormField label="Примечание" htmlFor="stage6-detector-notes">
              <Input
                id="stage6-detector-notes"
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
                Рассчитать и сохранить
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
        title="Удалить детектор?"
        description={deleteTarget ? `Детектор ${deleteTarget.code} будет удалён.` : ''}
        confirmLabel="Удалить детектор"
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
