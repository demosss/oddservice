import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import {
  defaultComparison,
  isConditionComplete,
  type ConditionParameter,
} from '@/lib/conditions'
import { ConditionBuilder } from '@/components/common/ConditionBuilder'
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
import type {
  BoundaryClass,
  ConditionExpression,
  NormativeRequirement,
  NormativeStatement,
  StatementKind,
} from '@/types'

import {
  ALLOWED_MODE_OPTIONS,
  BOUNDARY_CLASS_HINTS,
  BOUNDARY_CLASS_LABELS,
  BOUNDARY_CLASS_OPTIONS,
  STATEMENT_KIND_LABELS,
  STATEMENT_KIND_OPTIONS,
} from './stage2'

interface ThresholdRow {
  key: number
  name: string
  meaning: string
  stage: string
}

interface StatementDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  requirements: NormativeRequirement[]
  parameters: ConditionParameter[]
  allowedModes?: string[]
  initial?: NormativeStatement | null
  onSaved?: () => void
}

function isConditionExpression(value: unknown): value is ConditionExpression {
  if (typeof value !== 'object' || value === null) return false
  const type = (value as { type?: unknown }).type
  return type === 'comparison' || type === 'logical' || type === 'not' || type === 'truthy'
}

export function StatementDialog({
  open,
  onOpenChange,
  projectId,
  requirements,
  parameters,
  allowedModes = [],
  initial = null,
  onSaved,
}: StatementDialogProps) {
  const queryClient = useQueryClient()
  const thresholdCounter = useRef(0)
  const [code, setCode] = useState('')
  const [requirementId, setRequirementId] = useState('')
  const [expression, setExpression] = useState<ConditionExpression | null>(null)
  const [modes, setModes] = useState<string[]>([])
  const [scopeFunctions, setScopeFunctions] = useState<string[]>([])
  const [customFunction, setCustomFunction] = useState('')
  const [scopePhases, setScopePhases] = useState<string[]>([])
  const [boundaryClass, setBoundaryClass] = useState<BoundaryClass>('жёсткая')
  const [statementKind, setStatementKind] = useState<StatementKind>('accepting')
  const [thresholds, setThresholds] = useState<ThresholdRow[]>([])
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  const newThreshold = (name = '', meaning = '', stage = ''): ThresholdRow => {
    thresholdCounter.current += 1
    return { key: thresholdCounter.current, name, meaning, stage }
  }

  useEffect(() => {
    if (!open) return
    setErrors([])
    setCustomFunction('')
    if (initial) {
      setCode(initial.code)
      setRequirementId(initial.requirement_id ? String(initial.requirement_id) : '')
      setExpression(initial.expression)
      setModes(initial.modes)
      setScopeFunctions(initial.scope_functions)
      setScopePhases(initial.scope_phases)
      setBoundaryClass(initial.boundary_class)
      setStatementKind(initial.statement_kind)
      setThresholds(
        initial.implicit_thresholds.map((item) =>
          newThreshold(item.name, item.meaning, item.stage),
        ),
      )
      setNotes(initial.notes)
    } else {
      setCode('')
      setRequirementId('')
      setExpression(
        parameters.length > 0
          ? { type: 'logical', op: 'and', args: [defaultComparison(parameters)] }
          : null,
      )
      setModes(
        allowedModes.filter((mode) =>
          ALLOWED_MODE_OPTIONS.some((option) => option.value === mode),
        ),
      )
      setScopeFunctions([])
      setScopePhases([])
      setBoundaryClass('жёсткая')
      setStatementKind('accepting')
      setThresholds([])
      setNotes('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial])

  const selectableRequirements = useMemo(
    () =>
      requirements.filter(
        (requirement) =>
          requirement.requirement_type === 'condition' &&
          (requirement.category === 'Б' || requirement.category === 'В') &&
          (requirement.processing_result !== 'statement_created' ||
            requirement.id === initial?.requirement_id),
      ),
    [initial, requirements],
  )

  const functionOptions = useMemo(() => {
    const values = new Set<string>()
    requirements
      .filter(
        (requirement) =>
          requirement.requirement_type === 'function' && requirement.category !== 'Г',
      )
      .forEach((requirement) => {
        const value = requirement.action.trim() || requirement.code
        if (value) values.add(value)
      })
    scopeFunctions.forEach((value) => values.add(value))
    return Array.from(values)
  }, [requirements, scopeFunctions])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<NormativeStatement>(`/stage2/statements/${initial.id}`, body)
        : api.post<NormativeStatement>(
            `/projects/${projectId}/stage2/statements`,
            body,
          ),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage2'],
      })
      onSaved?.()
      toast.success(
        initial
          ? `Утверждение ${saved.code} обновлено`
          : `Утверждение ${saved.code} создано`,
      )
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить утверждение'
      setErrors([message])
      toast.error(message)
    },
  })

  const applyRequirementPrefill = (requirement: NormativeRequirement) => {
    let nextExpression: ConditionExpression | null = expression
    if (isConditionExpression(requirement.condition_expression)) {
      nextExpression = requirement.condition_expression
    } else if (requirement.candidate_attributes.length > 0) {
      const parameterCode =
        requirement.candidate_attributes.find((codeValue) =>
          parameters.some((parameter) => parameter.code === codeValue),
        ) ?? requirement.candidate_attributes[0]
      nextExpression = {
        type: 'comparison',
        parameter_code: parameterCode,
        operator: '>=',
        value: '',
      }
    } else if (parameters.length > 0) {
      nextExpression = {
        type: 'logical',
        op: 'and',
        args: [defaultComparison(parameters)],
      }
    }
    const text = `${requirement.modality} ${requirement.action} ${requirement.condition_text}`.toLowerCase()
    const forbids = /запрещ|не допускается|не должен|запрет/.test(text)
    if (nextExpression && forbids && nextExpression.type !== 'not') {
      nextExpression = { type: 'not', arg: nextExpression }
    }
    setExpression(nextExpression)
    setStatementKind(forbids ? 'rejecting' : 'accepting')
    if (modes.length === 0 && allowedModes.length > 0) {
      setModes(
        allowedModes.filter((mode) =>
          ALLOWED_MODE_OPTIONS.some((option) => option.value === mode),
        ),
      )
    }
  }

  const handleRequirementChange = (value: string) => {
    setRequirementId(value)
    if (!initial && value) {
      const requirement = requirements.find((item) => item.id === Number(value))
      if (requirement) applyRequirementPrefill(requirement)
    }
  }

  const toggleMode = (mode: string) => {
    setModes((previous) =>
      previous.includes(mode)
        ? previous.filter((item) => item !== mode)
        : [...previous, mode],
    )
  }

  const toggleFunction = (value: string) => {
    setScopeFunctions((previous) =>
      previous.includes(value)
        ? previous.filter((item) => item !== value)
        : [...previous, value],
    )
  }

  const addCustomFunction = () => {
    const value = customFunction.trim()
    if (!value) return
    if (!scopeFunctions.includes(value)) {
      setScopeFunctions((previous) => [...previous, value])
    }
    setCustomFunction('')
  }

  const updateThreshold = (key: number, patch: Partial<ThresholdRow>) => {
    setThresholds((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: string[] = []
    if (initial && !code.trim()) nextErrors.push('Укажите код утверждения')
    if (!expression) {
      nextErrors.push('Задайте выражение условия')
    } else if (!isConditionComplete(expression)) {
      nextErrors.push('Заполните все элементы выражения условия')
    }
    const preparedThresholds = thresholds
      .filter((row) => row.name.trim() || row.meaning.trim() || row.stage.trim())
      .map((row, index) => {
        const position = index + 1
        if (!row.name.trim()) nextErrors.push(`Неявный порог ${position}: укажите наименование`)
        if (!row.meaning.trim()) nextErrors.push(`Неявный порог ${position}: укажите смысл`)
        if (!row.stage.trim()) nextErrors.push(`Неявный порог ${position}: укажите этап обоснования`)
        return {
          name: row.name.trim(),
          meaning: row.meaning.trim(),
          stage: row.stage.trim(),
        }
      })
    if (!expression && thresholds.length === 0 && nextErrors.length === 0) {
      nextErrors.push('Задайте выражение условия')
    }
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    setErrors([])
    saveMutation.mutate({
      code: code.trim() || null,
      requirement_id: requirementId ? Number(requirementId) : null,
      expression,
      modes,
      scope_functions: scopeFunctions,
      scope_phases: scopePhases,
      boundary_class: boundaryClass,
      implicit_thresholds: preparedThresholds,
      statement_kind: statementKind,
      notes: notes.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial
              ? `Редактирование утверждения ${initial.code}`
              : 'Новое нормативное утверждение ОЭП'}
          </DialogTitle>
          <DialogDescription>
            Форма 2.3. Утверждение содержит выражение условия, режимы и функции области
            действия, предварительный класс границы и параметры неявных порогов.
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

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Код утверждения"
              htmlFor="statement-code"
              hint={initial ? undefined : 'Оставьте пустым для автоматической генерации НО-001.'}
            >
              <Input
                id="statement-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="НО-001"
              />
            </FormField>
            <FormField
              label="Требование-источник"
              htmlFor="statement-requirement"
              hint="Утверждение создаётся из требования-условия категории Б или В."
            >
              <Select
                id="statement-requirement"
                value={requirementId}
                onChange={(event) => handleRequirementChange(event.target.value)}
              >
                <option value="">– без требования –</option>
                {selectableRequirements.map((requirement) => (
                  <option key={requirement.id} value={requirement.id}>
                    {requirement.code} – {requirement.action || requirement.condition_text}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField
            label="Выражение условия"
            hint="Утверждение NOT X для запрета при X либо X для разрешения только при X. Неявные пороги не подменяются числами и фиксируются ниже."
          >
            <ConditionBuilder
              value={expression}
              onChange={setExpression}
              parameters={parameters}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Вид утверждения"
              htmlFor="statement-kind"
              hint="Принимающее соответствует условию X, отвергающее – NOT X."
            >
              <Select
                id="statement-kind"
                value={statementKind}
                onChange={(event) =>
                  setStatementKind(event.target.value as StatementKind)
                }
              >
                {STATEMENT_KIND_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {STATEMENT_KIND_LABELS[value]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              label="Класс границы"
              htmlFor="statement-boundary"
              hint={BOUNDARY_CLASS_HINTS[boundaryClass]}
            >
              <Select
                id="statement-boundary"
                value={boundaryClass}
                onChange={(event) =>
                  setBoundaryClass(event.target.value as BoundaryClass)
                }
              >
                {BOUNDARY_CLASS_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {BOUNDARY_CLASS_LABELS[value]}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Режимы управления</legend>
            <div className="flex flex-wrap gap-3">
              {ALLOWED_MODE_OPTIONS.map((option) => (
                <label key={option.value} className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input"
                    checked={modes.includes(option.value)}
                    onChange={() => toggleMode(option.value)}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="space-y-2">
            <p className="text-sm font-medium">Область действия: функции</p>
            {functionOptions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                В реестре нет требований-функций. Добавьте функцию вручную.
              </p>
            ) : (
              <div className="flex flex-wrap gap-3">
                {functionOptions.map((value) => (
                  <label key={value} className="inline-flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-input"
                      checked={scopeFunctions.includes(value)}
                      onChange={() => toggleFunction(value)}
                    />
                    {value}
                  </label>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Своя функция"
                className="max-w-sm"
                value={customFunction}
                onChange={(event) => setCustomFunction(event.target.value)}
                placeholder="Название функции"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addCustomFunction()
                  }
                }}
              />
              <Button type="button" variant="outline" size="sm" onClick={addCustomFunction}>
                <Plus className="h-4 w-4" />
                Добавить функцию
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Фазы эксплуатации ({scopePhases.length > 0 ? scopePhases.join(', ') : 'не заданы'})
              заполняются на этапе 3.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Параметры неявных порогов</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setThresholds((previous) => [...previous, newThreshold()])}
              >
                <Plus className="h-4 w-4" />
                Добавить порог
              </Button>
            </div>
            {thresholds.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-3 text-sm text-muted-foreground">
                Неявные пороги не добавлены.
              </p>
            ) : (
              <div className="space-y-2">
                {thresholds.map((row, index) => {
                  const position = index + 1
                  return (
                    <div
                      key={row.key}
                      className="grid gap-2 rounded-md border p-2 md:grid-cols-[1fr_1.5fr_0.8fr_auto]"
                    >
                      <Input
                        aria-label={`Наименование порога ${position}`}
                        value={row.name}
                        onChange={(event) =>
                          updateThreshold(row.key, { name: event.target.value })
                        }
                        placeholder="Например, ветер_шл"
                      />
                      <Input
                        aria-label={`Смысл порога ${position}`}
                        value={row.meaning}
                        onChange={(event) =>
                          updateThreshold(row.key, { meaning: event.target.value })
                        }
                        placeholder="Смысл порога"
                      />
                      <Input
                        aria-label={`Этап обоснования ${position}`}
                        value={row.stage}
                        onChange={(event) =>
                          updateThreshold(row.key, { stage: event.target.value })
                        }
                        placeholder="5 или 10"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Удалить порог ${position}`}
                        onClick={() =>
                          setThresholds((previous) =>
                            previous.filter((item) => item.key !== row.key),
                          )
                        }
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <FormField label="Примечания" htmlFor="statement-notes">
            <Textarea
              id="statement-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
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
              Сохранить утверждение
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
