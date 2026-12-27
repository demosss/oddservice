import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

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

import { CRITERION_LABELS, type CriterionKey, type WorkflowBoundaryRow } from './types'

const CALCULATION_TEMPLATES: Record<Exclude<CriterionKey, 'normative'>, string> = {
  dynamic: JSON.stringify({ v: 5, R: 500, t_r: 10, k_speed: 0.02, delta_s: 100 }, null, 2),
  technical: JSON.stringify(
    {
      d_required: 100,
      sensors: [
        {
          name: 'Основной датчик',
          r0: 500,
          k_visibility: 1,
          k_illumination: 1,
          k_precipitation: 1,
          k_interference: 1,
        },
      ],
    },
    null,
    2,
  ),
  risk: JSON.stringify(
    {
      v0: 10,
      a0: 0.5,
      f_pr: 0.0001,
      f_nd: 0.001,
      hazards: [{ name: 'Опасное событие', f0: 0.0001, kappas: [{ name: 'Условия', value: 1 }] }],
    },
    null,
    2,
  ),
}

export function WorkflowCriterionDialog({
  projectId,
  row,
  criterion,
  models,
  defaultModel,
  open,
  onOpenChange,
}: {
  projectId: number
  row: WorkflowBoundaryRow | null
  criterion: CriterionKey
  models: { code: string; name: string }[]
  defaultModel: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [method, setMethod] = useState<'manual' | 'calculated'>('manual')
  const [value, setValue] = useState('')
  const [source, setSource] = useState('')
  const [modelCode, setModelCode] = useState(defaultModel)
  const [inputsText, setInputsText] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !row) return
    const current = row[criterion]
    setMethod(current.method ?? 'manual')
    setValue(current.value !== null ? String(current.value) : '')
    setSource(current.source)
    setModelCode(defaultModel)
    setInputsText(
      Object.keys(current.inputs).length > 0
        ? JSON.stringify(current.inputs, null, 2)
        : criterion === 'normative'
          ? ''
          : CALCULATION_TEMPLATES[criterion],
    )
    setError('')
  }, [open, row, criterion, defaultModel])

  const mutation = useMutation({
    mutationFn: async () => {
      if (!row) throw new Error('Строка не выбрана')
      let inputs: Record<string, unknown> = {}
      if (method === 'calculated') {
        try {
          const parsed: unknown = JSON.parse(inputsText)
          if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            throw new Error('Исходные данные должны быть JSON-объектом')
          }
          inputs = parsed as Record<string, unknown>
        } catch (parseError) {
          if (parseError instanceof Error && parseError.message === 'Исходные данные должны быть JSON-объектом') {
            throw parseError
          }
          throw new Error('Проверьте синтаксис JSON исходных данных')
        }
      }
      return api.put<WorkflowBoundaryRow>(
        `/projects/${projectId}/workflow/boundaries/${row.id}/criteria/${criterion}`,
        {
          method,
          value: method === 'manual' ? Number(value) : null,
          source,
          inputs,
          model_code: modelCode,
        },
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
      onOpenChange(false)
      toast.success('Значение критерия сохранено')
    },
    onError: (requestError) => {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : 'Не удалось сохранить значение',
      )
    },
  })

  const submit = () => {
    if (method === 'manual' && (value.trim() === '' || !Number.isFinite(Number(value)))) {
      setError('Укажите конечное числовое значение')
      return
    }
    if (method === 'manual' && !source.trim()) {
      setError('Укажите основание значения')
      return
    }
    setError('')
    mutation.mutate()
  }

  const calculated = method === 'calculated'
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{CRITERION_LABELS[criterion]} критерий</DialogTitle>
          <DialogDescription>
            {row?.parameter_name} ({row?.parameter_code}), условие {row?.condition_operator}, {row?.unit || 'без единицы'}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
          {criterion !== 'normative' ? (
            <FormField label="Способ задания" htmlFor="criterion-method">
              <Select
                id="criterion-method"
                value={method}
                onChange={(event) => setMethod(event.target.value as 'manual' | 'calculated')}
              >
                <option value="manual">Ввести вручную</option>
                <option value="calculated">Рассчитать по модели</option>
              </Select>
            </FormField>
          ) : null}
          {!calculated ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Граничное значение" htmlFor="criterion-value" required>
                <Input id="criterion-value" type="number" step="any" value={value} onChange={(event) => setValue(event.target.value)} />
              </FormField>
              <FormField label="Основание" htmlFor="criterion-source" required>
                <Input
                  id="criterion-source"
                  value={source}
                  placeholder="Документ, расчёт или экспертное обоснование"
                  onChange={(event) => setSource(event.target.value)}
                />
              </FormField>
            </div>
          ) : (
            <>
              {criterion === 'dynamic' ? (
                <FormField label="Динамическая модель" htmlFor="criterion-model">
                  <Select id="criterion-model" value={modelCode} onChange={(event) => setModelCode(event.target.value)}>
                    {models.map((model) => <option key={model.code} value={model.code}>{model.name}</option>)}
                  </Select>
                </FormField>
              ) : null}
              <FormField
                label="Исходные данные модели (JSON)"
                htmlFor="criterion-inputs"
                hint="Можно заменить значения шаблона на данные проекта."
              >
                <Textarea id="criterion-inputs" rows={16} className="font-mono text-xs" value={inputsText} onChange={(event) => setInputsText(event.target.value)} />
              </FormField>
              <FormField label="Источник данных" htmlFor="criterion-calculation-source">
                <Input id="criterion-calculation-source" value={source} onChange={(event) => setSource(event.target.value)} />
              </FormField>
            </>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Отмена</Button>
          <Button type="button" onClick={submit} disabled={mutation.isPending}>
            {calculated ? 'Рассчитать и сохранить' : 'Сохранить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
