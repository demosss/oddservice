import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'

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
import type { FoCell, FoValidateResult, Stage4Function, TripPhase } from '@/types'

import { FoMatrixCell } from './FoMatrixCell'
import {
  DA_LABELS,
  DA_OPTIONS,
  FUNCTION_MODE_OPTIONS,
  VIOLATION_LABELS,
  isF6Function,
} from './stage4'

interface FoMatrixTabProps {
  projectId: number
  canEdit: boolean
}

const VIOLATION_CODES = ['Ф1', 'Ф2', 'Ф3', 'Ф4', 'Ф5', 'Ф6', 'Ф7']

function detailsFromCell(cell: FoCell) {
  return {
    backup_agent: cell.backup_agent,
    max_norm_mode: cell.max_norm_mode ?? '',
    correction: cell.correction,
    lnrn: cell.lnrn,
    da: cell.da ?? '',
    notes: cell.notes,
  }
}

export function FoMatrixTab({ projectId, canEdit }: FoMatrixTabProps) {
  const queryClient = useQueryClient()
  const [validation, setValidation] = useState<FoValidateResult | null>(null)
  const [detailsCell, setDetailsCell] = useState<FoCell | null>(null)
  const [form, setForm] = useState({
    backup_agent: '',
    max_norm_mode: '',
    correction: '',
    lnrn: '',
    da: '',
    notes: '',
  })
  const [formErrors, setFormErrors] = useState<string[]>([])

  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })
  const cellsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'fo-cells'],
    queryFn: () => api.get<FoCell[]>(`/projects/${projectId}/stage4/fo-cells`),
  })

  const functions = functionsQuery.data ?? []
  const phases = phasesQuery.data ?? []
  const cells = useMemo(() => cellsQuery.data ?? [], [cellsQuery.data])

  const cellsByPair = useMemo(() => {
    const map = new Map<string, FoCell>()
    for (const cell of cells) {
      map.set(`${cell.function_code}::${cell.phase_code}`, cell)
    }
    return map
  }, [cells])

  const staleCells = useMemo(() => cells.filter((cell) => cell.is_stale), [cells])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
  }

  const generateMutation = useMutation({
    mutationFn: () => api.post<{ created: number }>(`/projects/${projectId}/stage4/fo-cells/generate`),
    onSuccess: (result) => {
      invalidate()
      toast.success(
        result.created > 0
          ? `Создано недостающих клеток: ${result.created}`
          : 'Недостающих клеток нет',
      )
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось создать клетки')
    },
  })

  const validateMutation = useMutation({
    mutationFn: () => api.post<FoValidateResult>(`/projects/${projectId}/stage4/fo-cells/validate`),
    onSuccess: (result) => {
      setValidation(result)
      invalidate()
      toast.success(
        result.ok
          ? 'Нарушений ограничений О1–О7 нет'
          : `Найдено нарушений: ${result.violations.length}`,
      )
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось выполнить проверку')
    },
  })

  const patchMutation = useMutation({
    mutationFn: ({ cellId, body }: { cellId: number; body: Record<string, unknown> }) =>
      api.patch<FoCell>(`/stage4/fo-cells/${cellId}`, body),
    onSuccess: () => {
      invalidate()
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить клетку')
    },
  })

  useEffect(() => {
    if (!detailsCell) return
    setForm(detailsFromCell(detailsCell))
    setFormErrors([])
  }, [detailsCell])

  const detailsFunction = detailsCell
    ? functions.find((item) => item.code === detailsCell.function_code) ?? null
    : null
  const showDa = detailsCell
    ? isF6Function(
        detailsFunction?.name ?? '',
        detailsFunction?.typical_function ?? '',
        detailsCell.function_code,
      )
    : false

  const updateAgentOrMode = (cell: FoCell, body: { agent?: string; mode?: string }) => {
    patchMutation.mutate({ cellId: cell.id, body })
  }

  const saveDetails = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!detailsCell) return
    if (form.lnrn.trim()) {
      const normalized = form.lnrn.trim()
      if (!/^L[0-3]R[0-3]\*?$/.test(normalized)) {
        setFormErrors(['Уровень LnRn должен иметь вид L0R1 или L2R0* (уровни 0–3)'])
        return
      }
    }
    patchMutation.mutate(
      {
        cellId: detailsCell.id,
        body: {
          backup_agent: form.backup_agent.trim(),
          max_norm_mode: form.max_norm_mode || null,
          correction: form.correction.trim(),
          lnrn: form.lnrn.trim(),
          da: showDa ? form.da || null : detailsCell.da,
          notes: form.notes.trim(),
        },
      },
      {
        onSuccess: () => {
          toast.success('Поля клетки сохранены')
          setDetailsCell(null)
        },
        onError: (error) => {
          setFormErrors([
            error instanceof ApiError ? error.message : 'Не удалось сохранить клетку',
          ])
        },
      },
    )
  }

  const violationCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    if (validation) {
      for (const item of validation.violations) {
        for (const code of item.codes) {
          counts[code] = (counts[code] ?? 0) + 1
        }
      }
    } else {
      for (const cell of cells) {
        for (const code of cell.codes ?? []) {
          counts[code] = (counts[code] ?? 0) + 1
        }
        if (!cell.codes?.length && cell.violation_code) {
          counts[cell.violation_code] = (counts[cell.violation_code] ?? 0) + 1
        }
      }
    }
    return counts
  }, [cells, validation])

  const protocol = validation?.violations ?? []

  const protocolColumns: DataTableColumn<{
    function_code: string
    phase_code: string
    codes: string[]
    messages: string[]
  }>[] = [
    {
      key: 'function',
      header: 'Функция',
      render: (row) => <span className="font-mono">{row.function_code}</span>,
      sortValue: (row) => row.function_code,
    },
    {
      key: 'phase',
      header: 'Фаза',
      render: (row) => <span className="font-mono">{row.phase_code}</span>,
      sortValue: (row) => row.phase_code,
    },
    {
      key: 'codes',
      header: 'Коды',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.codes.map((code) => (
            <Badge key={code} variant="destructive">
              {code}
            </Badge>
          ))}
        </div>
      ),
      sortValue: (row) => row.codes.join(','),
    },
    {
      key: 'messages',
      header: 'Сообщения',
      render: (row) => (
        <ul className="space-y-0.5 text-xs">
          {row.messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ),
      sortValue: (row) => row.messages.join(' '),
    },
  ]

  if (functionsQuery.isLoading || phasesQuery.isLoading || cellsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Матрица ФО₀ и проверка ограничений О1–О7</h2>
        <p className="text-sm text-muted-foreground">
          Форма 4.7. Для каждой пары «функция × фаза» назначьте агента и режим управления.
          Исправляйте нарушения только понижением режима или сменой агента.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Действия</CardTitle>
          <CardDescription>
            Создание недостающих клеток заполняет агента по этапу исполнения и режим ВЫКЛ.
            Проверка записывает код первого нарушения в клетку.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          {canEdit ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={generateMutation.isPending}
                onClick={() => generateMutation.mutate()}
              >
                {generateMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                Создать недостающие клетки
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={validateMutation.isPending}
                onClick={() => validateMutation.mutate()}
              >
                {validateMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldAlert className="h-4 w-4" />
                )}
                Проверить ограничения
              </Button>
            </>
          ) : null}
          {validation ? (
            validation.ok ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                Нарушений О1–О7 нет
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4" />
                Нарушений: {validation.violations.length}
              </span>
            )
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Матрица «функция × фаза»</CardTitle>
          <CardDescription>
            Строки – функции, столбцы – фазы этапа 3. Красная рамка и бейдж показывают нарушение
            ограничений О1–О7.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {functions.length === 0 || phases.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Для построения матрицы задайте функции (форма 4.1) и фазы (этап 3).
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-muted/40">
                    <th className="sticky left-0 z-10 min-w-[200px] border-b border-r bg-muted/40 px-3 py-2 text-left font-medium">
                      Функция
                    </th>
                    {phases.map((phase) => (
                      <th
                        key={phase.code}
                        className="min-w-[200px] border-b px-3 py-2 text-left font-medium"
                      >
                        <span className="font-mono">{phase.code}</span> – {phase.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {functions.map((fn) => (
                    <tr key={fn.code} className="align-top">
                      <th className="sticky left-0 z-10 border-b border-r bg-background px-3 py-2 text-left align-top font-normal">
                        <div className="font-mono text-xs text-muted-foreground">{fn.code}</div>
                        <div className="font-medium">{fn.name}</div>
                        {fn.is_critical ? (
                          <Badge variant="outline" className="mt-1">
                            Критичная
                          </Badge>
                        ) : null}
                      </th>
                      {phases.map((phase) => {
                        const applicable =
                          !fn.phase_codes?.length || fn.phase_codes.includes(phase.code)
                        if (!applicable) {
                          return (
                            <td
                              key={phase.code}
                              className="border-b px-3 py-2 text-center text-muted-foreground"
                            >
                              –
                            </td>
                          )
                        }
                        const cell =
                          cellsByPair.get(`${fn.code}::${phase.code}`) ?? null
                        return (
                          <td key={phase.code} className="border-b p-2 align-top">
                            <FoMatrixCell
                              cell={cell}
                              functionCode={fn.code}
                              phaseCode={phase.code}
                              canEdit={canEdit}
                              onChangeAgent={(agent) =>
                                cell && updateAgentOrMode(cell, { agent })
                              }
                              onChangeMode={(mode) =>
                                cell && updateAgentOrMode(cell, { mode })
                              }
                              onOpenDetails={() => cell && setDetailsCell(cell)}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {staleCells.length > 0 ? (
        <Alert>
          <AlertTitle>Устаревшие клетки</AlertTitle>
          <AlertDescription>
            Клетки, не соответствующие текущим функциям и фазам, помечены как устаревшие и не
            удаляются автоматически. Устаревших клеток: {staleCells.length}.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Сводка нарушений по ограничениям О1–О7</CardTitle>
          <CardDescription>
            Коды Ф1–Ф7 соответствуют ограничениям О1–О7. Исправление фиксируется в поле
            «Исправление» клетки.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1.5 text-sm">
            {VIOLATION_CODES.map((code) => {
              const count = violationCounts[code] ?? 0
              return (
                <li
                  key={code}
                  className={count > 0 ? 'text-destructive' : 'text-muted-foreground'}
                >
                  <span className="font-mono font-medium">{code}</span> – {VIOLATION_LABELS[code]}.
                  Нарушений: {count}.
                </li>
              )
            })}
          </ul>
        </CardContent>
      </Card>

      {validation ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Протокол проверки О1–О7</CardTitle>
            <CardDescription>
              Проверка {validation.ok ? 'пройдена' : 'выявила нарушения'}. Всего записей с
              нарушениями: {protocol.length}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DataTable
              data={protocol}
              columns={protocolColumns}
              getRowKey={(row) => `${row.function_code}::${row.phase_code}`}
              searchPlaceholder="Поиск по протоколу…"
              searchValue={(row) =>
                [row.function_code, row.phase_code, row.codes.join(' '), row.messages.join(' ')].join(' ')
              }
              emptyTitle="Нарушений нет"
              emptyDescription="Ограничения О1–О7 выполнены для всех клеток матрицы ФО₀."
            />
          </CardContent>
        </Card>
      ) : null}

      <Dialog
        open={detailsCell !== null}
        onOpenChange={(open) => {
          if (!open) setDetailsCell(null)
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Поля клетки {detailsCell?.function_code} на фазе {detailsCell?.phase_code}
            </DialogTitle>
            <DialogDescription>
              Форма 4.7. Резервный агент, наибольший режим по норме, LnRn, степень
              автоматизации и исправление нарушения.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveDetails} className="space-y-4" noValidate>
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
              <FormField label="Резервный агент" htmlFor="fo-backup-agent">
                <Input
                  id="fo-backup-agent"
                  value={form.backup_agent}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, backup_agent: event.target.value }))
                  }
                  placeholder="A, R, L или E"
                />
              </FormField>
              <FormField label="Наибольший режим по норме" htmlFor="fo-max-norm">
                <Select
                  id="fo-max-norm"
                  value={form.max_norm_mode}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, max_norm_mode: event.target.value }))
                  }
                >
                  <option value="">Не ограничен</option>
                  {FUNCTION_MODE_OPTIONS.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="LnRn" htmlFor="fo-lnrn" hint="Например, L0R1 или L2R0*.">
                <Input
                  id="fo-lnrn"
                  value={form.lnrn}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, lnrn: event.target.value }))
                  }
                  placeholder="L0R1"
                />
              </FormField>
              {showDa ? (
                <FormField label="Степень автоматизации DA" htmlFor="fo-da">
                  <Select
                    id="fo-da"
                    value={form.da}
                    onChange={(event) =>
                      setForm((previous) => ({ ...previous, da: event.target.value }))
                    }
                  >
                    <option value="">Не назначена</option>
                    {DA_OPTIONS.map((da) => (
                      <option key={da} value={da}>
                        {DA_LABELS[da]}
                      </option>
                    ))}
                  </Select>
                </FormField>
              ) : null}
            </div>
            <FormField
              label="Исправление"
              htmlFor="fo-correction"
              hint="Например: режим понижен до КУ, агент заменён на L."
            >
              <Textarea
                id="fo-correction"
                rows={2}
                value={form.correction}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, correction: event.target.value }))
                }
              />
            </FormField>
            <FormField label="Примечания" htmlFor="fo-notes">
              <Textarea
                id="fo-notes"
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
                onClick={() => setDetailsCell(null)}
                disabled={patchMutation.isPending}
              >
                Отмена
              </Button>
              <Button type="submit" disabled={patchMutation.isPending}>
                {patchMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Сохранить
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
