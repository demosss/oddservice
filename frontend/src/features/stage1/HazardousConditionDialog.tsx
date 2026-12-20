import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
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
import type { HazardOperator, HazardousCondition, Parameter } from '@/types'

import { canonicalOperator, formatHazardValue, HAZARD_OPERATORS, parseHazardValue } from './stage1'

interface ConditionRow {
  key: number
  parameter_code: string
  operator: HazardOperator
  value: string
}

interface HazardousConditionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classificationId: number
  parameters: Parameter[]
  initial?: HazardousCondition | null
  onSaved?: () => void
}

export function HazardousConditionDialog({
  open,
  onOpenChange,
  classificationId,
  parameters,
  initial = null,
  onSaved,
}: HazardousConditionDialogProps) {
  const queryClient = useQueryClient()
  const keyCounter = useRef(0)
  const [rows, setRows] = useState<ConditionRow[]>([])
  const [constraintText, setConstraintText] = useState('')
  const [mechanism, setMechanism] = useState('')
  const [justification, setJustification] = useState('')
  const [source, setSource] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  const newRow = (parameterCode = '', operator: HazardOperator = '≥', value = ''): ConditionRow => {
    keyCounter.current += 1
    return { key: keyCounter.current, parameter_code: parameterCode, operator, value }
  }

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setRows(
        initial.conditions.map((term) =>
          newRow(
            term.parameter_code,
            canonicalOperator(term.operator),
            formatHazardValue(term.value),
          ),
        ),
      )
      setConstraintText(initial.constraint_text)
      setMechanism(initial.mechanism)
      setJustification(initial.justification)
      setSource(initial.source)
    } else {
      setRows([newRow(parameters[0]?.code ?? '')])
      setConstraintText('')
      setMechanism('')
      setJustification('')
      setSource('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<HazardousCondition>(`/hazardous-conditions/${initial.id}`, body)
        : api.post<HazardousCondition>(`/classifications/${classificationId}/hazardous-conditions`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId, 'hazardous'] })
      onSaved?.()
      toast.success(initial ? 'Опасное сочетание обновлено' : 'Опасное сочетание добавлено')
      onOpenChange(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить опасное сочетание'
      setErrors([message])
      toast.error(message)
    },
  })

  const updateRow = (key: number, patch: Partial<ConditionRow>) => {
    setRows((previous) => previous.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: string[] = []
    if (rows.length === 0) nextErrors.push('Добавьте хотя бы одно условие опасного сочетания')
    const conditions = rows.map((row, index) => {
      const position = index + 1
      if (!row.parameter_code) nextErrors.push(`Условие ${position}: выберите параметр`)
      if (!row.value.trim()) nextErrors.push(`Условие ${position}: укажите значение`)
      const value = parseHazardValue(row.value, row.operator)
      if ((row.operator === 'in' || row.operator === 'not_in') && (!Array.isArray(value) || value.length === 0)) {
        nextErrors.push(`Условие ${position}: укажите значения через запятую`)
      }
      return { parameter_code: row.parameter_code, operator: row.operator, value }
    })
    if (!constraintText.trim()) nextErrors.push('Укажите ограничение опасного сочетания')
    if (!mechanism.trim() && !justification.trim()) {
      nextErrors.push('Укажите обоснование (механизм) опасного сочетания')
    }
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    setErrors([])
    saveMutation.mutate({
      conditions,
      constraint_text: constraintText.trim(),
      mechanism: mechanism.trim(),
      justification: justification.trim(),
      source: source.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? 'Редактирование опасного сочетания' : 'Новое опасное сочетание'}</DialogTitle>
          <DialogDescription>
            Логическая форма: если одновременно выполняются условия A1…Ak, то должно выполняться
            ограничение. Условия задаются тройками «параметр, оператор, значение».
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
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

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Условия опасного сочетания</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRows((previous) => [...previous, newRow(parameters[0]?.code ?? '')])}
              >
                <Plus className="h-4 w-4" />
                Добавить условие
              </Button>
            </div>
            {rows.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
                Условия не добавлены. Нажмите «Добавить условие».
              </p>
            ) : (
              <div className="space-y-2">
                {rows.map((row, index) => {
                  const position = index + 1
                  const isList = row.operator === 'in' || row.operator === 'not_in'
                  return (
                    <div key={row.key} className="grid gap-2 rounded-md border p-2 md:grid-cols-[1.4fr_0.8fr_1.2fr_auto]">
                      <Select
                        aria-label={`Параметр условия ${position}`}
                        value={row.parameter_code}
                        onChange={(event) => updateRow(row.key, { parameter_code: event.target.value })}
                      >
                        <option value="">– выберите параметр –</option>
                        {parameters.map((parameter) => (
                          <option key={parameter.id} value={parameter.code}>
                            {parameter.code} – {parameter.name}
                          </option>
                        ))}
                      </Select>
                      <Select
                        aria-label={`Оператор условия ${position}`}
                        value={row.operator}
                        onChange={(event) =>
                          updateRow(row.key, { operator: event.target.value as HazardOperator })
                        }
                      >
                        {HAZARD_OPERATORS.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </Select>
                      <Input
                        aria-label={`Значение условия ${position}`}
                        value={row.value}
                        onChange={(event) => updateRow(row.key, { value: event.target.value })}
                        placeholder={isList ? 'значения через запятую' : 'значение'}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Удалить условие ${position}`}
                        onClick={() => setRows((previous) => previous.filter((item) => item.key !== row.key))}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <FormField label="Ограничение" htmlFor="hazard-constraint" required>
            <Textarea
              id="hazard-constraint"
              rows={2}
              value={constraintText}
              onChange={(event) => setConstraintText(event.target.value)}
              placeholder="Например, ограничить скорость до 5 узлов и запретить ОА"
            />
          </FormField>
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Обоснование (механизм)" htmlFor="hazard-mechanism" required>
              <Textarea
                id="hazard-mechanism"
                rows={2}
                value={mechanism}
                onChange={(event) => setMechanism(event.target.value)}
                placeholder="Механизм опасности сочетания условий"
              />
            </FormField>
            <FormField label="Дополнительное обоснование" htmlFor="hazard-justification">
              <Textarea
                id="hazard-justification"
                rows={2}
                value={justification}
                onChange={(event) => setJustification(event.target.value)}
                placeholder="Пояснения, ссылки на экспертный опыт"
              />
            </FormField>
          </div>
          <FormField label="Источник" htmlFor="hazard-source">
            <Input
              id="hazard-source"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="Например, опрос судоводителей или протокол экспертизы"
            />
          </FormField>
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
              Сохранить сочетание
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
