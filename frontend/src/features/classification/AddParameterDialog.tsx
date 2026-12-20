import { useEffect, useMemo, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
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
import { originLabel, stageLabel } from '@/lib/classification'
import type {
  ClassificationDetail,
  EnrichResponse,
  OriginStage,
  ParameterDataType,
  ValueDomain,
} from '@/types'

export interface AddParameterDefaults {
  layer_code?: string
  level?: 1 | 2
  parent_id?: number | null
  origin_stage?: OriginStage
  origin_ref?: string | null
}

export interface AddParameterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  classificationId: number
  defaults?: AddParameterDefaults
  feedbackToStage?: string
  onCreated?: (result: EnrichResponse) => void
}

const schema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, 'Укажите идентификатор параметра')
      .max(100, 'Идентификатор не должен превышать 100 символов')
      .regex(
        /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/,
        'Допустимы латинские буквы, цифры, точка и подчёркивание',
      ),
    name: z
      .string()
      .trim()
      .min(1, 'Укажите название параметра')
      .max(255, 'Название не должно превышать 255 символов'),
    layer_code: z.string(),
    level: z.enum(['1', '2']),
    parent_id: z.string(),
    data_type: z.enum(['num', 'cat', 'ord', 'bool']),
    unit: z.string(),
    assignment_method: z.enum(['restrictive', 'permissive']),
    domain_min: z.string(),
    domain_max: z.string(),
    domain_step: z.string(),
    options_text: z.string(),
    definition: z.string(),
    reason: z.string().trim().min(1, 'Укажите причину добавления параметра'),
    origin_ref: z.string(),
  })
  .superRefine((values, ctx) => {
    if (!values.layer_code.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['layer_code'],
        message: 'Выберите слой',
      })
    }
    if (values.level === '2' && !values.parent_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['parent_id'],
        message: 'Для уровня УД 2 выберите родительский параметр',
      })
    }
    if (values.data_type === 'num') {
      if (!values.unit.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['unit'],
          message: 'Для числового параметра укажите единицу измерения',
        })
      }
      const minText = values.domain_min.trim()
      const maxText = values.domain_max.trim()
      if (minText === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['domain_min'],
          message: 'Укажите минимальное значение',
        })
      }
      if (maxText === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['domain_max'],
          message: 'Укажите максимальное значение',
        })
      }
      if (minText !== '' && maxText !== '') {
        const minNumber = Number(minText)
        const maxNumber = Number(maxText)
        if (Number.isNaN(minNumber)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['domain_min'],
            message: 'Минимальное значение должно быть числом',
          })
        } else if (Number.isNaN(maxNumber)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['domain_max'],
            message: 'Максимальное значение должно быть числом',
          })
        } else if (minNumber >= maxNumber) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['domain_max'],
            message: 'Минимальное значение должно быть меньше максимального',
          })
        }
      }
      if (values.domain_step.trim() !== '') {
        const step = Number(values.domain_step)
        if (Number.isNaN(step) || step <= 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['domain_step'],
            message: 'Шаг должен быть положительным числом',
          })
        }
      }
    }
    if (values.data_type === 'cat' || values.data_type === 'ord') {
      const options = values.options_text
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean)
      if (options.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['options_text'],
          message: 'Укажите хотя бы одно значение перечня',
        })
      } else if (new Set(options).size !== options.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['options_text'],
          message: 'Значения перечня не должны повторяться',
        })
      }
    }
  })

type FormValues = z.infer<typeof schema>

function buildValueDomain(values: FormValues): ValueDomain {
  if (values.data_type === 'num') {
    const domain: ValueDomain = {
      min: Number(values.domain_min),
      max: Number(values.domain_max),
    }
    if (values.domain_step.trim() !== '') domain.step = Number(values.domain_step)
    return domain
  }
  if (values.data_type === 'cat' || values.data_type === 'ord') {
    return {
      options: values.options_text
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean),
    }
  }
  return {}
}

