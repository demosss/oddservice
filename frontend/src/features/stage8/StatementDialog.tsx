import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConditionBuilder } from '@/components/common/ConditionBuilder'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
import { isConditionComplete, type ConditionParameter } from '@/lib/conditions'
import type {
  ConditionExpression,
  Stage5Pair,
  Stage8SourceRef,
  Stage8SourceType,
  Stage8Statement,
  Stage8StatementKind,
} from '@/types'

import {
  BOUNDARY_CLASS_OPTIONS,
  KIND_LABELS,
  KIND_OPTIONS,
  MODE_RULE_MODES,
  SOURCE_TYPE_LABELS,
  SOURCE_TYPE_OPTIONS,
  STRATEGY_OPTIONS,
  parseSourceCode,
  sourceRefToInput,
} from './stage8'

interface StatementForm {
  pair: string
  kind: Stage8StatementKind
  mode: string
  expression: ConditionExpression | null
  boundary_class: string
  strategy: string[]
  control_method: string
  source_type: string
  source_code: string
  justification: string
}

interface StatementDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  specId: number
  editing: Stage8Statement | null
  pairs: Stage5Pair[]
  parameters: ConditionParameter[]
  onSaved: (statement: Stage8Statement) => void
}

const pairKey = (functionCode: string, phaseCode: string) => `${functionCode}|${phaseCode}`

function initialForm(editing: Stage8Statement | null, pairs: Stage5Pair[]): StatementForm {
  if (editing) {
    return {
      pair: pairKey(editing.function_code, editing.phase_code),
      kind: editing.kind,
      mode: editing.mode ?? 'ОА',
      expression: editing.expression,
      boundary_class: editing.boundary_class,
      strategy: editing.strategy
        ? editing.strategy.split(/[,\s]+/).filter((token) => token)
        : [],
      control_method: editing.control_method,
      source_type: editing.source_ref?.type ?? '',
      source_code: sourceRefToInput(editing.source_ref),
      justification: editing.justification,
    }
  }
  const first = pairs[0]
  return {
    pair: first ? pairKey(first.function_code, first.phase_code) : '',
    kind: 'rejecting',
    mode: 'ОА',
    expression: null,
    boundary_class: '',
    strategy: [],
    control_method: '',
    source_type: '',
    source_code: '',
    justification: '',
  }
}

