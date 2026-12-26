import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Wand2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import type {
  Stage4Function,
  Stage7ComposeResult,
  Stage7PueCell,
  TripPhase,
} from '@/types'

import {
  AGENT_OPTIONS,
  MODE_AREA_LABELS,
  MODE_AREA_OPTIONS,
  formatWhole,
} from './stage7'

interface PueTabProps {
  projectId: number
  canEdit: boolean
}

interface CellForm {
  phase_code: string
  situation_text: string
  function_code: string
  agent: string
  mode_area: string
  notes: string
}

function emptyForm(): CellForm {
  return {
    phase_code: '',
    situation_text: 'Штатная ситуация',
    function_code: '',
    agent: 'A',
    mode_area: 'ooa',
    notes: '',
  }
}

export function PueTab({ projectId, canEdit }: PueTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage7PueCell | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage7PueCell | null>(null)
  const [form, setForm] = useState<CellForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])
  const [composeResult, setComposeResult] = useState<Stage7ComposeResult | null>(null)

  const cellsQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'pue-cells'],
    queryFn: () => api.get<Stage7PueCell[]>(`/projects/${projectId}/stage7/pue-cells`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })

  const cells = useMemo(() => cellsQuery.data ?? [], [cellsQuery.data])
  const phases = useMemo(() => phasesQuery.data ?? [], [phasesQuery.data])
  const functions = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }

  const composeMutation = useMutation({
    mutationFn: () =>
      api.post<Stage7ComposeResult>(`/projects/${projectId}/stage7/pue-cells/compose`),
    onSuccess: (result) => {
      setComposeResult(result)
      invalidate()
      if (result.y1_ok && result.y2_ok) {
        toast.success(`ПУЭ скомпонована: клеток ${result.cells_count}`)
      } else {
        toast.warning('Композиция выполнена, есть нарушения У1–У2')
      }
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось выполнить композицию')
    },
  })

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage7PueCell>(`/projects/${projectId}/stage7/pue-cells/${editing.id}`, body)
        : api.post<Stage7PueCell>(`/projects/${projectId}/stage7/pue-cells`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Клетка ПУЭ обновлена' : 'Клетка ПУЭ создана')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить клетку'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage7/pue-cells/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Клетка ПУЭ удалена')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить клетку')
    },
  })

  const openCreate = () => {
    setEditing(null)
    setForm({
      ...emptyForm(),
      phase_code: phases[0]?.code ?? '',
      function_code: functions[0]?.code ?? '',
    })
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (cell: Stage7PueCell) => {
    setEditing(cell)
    setForm({
      phase_code: cell.phase_code,
      situation_text: cell.situation_text,
      function_code: cell.function_code,
      agent: cell.agent,
      mode_area: cell.mode_area,
      notes: cell.notes,
    })
    setErrors([])
    setDialogOpen(true)
  }

  const update = <K extends keyof CellForm>(key: K, value: CellForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.phase_code.trim() || !form.function_code.trim()) {
      setErrors(['Укажите фазу и функцию'])
      return
    }
    saveMutation.mutate({
      phase_code: form.phase_code.trim(),
      situation_text: form.situation_text.trim(),
      function_code: form.function_code.trim(),
      agent: form.agent,
      mode_area: form.mode_area,
      notes: form.notes,
    })
  }

  const columns: DataTableColumn<Stage7PueCell>[] = [
    {
      key: 'phase',
      header: 'Фаза',
      render: (row) => row.phase_code,
      sortValue: (row) => row.phase_code,
    },
    {
      key: 'situation',
      header: 'Ситуация',
      render: (row) => row.situation_text || '–',
      sortValue: (row) => row.situation_text,
    },
    {
      key: 'function',
      header: 'Функция',
      render: (row) => row.function_code,
      sortValue: (row) => row.function_code,
    },
    {
      key: 'agent',
      header: 'Агент',
      render: (row) => row.agent || '–',
      sortValue: (row) => row.agent,
    },
    {
      key: 'mode_area',
      header: 'Режим (область)',
      render: (row) => row.mode_area_label || MODE_AREA_LABELS[row.mode_area] || row.mode_area,
      sortValue: (row) => row.mode_area,
    },
    {
      key: 'system_mode',
      header: 'Режим системы',
      render: (row) => (
        <Badge variant={row.system_mode === 'ОА' ? 'default' : 'secondary'}>
          {row.system_mode || '–'}
        </Badge>
      ),
      sortValue: (row) => row.system_mode,
    },
    {
      key: 'ksr',
      header: 'КСР системы, с',
      render: (row) => formatWhole(row.ksr_system_sec),
      sortValue: (row) => row.ksr_system_sec,
    },
    {
      key: 'y1',
      header: 'У1',
      render: (row) => (
        <Badge variant={row.y1_ok ? 'default' : 'destructive'}>
          {row.y1_ok ? 'да' : 'нет'}
        </Badge>
      ),
      sortValue: (row) => (row.y1_ok ? 1 : 0),
    },
    {
      key: 'y2',
      header: 'У2',
      render: (row) => (
        <Badge variant={row.y2_ok ? 'default' : 'destructive'}>
          {row.y2_ok ? 'да' : 'нет'}
        </Badge>
      ),
      sortValue: (row) => (row.y2_ok ? 1 : 0),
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

  if (cellsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Композиция ПУЭ (форма 7.1)</CardTitle>
              <CardDescription>
                ООА → ОА, ОЭП вне ООА → КУ или НУ по ФО₀, вне ОЭП → ВЫКЛ и переход в резервное
                состояние. Применяется правило самой строгой функции, КСР системы – минимум КСР
                функций.
              </CardDescription>
            </div>
            {canEdit ? (
              <Button
                type="button"
                size="sm"
                onClick={() => composeMutation.mutate()}
                disabled={composeMutation.isPending}
              >
                {composeMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Wand2 className="h-4 w-4" />
                )}
                Скомпоновать ПУЭ
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {composeResult ? (
            <>
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge variant="secondary">Фаз: {composeResult.phases_count}</Badge>
                <Badge variant="secondary">Клеток: {composeResult.cells_count}</Badge>
                <Badge
                  variant={composeResult.y1_ok ? 'default' : 'destructive'}
                  data-testid="pue-y1-status"
                >
                  У1: {composeResult.y1_ok ? 'выполнено' : 'нарушено'}
                </Badge>
                <Badge
                  variant={composeResult.y2_ok ? 'default' : 'destructive'}
                  data-testid="pue-y2-status"
                >
                  У2: {composeResult.y2_ok ? 'выполнено' : 'нарушено'}
                </Badge>
              </div>
              {composeResult.violations.length > 0 ? (
                <Alert variant="destructive">
                  <AlertTitle>Нарушения У1–У2</AlertTitle>
                  <AlertDescription>
                    <ul className="list-inside list-disc space-y-0.5">
                      {composeResult.violations.map((item, index) => (
                        <li key={`${item.code}-${index}`}>{item.message}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Нажмите «Скомпоновать ПУЭ», чтобы рассчитать режимы и КСР системы по данным ФО₀ и ООА
              этапа 5.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Клетки ПУЭ</CardTitle>
          <CardDescription>
            Фаза, ситуация, функция, агент, область режима, режим системы, КСР системы и проверки
            У1–У2.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={cells}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по клеткам ПУЭ…"
            searchValue={(row) =>
              [row.phase_code, row.situation_text, row.function_code, row.agent].join(' ')
            }
            emptyTitle="Клетки ПУЭ не заданы"
            emptyDescription="Выполните композицию ПУЭ или добавьте клетку вручную."
            minWidthClassName="min-w-[1100px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить клетку
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Редактирование клетки ПУЭ' : 'Новая клетка ПУЭ'}</DialogTitle>
            <DialogDescription>
              Форма 7.1. Укажите фазу, ситуацию, функцию, агента и область режима.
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
              <FormField label="Фаза" htmlFor="stage7-pue-phase" required>
                <Select
                  id="stage7-pue-phase"
                  value={form.phase_code}
                  onChange={(event) => update('phase_code', event.target.value)}
                >
                  <option value="">Выберите фазу</option>
                  {phases.map((phase) => (
                    <option key={phase.code} value={phase.code}>
                      {phase.code} – {phase.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Ситуация (условия)" htmlFor="stage7-pue-situation">
                <Input
                  id="stage7-pue-situation"
                  value={form.situation_text}
                  onChange={(event) => update('situation_text', event.target.value)}
                />
              </FormField>
              <FormField label="Функция" htmlFor="stage7-pue-function" required>
                <Select
                  id="stage7-pue-function"
                  value={form.function_code}
                  onChange={(event) => update('function_code', event.target.value)}
                >
                  <option value="">Выберите функцию</option>
                  {functions.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} – {item.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Агент" htmlFor="stage7-pue-agent">
                <Select
                  id="stage7-pue-agent"
                  value={form.agent}
                  onChange={(event) => update('agent', event.target.value)}
                >
                  {AGENT_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Режим (область)" htmlFor="stage7-pue-area">
                <Select
                  id="stage7-pue-area"
                  value={form.mode_area}
                  onChange={(event) => update('mode_area', event.target.value)}
                >
                  {MODE_AREA_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {MODE_AREA_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Примечание" htmlFor="stage7-pue-notes">
              <Textarea
                id="stage7-pue-notes"
                rows={2}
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
                Сохранить клетку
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
        title="Удалить клетку ПУЭ?"
        description={
          deleteTarget
            ? `Клетка ${deleteTarget.function_code} на фазе ${deleteTarget.phase_code} будет удалена.`
            : ''
        }
        confirmLabel="Удалить клетку"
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
