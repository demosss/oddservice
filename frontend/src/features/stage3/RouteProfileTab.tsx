import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { term } from '@/lib/terms'
import type { RouteProfileCell } from '@/types'

import { formatCellValue, parseCellValue, parseJsonObject, toJsonText } from './stage3'

interface RouteProfileTabProps {
  projectId: number
  canEdit: boolean
  lMin: number | null
  deltaS: number | null
  terms: Record<string, string>
}

interface CellDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: RouteProfileCell | null
}

function CellDialog({ open, onOpenChange, projectId, initial }: CellDialogProps) {
  const queryClient = useQueryClient()
  const [cellNumber, setCellNumber] = useState('1')
  const [startPos, setStartPos] = useState('0')
  const [endPos, setEndPos] = useState('100')
  const [factor, setFactor] = useState('основной')
  const [attributeCode, setAttributeCode] = useState('')
  const [referenceValue, setReferenceValue] = useState('')
  const [transferCoefficient, setTransferCoefficient] = useState('')
  const [designValue, setDesignValue] = useState('')
  const [mandatoryPoint, setMandatoryPoint] = useState(false)
  const [source, setSource] = useState('')
  const [sourceDate, setSourceDate] = useState('')
  const [interpolation, setInterpolation] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setCellNumber(String(initial.cell_number))
      setStartPos(String(initial.start_pos))
      setEndPos(String(initial.end_pos))
      setFactor(initial.factor)
      setAttributeCode(initial.attribute_code)
      setReferenceValue(formatCellValue(initial.reference_value))
      setTransferCoefficient(
        initial.transfer_coefficient === null ? '' : String(initial.transfer_coefficient),
      )
      setDesignValue(initial.design_value === null ? '' : toJsonText(initial.design_value))
      setMandatoryPoint(initial.mandatory_point)
      setSource(initial.source)
      setSourceDate(initial.source_date ?? '')
      setInterpolation(initial.interpolation)
    } else {
      setCellNumber('1')
      setStartPos('0')
      setEndPos('100')
      setFactor('основной')
      setAttributeCode('')
      setReferenceValue('')
      setTransferCoefficient('')
      setDesignValue('')
      setMandatoryPoint(false)
      setSource('')
      setSourceDate('')
      setInterpolation(false)
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>): Promise<unknown> =>
      initial
        ? api.patch<RouteProfileCell>(`/stage3/route-profile/${initial.id}`, body)
        : api.post<RouteProfileCell[]>(`/projects/${projectId}/stage3/route-profile`, [body]),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? 'Ячейка профиля обновлена' : 'Ячейка профиля добавлена')
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить ячейку профиля'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: string[] = []
    if (!attributeCode.trim()) nextErrors.push('Укажите код атрибута')
    let parsedDesign: unknown = null
    if (designValue.trim()) {
      const parsed = parseJsonObject(designValue)
      if (parsed === null && designValue.trim() !== '') {
        try {
          parsedDesign = JSON.parse(designValue)
        } catch {
          nextErrors.push('Значения при расчётных факторах должны быть корректным JSON')
        }
      } else {
        parsedDesign = parsed
      }
    }
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    saveMutation.mutate({
      cell_number: Number(cellNumber) || 0,
      start_pos: Number(startPos) || 0,
      end_pos: Number(endPos) || 0,
      factor: factor.trim() || 'основной',
      attribute_code: attributeCode.trim(),
      reference_value: parseCellValue(referenceValue),
      transfer_coefficient: transferCoefficient.trim() === '' ? null : Number(transferCoefficient),
      design_value: parsedDesign,
      mandatory_point: mandatoryPoint,
      source: source.trim(),
      source_date: sourceDate || null,
      interpolation,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование атрибута ${initial.attribute_code}` : 'Новый атрибут ячейки'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.4. Атрибуты, меняющиеся вдоль маршрута: глубина, ширина, радиус, течение, вид
            акватории, тип русла, режим движения, зона обслуживания.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>Проверьте форму</AlertTitle>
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
            <FormField label="Номер ячейки" htmlFor="cell-number" required>
              <Input
                id="cell-number"
                type="number"
                min={1}
                value={cellNumber}
                onChange={(event) => setCellNumber(event.target.value)}
              />
            </FormField>
            <FormField label="Начало ячейки" htmlFor="cell-start" required>
              <Input
                id="cell-start"
                type="number"
                step="any"
                value={startPos}
                onChange={(event) => setStartPos(event.target.value)}
              />
            </FormField>
            <FormField label="Конец ячейки" htmlFor="cell-end" required>
              <Input
                id="cell-end"
                type="number"
                step="any"
                value={endPos}
                onChange={(event) => setEndPos(event.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Расчётный фактор" htmlFor="cell-factor" hint="Например, «основной», «высокий уровень воды».">
              <Input
                id="cell-factor"
                value={factor}
                onChange={(event) => setFactor(event.target.value)}
              />
            </FormField>
            <FormField label="Код атрибута" htmlFor="cell-attribute" required>
              <Input
                id="cell-attribute"
                value={attributeCode}
                onChange={(event) => setAttributeCode(event.target.value)}
                placeholder="C1.depth"
              />
            </FormField>
            <FormField label="Значение при опорном факторе ξ₀" htmlFor="cell-reference">
              <Input
                id="cell-reference"
                value={referenceValue}
                onChange={(event) => setReferenceValue(event.target.value)}
              />
            </FormField>
            <FormField label="Коэффициент передачи" htmlFor="cell-transfer">
              <Input
                id="cell-transfer"
                type="number"
                step="any"
                value={transferCoefficient}
                onChange={(event) => setTransferCoefficient(event.target.value)}
              />
            </FormField>
          </div>

          <FormField
            label="Значения при расчётных факторах (JSON)"
            htmlFor="cell-design"
            hint={'Табличное задание: например, {"высокий уровень": 12.5}.'}
          >
            <Textarea
              id="cell-design"
              rows={3}
              value={designValue}
              onChange={(event) => setDesignValue(event.target.value)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Источник" htmlFor="cell-source">
              <Input
                id="cell-source"
                value={source}
                onChange={(event) => setSource(event.target.value)}
              />
            </FormField>
            <FormField label="Дата источника" htmlFor="cell-source-date">
              <Input
                id="cell-source-date"
                type="date"
                value={sourceDate}
                onChange={(event) => setSourceDate(event.target.value)}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={mandatoryPoint}
                onChange={(event) => setMandatoryPoint(event.target.checked)}
              />
              Обязательная точка
            </label>
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={interpolation}
                onChange={(event) => setInterpolation(event.target.checked)}
              />
              Значение получено интерполяцией
            </label>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saveMutation.isPending}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить атрибут
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function RouteProfileTab({
  projectId,
  canEdit,
  lMin,
  deltaS,
  terms,
}: RouteProfileTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<RouteProfileCell | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<RouteProfileCell | null>(null)

  const cellsQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'route-profile'],
    queryFn: () =>
      api.get<RouteProfileCell[]>(`/projects/${projectId}/stage3/route-profile`),
  })

  const cells = useMemo(() => cellsQuery.data ?? [], [cellsQuery.data])
  const groups = useMemo(() => {
    const map = new Map<string, RouteProfileCell[]>()
    for (const cell of cells) {
      const key = `${cell.factor}::${cell.cell_number}`
      const list = map.get(key) ?? []
      list.push(cell)
      map.set(key, list)
    }
    return [...map.entries()]
      .map(([key, rows]) => ({
        key,
        factor: rows[0].factor,
        cellNumber: rows[0].cell_number,
        start: rows[0].start_pos,
        end: rows[0].end_pos,
        mandatory: rows.some((row) => row.mandatory_point),
        rows: rows.sort((a, b) => a.attribute_code.localeCompare(b.attribute_code)),
      }))
      .sort(
        (a, b) =>
          a.factor.localeCompare(b.factor) || a.cellNumber - b.cellNumber,
      )
  }, [cells])

  const deltaExceeded = lMin !== null && deltaS !== null && deltaS > lMin / 4 + 1e-9

  const deleteMutation = useMutation({
    mutationFn: (cellId: number) => api.delete(`/stage3/route-profile/${cellId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Атрибут ячейки удалён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить атрибут ячейки',
      )
    },
  })

  if (cellsQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Профиль параметров вдоль {term(terms, 'route')} (форма 3.4)
          </CardTitle>
          <CardDescription>
            Значения вдоль {term(terms, 'route')} по ячейкам шага Δs при опорном и расчётных
            значениях внешних факторов. Для каждого значения указывайте источник и дату.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-md border px-3 py-2 text-sm">
              <span className="text-muted-foreground">Шаг оцифровки Δs: </span>
              <span className="font-medium">{deltaS === null ? '–' : deltaS}</span>
            </div>
            <div className="rounded-md border px-3 py-2 text-sm">
              <span className="text-muted-foreground">Минимальная длина l_min: </span>
              <span className="font-medium">{lMin === null ? '–' : lMin}</span>
            </div>
          </div>
          {deltaExceeded ? (
            <Alert variant="destructive">
              <AlertTitle>Шаг оцифровки превышает допустимый</AlertTitle>
              <AlertDescription>
                Δs = {deltaS} больше l_min / 4 = {(lMin ?? 0) / 4}. Уменьшите шаг оцифровки или
                обоснованно измените l_min в параметрах процедур проекта.
              </AlertDescription>
            </Alert>
          ) : (
            <Alert>
              <AlertDescription>
                Условие Δs ≤ l_min / 4 выполнено. Расчётные факторы: высота/уровень, прилив,
                сезон и лёд, ветер и волнение.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Ячеек: {groups.length}. Строк атрибутов: {cells.length}.
        </p>
        {canEdit ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditing(null)
              setDialogOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Добавить атрибут ячейки
          </Button>
        ) : null}
      </div>

      {groups.length === 0 ? (
        <Alert>
          <AlertTitle>Профиль не заполнен</AlertTitle>
          <AlertDescription>
            Добавьте ячейки с шагом Δs ≤ l_min / 4 и атрибуты, меняющиеся вдоль{' '}
            {term(terms, 'route')}. Временные параметры (освещённость, осадки) в профиль не
            включайте – они учитываются в экспозиции.
          </AlertDescription>
        </Alert>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <Card key={group.key}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">
                    Ячейка № {group.cellNumber} ({group.start} – {group.end})
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">Фактор: {group.factor}</Badge>
                    {group.mandatory ? <Badge>Обязательная точка</Badge> : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[1000px] text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Атрибут</th>
                        <th className="px-3 py-2 font-medium">Значение при опорном факторе ξ₀</th>
                        <th className="px-3 py-2 font-medium">
                          Коэффициент передачи или значения при расчётных ξ
                        </th>
                        <th className="px-3 py-2 font-medium">Обязательная точка</th>
                        <th className="px-3 py-2 font-medium">Источник и дата</th>
                        <th className="px-3 py-2 font-medium">Интерполяция</th>
                        {canEdit ? <th className="px-3 py-2 font-medium">Действия</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.map((row) => (
                        <tr key={row.id} className="border-b last:border-0">
                          <td className="px-3 py-2 font-mono text-xs">{row.attribute_code}</td>
                          <td className="px-3 py-2">{formatCellValue(row.reference_value)}</td>
                          <td className="px-3 py-2">
                            <div className="space-y-0.5">
                              {row.transfer_coefficient !== null ? (
                                <p>k = {row.transfer_coefficient}</p>
                              ) : null}
                              {row.design_value !== null ? (
                                <p className="text-xs text-muted-foreground">
                                  {formatCellValue(row.design_value)}
                                </p>
                              ) : null}
                              {row.transfer_coefficient === null && row.design_value === null
                                ? '–'
                                : null}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            {row.mandatory_point ? <Badge>Да</Badge> : 'Нет'}
                          </td>
                          <td className="px-3 py-2">
                            <div className="space-y-0.5">
                              <p>{row.source || '–'}</p>
                              <p className="text-xs text-muted-foreground">
                                {row.source_date || '–'}
                              </p>
                            </div>
                          </td>
                          <td className="px-3 py-2">{row.interpolation ? 'Да' : 'Нет'}</td>
                          {canEdit ? (
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Редактировать атрибут ${row.attribute_code}`}
                                  onClick={() => {
                                    setEditing(row)
                                    setDialogOpen(true)
                                  }}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Удалить атрибут ${row.attribute_code}`}
                                  onClick={() => setDeleteTarget(row)}
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <CellDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        initial={editing}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить атрибут ячейки?"
        description={
          deleteTarget
            ? `Атрибут ${deleteTarget.attribute_code} ячейки № ${deleteTarget.cell_number} будет удалён.`
            : ''
        }
        confirmLabel="Удалить атрибут"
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