export function StatementDialog({
  open,
  onOpenChange,
  projectId,
  specId,
  editing,
  pairs,
  parameters,
  onSaved,
}: StatementDialogProps) {
  const [form, setForm] = useState<StatementForm>(() => initialForm(editing, pairs))
  const [errors, setErrors] = useState<string[]>([])

  const update = <K extends keyof StatementForm>(key: K, value: StatementForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const pairOptions = pairs.map((pair) => ({
    value: pairKey(pair.function_code, pair.phase_code),
    label: `${pair.function_code} × ${pair.phase_code} (${pair.code})`,
  }))
  if (editing && !pairOptions.some((item) => item.value === form.pair)) {
    pairOptions.push({
      value: form.pair,
      label: `${editing.function_code} × ${editing.phase_code} (нет на этапе 5)`,
    })
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<Stage8Statement>(`/projects/${projectId}/stage8/spec-statements/${editing.id}`, body)
        : api.post<Stage8Statement>(
            `/projects/${projectId}/stage8/specification/${specId}/statements`,
            body,
          ),
    onSuccess: (statement) => {
      toast.success(editing ? 'Утверждение обновлено' : 'Утверждение добавлено')
      onSaved(statement)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить утверждение'
      setErrors([message])
      toast.error(message)
    },
  })

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const problems: string[] = []
    const [functionCode = '', phaseCode = ''] = form.pair.split('|')
    if (!functionCode || !phaseCode) problems.push('Выберите пару «функция × фаза»')
    if (form.kind === 'mode_rule' && !MODE_RULE_MODES.includes(form.mode as 'ОА' | 'КУ')) {
      problems.push('Для правила режима выберите режим ОА или КУ')
    }
    if (!isConditionComplete(form.expression)) {
      problems.push('Заполните выражение утверждения полностью')
    }
    let sourceRef: Stage8SourceRef | null = null
    if (form.source_type) {
      const parsed = parseSourceCode(form.source_code)
      if (parsed.id === undefined && !parsed.code) {
        problems.push('Укажите код или номер источника обоснования')
      } else {
        sourceRef = { type: form.source_type as Stage8SourceType, ...parsed }
      }
    }
    if (problems.length > 0) {
      setErrors(problems)
      return
    }
    setErrors([])
    saveMutation.mutate({
      function_code: functionCode,
      phase_code: phaseCode,
      kind: form.kind,
      mode: form.kind === 'mode_rule' ? form.mode : null,
      expression: form.expression,
      boundary_class: form.boundary_class,
      strategy: STRATEGY_OPTIONS.filter((token) => form.strategy.includes(token)).join(', '),
      control_method: form.control_method.trim(),
      source_ref: sourceRef,
      justification: form.justification.trim(),
    })
  }

  const toggleStrategy = (token: string) => {
    update(
      'strategy',
      form.strategy.includes(token)
        ? form.strategy.filter((item) => item !== token)
        : [...form.strategy, token],
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? `Редактирование ${editing.code}` : 'Новое утверждение спецификации'}
          </DialogTitle>
          <DialogDescription>
            Форма 8.2. Утверждение записывается над идентификаторами онтологии. Источник обоснования
            нужен для прослеживаемости.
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
            <FormField label="Пара (функция × фаза)" htmlFor="stage8-statement-pair" required>
              <Select
                id="stage8-statement-pair"
                value={form.pair}
                onChange={(event) => update('pair', event.target.value)}
              >
                <option value="">– выберите пару –</option>
                {pairOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Вид утверждения" htmlFor="stage8-statement-kind" required>
              <Select
                id="stage8-statement-kind"
                value={form.kind}
                onChange={(event) => update('kind', event.target.value as Stage8StatementKind)}
              >
                {KIND_OPTIONS.map((kind) => (
                  <option key={kind} value={kind}>
                    {KIND_LABELS[kind]}
                  </option>
                ))}
              </Select>
            </FormField>
            {form.kind === 'mode_rule' ? (
              <FormField label="Режим" htmlFor="stage8-statement-mode" required>
                <Select
                  id="stage8-statement-mode"
                  value={form.mode}
                  onChange={(event) => update('mode', event.target.value)}
                >
                  {MODE_RULE_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}
          </div>
          {pairs.length === 0 && !editing ? (
            <Alert>
              <AlertDescription>
                Пары «функция × фаза» не сформированы. Создайте их на этапе 5.
              </AlertDescription>
            </Alert>
          ) : null}
          <FormField label="Утверждение (над атрибутами онтологии)" htmlFor="stage8-statement-expression" required>
            <ConditionBuilder
              value={form.expression}
              onChange={(next) => update('expression', next)}
              parameters={parameters}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Класс границы" htmlFor="stage8-statement-class">
              <Select
                id="stage8-statement-class"
                value={form.boundary_class}
                onChange={(event) => update('boundary_class', event.target.value)}
              >
                <option value="">Не задан</option>
                {BOUNDARY_CLASS_OPTIONS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Стратегия удержания">
              <div className="flex flex-wrap gap-3 pt-1" role="group" aria-label="Стратегия удержания">
                {STRATEGY_OPTIONS.map((token) => (
                  <label key={token} className="flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={form.strategy.includes(token)}
                      onChange={() => toggleStrategy(token)}
                    />
                    {token}
                  </label>
                ))}
              </div>
            </FormField>
          </div>
          <FormField label="Способ контроля" htmlFor="stage8-statement-control">
            <Input
              id="stage8-statement-control"
              value={form.control_method}
              onChange={(event) => update('control_method', event.target.value)}
              placeholder="Измерение, прогноз, карта, расчёт"
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Тип источника обоснования" htmlFor="stage8-statement-source-type">
              <Select
                id="stage8-statement-source-type"
                value={form.source_type}
                onChange={(event) => update('source_type', event.target.value)}
              >
                <option value="">Источник не указан</option>
                {SOURCE_TYPE_OPTIONS.map((item) => (
                  <option key={item} value={item}>
                    {SOURCE_TYPE_LABELS[item]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              label="Код или номер источника"
              htmlFor="stage8-statement-source-code"
              hint="Например, П-001/C1.visibility_m или номер записи."
            >
              <Input
                id="stage8-statement-source-code"
                value={form.source_code}
                disabled={!form.source_type}
                onChange={(event) => update('source_code', event.target.value)}
              />
            </FormField>
          </div>
          <FormField label="Обоснование" htmlFor="stage8-statement-justification">
            <Textarea
              id="stage8-statement-justification"
              rows={2}
              value={form.justification}
              onChange={(event) => update('justification', event.target.value)}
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
