import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type {
  OperationModeRequirement,
  Stage4Function,
  Stage4FunctionMode,
  TripPhase,
} from '@/types'

import { FUNCTION_MODE_OPTIONS } from './stage4'

interface OperationModesTabProps {
  projectId: number
  canEdit: boolean
}

const emptyForm = {
  phase_code: '',
  lnrn_l: '0',
  lnrn_r: '0',
  lnrn_star: false,
  responsible_for_vehicle: '',
  onboard_requirements: '',
  external_requirements: '',
  compliance_norm: '',
  notes: '',
}

function parseLnrn(lnrn: string): { l: string; r: string; star: boolean } {
  const match = /^L([0-3])R([0-3])(\*?)$/.exec(lnrn)
  if (!match) return { l: '0', r: '0', star: false }
  return { l: match[1], r: match[2], star: match[3] === '*' }
}

export function OperationModesTab({ projectId, canEdit }: OperationModesTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<OperationModeRequirement | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OperationModeRequirement | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [functionModes, setFunctionModes] = useState<Record<string, Stage4FunctionMode>>({})
  const [errors, setErrors] = useState<string[]>([])

  const modesQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'operation-modes'],
    queryFn: () => api.get<OperationModeRequirement[]>(`/projects/${projectId}/stage4/operation-modes`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })

  const records = useMemo(() => modesQuery.data ?? [], [modesQuery.data])
  const functionList = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])
  const phaseList = useMemo(() => phasesQuery.data ?? [], [phasesQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm({ ...emptyForm, phase_code: phaseList[0]?.code ?? '' })
    setFunctionModes({})
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: OperationModeRequirement) => {
    setEditing(record)
    const parsed = parseLnrn(record.lnrn)
    setForm({
      phase_code: record.phase_code,
      lnrn_l: parsed.l,
      lnrn_r: parsed.r,
      lnrn_star: parsed.star,
      responsible_for_vehicle: record.responsible_for_vehicle,
      onboard_requirements: record.onboard_requirements,
      external_requirements: record.external_requirements,
      compliance_norm: record.compliance_norm,
      notes: record.notes,
    })
    setFunctionModes({ ...(record.function_modes ?? {}) })
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<OperationModeRequirement>(`/stage4/operation-modes/${editing.id}`, body)
        : api.post<OperationModeRequirement>(`/projects/${projectId}/stage4/operation-modes`, body),
    onSuccess: () => {
      invalidate()
      toast.success(editing ? 'Режим эксплуатации обновлён' : 'Режим эксплуатации добавлен')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить режим эксплуатации'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage4/operation-modes/${id}`),
    onSuccess: () => {
      setDeleteTarget(null)
      invalidate()
      toast.success('Режим эксплуатации удалён')
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить запись')
    },
  })

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.phase_code) {
      setErrors(['Укажите фазу'])
      return
    }
    const lnrn = `L${form.lnrn_l}R${form.lnrn_r}${form.lnrn_star ? '*' : ''}`
    const modes: Record<string, string> = {}
    for (const [code, mode] of Object.entries(functionModes)) {
      if (mode) modes[code] = mode
    }
    saveMutation.mutate({
      phase_code: form.phase_code,
      function_modes: modes,
      lnrn,
      responsible_for_vehicle: form.responsible_for_vehicle.trim(),
      onboard_requirements: form.onboard_requirements.trim(),
      external_requirements: form.external_requirements.trim(),
      compliance_norm: form.compliance_norm.trim(),
      notes: form.notes.trim(),
    })
  }

  const columns: DataTableColumn<OperationModeRequirement>[] = [
    {
      key: 'phase',
      header: 'Фаза',
      render: (row) => <span className="font-mono">{row.phase_code}</span>,
      sortValue: (row) => row.phase_code,
    },
    {
      key: 'function_modes',
      header: 'Режимы управления функциями',
      render: (row) => {
        const entries = Object.entries(row.function_modes ?? {})
        if (!entries.length) return '–'
        return (
          <div className="flex flex-wrap gap-1">
            {entries.map(([code, mode]) => (
              <Badge key={code} variant="secondary">
                <span className="font-mono">{code}</span>: {mode}
              </Badge>
            ))}
          </div>
        )
      },
      sortValue: (row) =>
        Object.entries(row.function_modes ?? {})
          .map(([code, mode]) => `${code}:${mode}`)
          .join(' '),
    },
    {
      key: 'lnrn',
      header: 'LnRn',
      render: (row) => <span className="font-mono">{row.lnrn || '–'}</span>,
      sortValue: (row) => row.lnrn,
    },
    {
      key: 'responsible',
      header: 'Ответственный за транспортное средство',
      render: (row) => row.responsible_for_vehicle || '–',
      sortValue: (row) => row.responsible_for_vehicle,
    },
    {
      key: 'onboard',
      header: 'Требования к персоналу на борту',
      render: (row) => row.onboard_requirements || '–',
      sortValue: (row) => row.onboard_requirements,
    },
    {
      key: 'external',
      header: 'Требования к внешнему персоналу',
      render: (row) => row.external_requirements || '–',
      sortValue: (row) => row.external_requirements,
    },
    {
      key: 'compliance',
      header: 'Соответствие нормам (этап 2)',
      render: (row) => row.compliance_norm || '–',
      sortValue: (row) => row.compliance_norm,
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
            aria-label={`Изменить режим эксплуатации фазы ${row.phase_code}`}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDeleteTarget(row)}
            aria-label={`Удалить режим эксплуатации фазы ${row.phase_code}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Режим эксплуатации и требования к персоналу</h2>
        <p className="text-sm text-muted-foreground">
          Форма 4.10. Для каждой фазы задайте сочетание режимов функций, уровень LnRn,
          ответственного за транспортное средство и требования к персоналу.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Режим эксплуатации по фазам (форма 4.10)</CardTitle>
          <CardDescription>
            Уровень присутствия человека на борту L и в удалённом центре R: 0 – нет, 1 – резерв,
            2 – на посту, 3 – управляет. Звёздочка отмечает ответственный пост.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={records}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по фазам…"
            searchValue={(row) =>
              [row.phase_code, row.lnrn, row.responsible_for_vehicle, row.compliance_norm].join(' ')
            }
            emptyTitle="Режим эксплуатации не определён"
            emptyDescription="Добавьте запись для каждой фазы этапа 3."
            minWidthClassName="min-w-[1200px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить режим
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
              {editing
                ? `Редактирование режима фазы ${editing.phase_code}`
                : 'Новый режим эксплуатации'}
            </DialogTitle>
            <DialogDescription>
              Форма 4.10. Уровень LnRn и ответственный за транспортное средство обязательны для
              выполнения критерия К8.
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
              <FormField label="Фаза" htmlFor="opmode-phase" required>
                <Select
                  id="opmode-phase"
                  value={form.phase_code}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, phase_code: event.target.value }))
                  }
                >
                  <option value="">– выберите фазу –</option>
                  {phaseList.map((phase) => (
                    <option key={phase.code} value={phase.code}>
                      {phase.code} – {phase.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <div className="space-y-2">
                <p className="text-sm font-medium">LnRn</p>
                <div className="flex flex-wrap items-end gap-2">
                  <FormField label="L" htmlFor="opmode-l">
                    <Select
                      id="opmode-l"
                      value={form.lnrn_l}
                      onChange={(event) =>
                        setForm((previous) => ({ ...previous, lnrn_l: event.target.value }))
                      }
                    >
                      {['0', '1', '2', '3'].map((value) => (
                        <option key={value} value={value}>
                          L{value}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField label="R" htmlFor="opmode-r">
                    <Select
                      id="opmode-r"
                      value={form.lnrn_r}
                      onChange={(event) =>
                        setForm((previous) => ({ ...previous, lnrn_r: event.target.value }))
                      }
                    >
                      {['0', '1', '2', '3'].map((value) => (
                        <option key={value} value={value}>
                          R{value}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <label className="inline-flex items-center gap-2 pb-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-input"
                      checked={form.lnrn_star}
                      onChange={(event) =>
                        setForm((previous) => ({
                          ...previous,
                          lnrn_star: event.target.checked,
                        }))
                      }
                    />
                    Ответственный пост (*)
                  </label>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Режимы управления функциями</p>
              {functionList.length === 0 ? (
                <p className="text-sm text-muted-foreground">Функции не заданы.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {functionList.map((fn) => (
                    <FormField key={fn.code} label={`${fn.code} – ${fn.name}`} htmlFor={`opmode-${fn.code}`}>
                      <Select
                        id={`opmode-${fn.code}`}
                        value={functionModes[fn.code] ?? ''}
                        onChange={(event) =>
                          setFunctionModes((previous) => ({
                            ...previous,
                            [fn.code]: event.target.value as Stage4FunctionMode,
                          }))
                        }
                      >
                        <option value="">– не задан –</option>
                        {FUNCTION_MODE_OPTIONS.map((mode) => (
                          <option key={mode} value={mode}>
                            {mode}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  ))}
                </div>
              )}
            </div>

            <FormField label="Ответственный за транспортное средство" htmlFor="opmode-responsible" required>
              <Input
                id="opmode-responsible"
                value={form.responsible_for_vehicle}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    responsible_for_vehicle: event.target.value,
                  }))
                }
                placeholder="Капитан на борту или оператор центра"
              />
            </FormField>
            <FormField label="Требования к персоналу на борту" htmlFor="opmode-onboard">
              <Textarea
                id="opmode-onboard"
                rows={2}
                value={form.onboard_requirements}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    onboard_requirements: event.target.value,
                  }))
                }
              />
            </FormField>
            <FormField label="Требования к внешнему персоналу" htmlFor="opmode-external">
              <Textarea
                id="opmode-external"
                rows={2}
                value={form.external_requirements}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    external_requirements: event.target.value,
                  }))
                }
              />
            </FormField>
            <FormField label="Соответствие нормам (этап 2)" htmlFor="opmode-compliance">
              <Textarea
                id="opmode-compliance"
                rows={2}
                value={form.compliance_norm}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, compliance_norm: event.target.value }))
                }
              />
            </FormField>
            <FormField label="Примечания" htmlFor="opmode-notes">
              <Textarea
                id="opmode-notes"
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
                Сохранить режим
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
        title="Удалить режим эксплуатации?"
        description={
          deleteTarget
            ? `Режим эксплуатации фазы ${deleteTarget.phase_code} будет удалён.`
            : ''
        }
        confirmLabel="Удалить режим"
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