export function AddParameterDialog({
  open,
  onOpenChange,
  projectId,
  classificationId,
  defaults,
  feedbackToStage,
  onCreated,
}: AddParameterDialogProps) {
  const queryClient = useQueryClient()
  const [serverError, setServerError] = useState<string | null>(null)

  const defaultLayer = defaults?.layer_code ?? ''
  const defaultLevel: '1' | '2' = defaults?.level === 2 ? '2' : '1'
  const defaultParent = defaults?.parent_id ? String(defaults.parent_id) : ''
  const defaultOriginRef = defaults?.origin_ref ?? ''
  const originStage: OriginStage = defaults?.origin_stage ?? 'manual'

  const defaultValues = useMemo<FormValues>(
    () => ({
      code: '',
      name: '',
      layer_code: defaultLayer,
      level: defaultLevel,
      parent_id: defaultParent,
      data_type: 'num',
      unit: '',
      assignment_method: 'restrictive',
      domain_min: '',
      domain_max: '',
      domain_step: '',
      options_text: '',
      definition: '',
      reason: '',
      origin_ref: defaultOriginRef,
    }),
    [defaultLayer, defaultLevel, defaultParent, defaultOriginRef],
  )

  const classificationQuery = useQuery({
    queryKey: ['classification', classificationId],
    queryFn: () => api.get<ClassificationDetail>(`/classifications/${classificationId}`),
    enabled: open,
  })

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  })

  useEffect(() => {
    if (open) {
      reset(defaultValues)
      setServerError(null)
    }
  }, [open, defaultValues, reset])

  const level = watch('level')
  const dataType = watch('data_type')
  const layerCode = watch('layer_code')

  const parameters = useMemo(
    () => classificationQuery.data?.parameters ?? [],
    [classificationQuery.data],
  )
  const layers = useMemo(
    () => parameters.filter((item) => item.level === 0),
    [parameters],
  )
  const parentOptions = useMemo(
    () =>
      parameters.filter(
        (item) =>
          item.level === 1 && (!layerCode.trim() || item.layer_code === layerCode),
      ),
    [layerCode, parameters],
  )

  const enrichMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<EnrichResponse>(`/classifications/${classificationId}/enrich`, body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      queryClient.invalidateQueries({ queryKey: ['classifications', projectId] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      queryClient.invalidateQueries({ queryKey: ['feedback', projectId] })
      queryClient.invalidateQueries({ queryKey: ['parameter', result.parameter.id] })
      toast.success('Параметр добавлен в классификацию. Опубликуйте новую версию.')
      setServerError(null)
      onOpenChange(false)
      onCreated?.(result)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось добавить параметр'
      setServerError(message)
      if (message.includes('уже существует')) {
        setError('code', { message })
      }
      toast.error(message)
    },
  })

  const onSubmit = (values: FormValues) => {
    setServerError(null)
    const payload: Record<string, unknown> = {
      parameter: {
        code: values.code.trim(),
        layer_code: values.layer_code,
        level: Number(values.level),
        parent_id: values.level === '2' ? Number(values.parent_id) : null,
        name: values.name.trim(),
        data_type: values.data_type as ParameterDataType,
        unit: values.data_type === 'num' ? values.unit.trim() : null,
        value_domain: buildValueDomain(values),
        assignment_method: values.assignment_method,
        definition: values.definition.trim() || null,
      },
      origin_stage: originStage,
      origin_ref: values.origin_ref.trim() || null,
      reason: values.reason.trim(),
    }
    if (feedbackToStage) payload.feedback_to_stage = feedbackToStage
    enrichMutation.mutate(payload)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Добавить параметр в классификацию</DialogTitle>
          <DialogDescription>
            Параметр добавляется из контекста этапа. После добавления классификация
            переходит в черновик, а новая версия создаётся при публикации.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Происхождение:</span>
          <Badge variant="secondary">{originLabel(originStage) ?? originStage}</Badge>
          {feedbackToStage ? (
            <span className="text-muted-foreground">
              Обратная связь: {stageLabel(originStage)} → {stageLabel(feedbackToStage)}
            </span>
          ) : null}
        </div>

        {serverError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось добавить параметр</AlertTitle>
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        {!classificationQuery.isLoading && layers.length === 0 ? (
          <Alert>
            <AlertTitle>В классификации нет слоёв</AlertTitle>
            <AlertDescription>
              Сначала добавьте слой на странице классификации, затем вернитесь к добавлению
              параметра.
            </AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Идентификатор"
              htmlFor="enrich-code"
              required
              error={errors.code?.message}
              hint="Например, C1.visibility_m."
            >
              <Input id="enrich-code" {...register('code')} />
            </FormField>

            <FormField
              label="Название"
              htmlFor="enrich-name"
              required
              error={errors.name?.message}
            >
              <Input id="enrich-name" {...register('name')} />
            </FormField>

            <FormField
              label="Слой"
              htmlFor="enrich-layer"
              required
              error={errors.layer_code?.message}
            >
              <Select
                id="enrich-layer"
                {...register('layer_code')}
                onChange={(event) => {
                  setValue('layer_code', event.target.value)
                  setValue('parent_id', '')
                }}
              >
                <option value="">Выберите слой</option>
                {layers.map((layer) => (
                  <option key={layer.id} value={layer.code}>
                    {layer.code} – {layer.name}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              label="Уровень детализации"
              htmlFor="enrich-level"
              required
              error={errors.level?.message}
            >
              <Select
                id="enrich-level"
                {...register('level')}
                onChange={(event) => {
                  setValue('level', event.target.value as '1' | '2')
                  setValue('parent_id', '')
                }}
              >
                <option value="1">УД 1 – параметр</option>
                <option value="2">УД 2 – уточнение</option>
              </Select>
            </FormField>

            {level === '2' ? (
              <FormField
                label="Родитель"
                htmlFor="enrich-parent"
                required
                error={errors.parent_id?.message}
                hint="Родителем служит параметр уровня УД 1."
              >
                <Select
                  id="enrich-parent"
                  {...register('parent_id')}
                  onChange={(event) => {
                    const value = event.target.value
                    setValue('parent_id', value)
                    const parent = parameters.find((item) => String(item.id) === value)
                    if (parent) setValue('layer_code', parent.layer_code)
                  }}
                >
                  <option value="">Выберите родителя</option>
                  {parentOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code} – {item.name}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}

            <FormField
              label="Тип параметра"
              htmlFor="enrich-data-type"
              required
              error={errors.data_type?.message}
            >
              <Select id="enrich-data-type" {...register('data_type')}>
                <option value="num">Числовой (num)</option>
                <option value="cat">Категориальный (cat)</option>
                <option value="ord">Упорядоченный (ord)</option>
                <option value="bool">Логический (bool)</option>
              </Select>
            </FormField>

            {dataType === 'num' ? (
              <FormField
                label="Единица измерения"
                htmlFor="enrich-unit"
                required
                error={errors.unit?.message}
              >
                <Input id="enrich-unit" {...register('unit')} placeholder="м, с, м/с, °C" />
              </FormField>
            ) : null}

            <FormField
              label="Способ задания"
              htmlFor="enrich-assignment"
              required
              error={errors.assignment_method?.message}
            >
              <Select id="enrich-assignment" {...register('assignment_method')}>
                <option value="restrictive">Запретительный (restrictive)</option>
                <option value="permissive">Разрешительный (permissive)</option>
              </Select>
            </FormField>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-medium">Область значений</h3>
            {dataType === 'num' ? (
              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  label="Минимальное значение"
                  htmlFor="enrich-domain-min"
                  required
                  error={errors.domain_min?.message}
                >
                  <Input id="enrich-domain-min" type="number" step="any" {...register('domain_min')} />
                </FormField>
                <FormField
                  label="Максимальное значение"
                  htmlFor="enrich-domain-max"
                  required
                  error={errors.domain_max?.message}
                >
                  <Input id="enrich-domain-max" type="number" step="any" {...register('domain_max')} />
                </FormField>
                <FormField
                  label="Шаг"
                  htmlFor="enrich-domain-step"
                  error={errors.domain_step?.message}
                >
                  <Input id="enrich-domain-step" type="number" step="any" {...register('domain_step')} />
                </FormField>
              </div>
            ) : null}
            {dataType === 'cat' || dataType === 'ord' ? (
              <FormField
                label="Значения перечня"
                htmlFor="enrich-options"
                required
                error={errors.options_text?.message}
                hint="По одному значению в строке. Повторы не допускаются."
              >
                <Textarea id="enrich-options" rows={3} {...register('options_text')} />
              </FormField>
            ) : null}
            {dataType === 'bool' ? (
              <p className="text-sm text-muted-foreground">
                Для логического параметра область значений не задаётся (0 или 1).
              </p>
            ) : null}
          </div>

          <FormField label="Определение" htmlFor="enrich-definition">
            <Textarea id="enrich-definition" rows={3} {...register('definition')} />
          </FormField>

          <FormField
            label="Причина добавления"
            htmlFor="enrich-reason"
            required
            error={errors.reason?.message}
            hint="Объясните, почему параметр отсутствует в классификации."
          >
            <Textarea id="enrich-reason" rows={3} {...register('reason')} />
          </FormField>

          <FormField
            label="Ссылка на происхождение"
            htmlFor="enrich-origin-ref"
            error={errors.origin_ref?.message}
            hint="Например, номер требования, критерия или шага."
          >
            <Input id="enrich-origin-ref" {...register('origin_ref')} />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={enrichMutation.isPending}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={
                enrichMutation.isPending ||
                (!classificationQuery.isLoading && layers.length === 0)
              }
            >
              {enrichMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Добавить параметр
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
