import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Save, Trash2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { FormField } from '@/components/common/FormField'
import { StatusBadge } from '@/components/common/StatusBadge'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { originLabel } from '@/lib/classification'
import { cn } from '@/lib/utils'
import type { ClassificationDetail, Parameter, ValueDomain } from '@/types'

const EDIT_ROLES = ['owner', 'manager', 'analyst']

const MEASUREMENT_FIELDS: { key: string; label: string }[] = [
  { key: 'sources', label: 'Источники данных (основной, резервные)' },
  { key: 'accuracy', label: 'Погрешность в рабочих условиях' },
  { key: 'update_frequency', label: 'Частота обновления и задержка' },
  { key: 'recipient', label: 'Получатель значения' },
  { key: 'forecast_horizon', label: 'Горизонт прогноза' },
  { key: 'surrogate', label: 'Суррогатный атрибут' },
  { key: 'control_by_phase', label: 'Способ контроля по фазам' },
  { key: 'extension_measure', label: 'Мера расширения ОЭП' },
]

const EMPTY_MEASUREMENT: Record<string, string> = {
  ...Object.fromEntries(MEASUREMENT_FIELDS.map((field) => [field.key, ''])),
  stage4_fields_mark: '',
  calc_note: '',
}

const schema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Укажите идентификатор параметра')
    .max(100, 'Идентификатор не должен превышать 100 символов')
    .regex(
      /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/,
      'Допустимы латинские буквы, цифры, точка и подчёркивание',
    ),
  layer_code: z.string(),
  level: z.number().int().min(0).max(2),
  parent_id: z.string(),
  name: z.string().trim().min(1, 'Укажите название параметра').max(255),
  data_type: z.enum(['bool', 'cat', 'ord', 'num', 'layer']),
  unit: z.string(),
  assignment_method: z.enum(['restrictive', 'permissive']),
  typical_functions: z.string(),
  definition: z.string(),
  is_calculated: z.boolean(),
  influence_functions: z.string(),
  calc_formula: z.string(),
  empirical_source: z.string(),
  relative_error: z.string(),
  origin_stage: z.string(),
  origin_ref: z.string(),
})

type FormValues = z.infer<typeof schema>

type TabKey = 'main' | 'passport' | 'calc' | 'measurement'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'main', label: 'Основное' },
  { key: 'passport', label: 'Паспорт' },
  { key: 'calc', label: 'Расчётная модель' },
  { key: 'measurement', label: 'Измерение' },
]

function clampLevel(value: string | null): 0 | 1 | 2 {
  if (value === null || value.trim() === '') return 1
  const parsed = Number(value)
  if (parsed === 0) return 0
  if (parsed === 2) return 2
  return 1
}

export function ParameterEditorPage() {
  const project = useProject()
  const projectId = project.id
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { parameterId } = useParams()
  const [searchParams] = useSearchParams()
  const isNew = parameterId === 'new'
  const numericParameterId = isNew ? null : Number(parameterId)
  const canEdit = EDIT_ROLES.includes(project.role)

  const [tab, setTab] = useState<TabKey>('main')
  const [serverError, setServerError] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [transportScope, setTransportScope] = useState<string[]>([])
  const [domainMin, setDomainMin] = useState('')
  const [domainMax, setDomainMax] = useState('')
  const [domainStep, setDomainStep] = useState('')
  const [includeMin, setIncludeMin] = useState(true)
  const [includeMax, setIncludeMax] = useState(true)
  const [optionsText, setOptionsText] = useState('')
  const [calcInputs, setCalcInputs] = useState<string[]>([])
  const [measurement, setMeasurement] = useState<Record<string, string>>({
    ...EMPTY_MEASUREMENT,
  })

  const initialLevel = clampLevel(searchParams.get('level'))
  const initialParentId = searchParams.get('parent_id') ?? ''
  const initialLayerCode = searchParams.get('layer_code') ?? ''
  const queryClassificationId = Number(searchParams.get('classificationId'))

  const parameterQuery = useQuery({
    queryKey: ['parameter', numericParameterId],
    queryFn: () => api.get<Parameter>(`/parameters/${numericParameterId}`),
    enabled: !isNew && numericParameterId !== null && Number.isFinite(numericParameterId),
    retry: false,
  })

  const classificationId = isNew
    ? queryClassificationId
    : (parameterQuery.data?.classification_id ?? queryClassificationId)

  const classificationQuery = useQuery({
    queryKey: ['classification', classificationId],
    queryFn: () => api.get<ClassificationDetail>(`/classifications/${classificationId}`),
    enabled: Number.isFinite(classificationId) && classificationId > 0,
    retry: false,
  })

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: '',
      layer_code: initialLayerCode,
      level: initialLevel,
      parent_id: initialParentId,
      name: '',
      data_type: initialLevel === 0 ? 'layer' : 'num',
      unit: '',
      assignment_method: 'restrictive',
      typical_functions: '',
      definition: '',
      is_calculated: false,
      influence_functions: '',
      calc_formula: '',
      empirical_source: '',
      relative_error: '',
      origin_stage: '1',
      origin_ref: '',
    },
  })

  const level = watch('level')
  const dataType = watch('data_type')
  const watchedCode = watch('code')
  const isCalculated = watch('is_calculated')

  const initializedRef = useRef<number | null>(null)
  useEffect(() => {
    if (isNew || !parameterQuery.data) return
    const parameter = parameterQuery.data
    if (initializedRef.current === parameter.id) return
    initializedRef.current = parameter.id
    reset({
      code: parameter.code,
      layer_code: parameter.layer_code,
      level: parameter.level,
      parent_id: parameter.parent_id !== null ? String(parameter.parent_id) : '',
      name: parameter.name,
      data_type: parameter.data_type,
      unit: parameter.unit ?? '',
      assignment_method: parameter.assignment_method,
      typical_functions: parameter.typical_functions ?? '',
      definition: parameter.definition ?? '',
      is_calculated: parameter.is_calculated,
      influence_functions: parameter.influence_functions ?? '',
      calc_formula: parameter.calc_formula ?? '',
      empirical_source: parameter.empirical_source ?? '',
      relative_error: parameter.relative_error !== null ? String(parameter.relative_error) : '',
      origin_stage: parameter.origin_stage ?? '',
      origin_ref: parameter.origin_ref ?? '',
    })
    setTransportScope(parameter.transport_scope ?? [])
    const domain = parameter.value_domain ?? {}
    setDomainMin(domain.min !== undefined ? String(domain.min) : '')
    setDomainMax(domain.max !== undefined ? String(domain.max) : '')
    setDomainStep(domain.step !== undefined ? String(domain.step) : '')
    setIncludeMin(domain.include_min !== false)
    setIncludeMax(domain.include_max !== false)
    setOptionsText((domain.options ?? []).join('\n'))
    setCalcInputs(parameter.calc_inputs ?? [])
    const stored = parameter.measurement ?? {}
    const nextMeasurement: Record<string, string> = { ...EMPTY_MEASUREMENT }
    for (const [key, value] of Object.entries(stored)) {
      nextMeasurement[key] =
        typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)
    }
    setMeasurement(nextMeasurement)
  }, [isNew, parameterQuery.data, reset])

  useEffect(() => {
    if (level === 0 && dataType !== 'layer') setValue('data_type', 'layer')
    if (level > 0 && dataType === 'layer') setValue('data_type', 'num')
  }, [dataType, level, setValue])

  const parameters = useMemo(
    () => classificationQuery.data?.parameters ?? [],
    [classificationQuery.data],
  )
  const parentOptions = useMemo(() => {
    if (level === 1) return parameters.filter((item) => item.level === 0)
    if (level === 2) return parameters.filter((item) => item.level === 1)
    return []
  }, [level, parameters])

  const calcOptions = useMemo(
    () =>
      parameters.filter(
        (item) =>
          item.level > 0 &&
          item.id !== numericParameterId &&
          item.code !== watchedCode.trim(),
      ),
    [numericParameterId, parameters, watchedCode],
  )

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      isNew
        ? api.post<Parameter>(`/classifications/${classificationId}/parameters`, body)
        : api.patch<Parameter>(`/parameters/${numericParameterId}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      queryClient.invalidateQueries({ queryKey: ['parameter', numericParameterId] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      toast.success(isNew ? 'Параметр создан' : 'Параметр сохранён')
      navigate(`/projects/${projectId}/classification?classification=${classificationId}`)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить параметр'
      setServerError(message)
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/parameters/${numericParameterId}`),
    onSuccess: () => {
      setDeleteOpen(false)
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      toast.success('Параметр удалён')
      navigate(`/projects/${projectId}/classification?classification=${classificationId}`)
    },
    onError: (error) => {
      setDeleteOpen(false)
      const message =
        error instanceof ApiError ? error.message : 'Не удалось удалить параметр'
      setServerError(message)
      toast.error(message)
    },
  })

  const buildValueDomain = (): ValueDomain => {
    if (dataType === 'num') {
      const domain: ValueDomain = { include_min: includeMin, include_max: includeMax }
      if (domainMin.trim() !== '') domain.min = Number(domainMin)
      if (domainMax.trim() !== '') domain.max = Number(domainMax)
      if (domainStep.trim() !== '') domain.step = Number(domainStep)
      return domain
    }
    if (dataType === 'cat' || dataType === 'ord') {
      const options = optionsText
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean)
      return { options }
    }
    return {}
  }

  const buildMeasurement = () => {
    const result: Record<string, string> = {}
    for (const [key, value] of Object.entries(measurement)) {
      const trimmed = value.trim()
      if (trimmed) result[key] = trimmed
    }
    return result
  }

  const onSubmit = (values: FormValues) => {
    setServerError(null)
    const cleanCode = values.code.trim()
    const payload: Record<string, unknown> = {
      code: cleanCode,
      layer_code: values.level === 0 ? cleanCode : values.layer_code.trim() || null,
      level: values.level,
      parent_id: values.parent_id ? Number(values.parent_id) : null,
      name: values.name.trim(),
      transport_scope: transportScope,
      data_type: values.data_type,
      unit: values.data_type === 'num' ? values.unit.trim() : null,
      value_domain: buildValueDomain(),
      assignment_method: values.assignment_method,
      typical_functions: values.typical_functions.trim() || null,
      definition: values.definition.trim() || null,
      is_calculated: values.is_calculated,
      calc_formula: values.calc_formula.trim() || null,
      calc_inputs: calcInputs,
      empirical_source: values.empirical_source.trim() || null,
      relative_error:
        values.relative_error.trim() === '' ? null : Number(values.relative_error),
      influence_functions: values.influence_functions.trim() || null,
      measurement: buildMeasurement(),
      origin_stage: values.origin_stage.trim() || null,
      origin_ref: values.origin_ref.trim() || null,
    }
    saveMutation.mutate(payload)
  }

  const toggleCalcInput = (code: string) => {
    setCalcInputs((previous) =>
      previous.includes(code) ? previous.filter((item) => item !== code) : [...previous, code],
    )
  }

  const backLink =
    Number.isFinite(classificationId) && classificationId > 0
      ? `/projects/${projectId}/classification?classification=${classificationId}`
      : `/projects/${projectId}/classification`

  if (!isNew && parameterQuery.isLoading) {
    return <Skeleton className="h-96 w-full" />
  }

  if (!isNew && (parameterQuery.isError || !parameterQuery.data)) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить параметр</AlertTitle>
        <AlertDescription>
          <p>
            {parameterQuery.error instanceof ApiError
              ? parameterQuery.error.message
              : 'Проверьте соединение с сервером и повторите попытку.'}
          </p>
          <Button asChild variant="outline" size="sm" className="mt-3">
            <Link to={backLink}>К классификации</Link>
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  if (!Number.isFinite(classificationId) || classificationId <= 0) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не указана классификация</AlertTitle>
        <AlertDescription>
          <p>Откройте редактор параметра из страницы классификации.</p>
          <Button asChild variant="outline" size="sm" className="mt-3">
            <Link to={`/projects/${projectId}/classification`}>К классификации</Link>
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  if (classificationQuery.isLoading) {
    return <Skeleton className="h-96 w-full" />
  }

  if (classificationQuery.isError || !classificationQuery.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить классификацию</AlertTitle>
        <AlertDescription>
          <p>
            {classificationQuery.error instanceof ApiError
              ? classificationQuery.error.message
              : 'Проверьте соединение с сервером и повторите попытку.'}
          </p>
          <Button asChild variant="outline" size="sm" className="mt-3">
            <Link to={backLink}>К классификации</Link>
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  const classification = classificationQuery.data
  const parameter = parameterQuery.data
  const pending = saveMutation.isPending || isSubmitting

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
          <Link to={backLink}>
            <ArrowLeft className="h-4 w-4" />
            К классификации
          </Link>
        </Button>
        <PageHeader
          title={isNew ? 'Новый параметр' : `Параметр ${parameter?.code ?? ''}`}
          description="Редактор параметра классификации: форма 1.1, паспорт параметра (форма 1.2), расчётная модель (форма 1.3) и сведения об измерении (форма 4.6)."
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{classification.name}</span>
            {!isNew && parameter?.origin_stage ? (
              <Badge variant="secondary">{originLabel(parameter.origin_stage)}</Badge>
            ) : null}
            <StatusBadge status={classification.status} />
          </div>
        </PageHeader>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять параметры могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      {serverError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось сохранить параметр</AlertTitle>
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы редактора параметра"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`parameter-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`parameter-panel-${item.key}`}
            onClick={() => setTab(item.key)}
            className={cn(
              'rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === item.key
                ? 'bg-background font-medium shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
        <div
          role="tabpanel"
          id="parameter-panel-main"
          aria-labelledby="parameter-tab-main"
          hidden={tab !== 'main'}
        >
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Основное (форма 1.1)</CardTitle>
              <CardDescription>
                Идентификатор, слой, уровень детализации, тип, область значений и способ задания.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Идентификатор"
                htmlFor="parameter-code"
                required
                error={errors.code?.message}
                hint="Например, C1.visibility_m. Допустимы латинские буквы, цифры, точка и подчёркивание."
              >
                <Input id="parameter-code" {...register('code')} disabled={!canEdit} />
              </FormField>

              <FormField
                label="Название"
                htmlFor="parameter-name"
                required
                error={errors.name?.message}
              >
                <Input id="parameter-name" {...register('name')} disabled={!canEdit} />
              </FormField>

              <FormField
                label="Уровень детализации (УД)"
                htmlFor="parameter-level"
                required
                error={errors.level?.message}
              >
                {(() => {
                  const levelField = register('level', { valueAsNumber: true })
                  return (
                    <Select
                      id="parameter-level"
                      {...levelField}
                      onChange={(event) => {
                        levelField.onChange(event)
                        setValue('parent_id', '')
                      }}
                      disabled={!canEdit}
                    >
                      <option value={0}>Слой (УД 0)</option>
                      <option value={1}>Параметр (УД 1)</option>
                      <option value={2}>Уточнение (УД 2)</option>
                    </Select>
                  )
                })()}
              </FormField>

              <FormField
                label="Код слоя"
                htmlFor="parameter-layer"
                hint={level === 0 ? 'Для слоя совпадает с идентификатором.' : undefined}
                error={errors.layer_code?.message}
              >
                <Input
                  id="parameter-layer"
                  {...register('layer_code')}
                  placeholder="C1"
                  disabled={!canEdit || level === 0}
                />
              </FormField>

              <FormField
                label="Родитель"
                htmlFor="parameter-parent"
                hint={
                  level === 0
                    ? 'Слой не имеет родителя.'
                    : level === 2
                      ? 'Родителем служит параметр уровня УД 1.'
                      : 'Родителем служит слой или родитель не указан.'
                }
              >
                {level === 0 ? (
                  <Input id="parameter-parent" value="–" disabled readOnly />
                ) : (
                  <Select
                    id="parameter-parent"
                    {...register('parent_id')}
                    disabled={!canEdit}
                  >
                    <option value="">{level === 1 ? 'Без родителя' : 'Выберите родителя'}</option>
                    {parentOptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code} – {item.name}
                      </option>
                    ))}
                  </Select>
                )}
              </FormField>

              <FormField
                label="Тип параметра"
                htmlFor="parameter-data-type"
                required
                error={errors.data_type?.message}
              >
                <Select
                  id="parameter-data-type"
                  {...register('data_type')}
                  disabled={!canEdit || level === 0}
                >
                  {level === 0 ? (
                    <option value="layer">Слой (layer)</option>
                  ) : (
                    <>
                      <option value="num">Числовой (num)</option>
                      <option value="cat">Категориальный (cat)</option>
                      <option value="ord">Упорядоченный (ord)</option>
                      <option value="bool">Логический (bool)</option>
                    </>
                  )}
                </Select>
              </FormField>

              <FormField
                label="Единица измерения"
                htmlFor="parameter-unit"
                hint={dataType === 'num' ? 'Обязательна для числового параметра.' : undefined}
              >
                <Input
                  id="parameter-unit"
                  {...register('unit')}
                  placeholder="м, с, м/с, °C"
                  disabled={!canEdit || dataType !== 'num'}
                />
              </FormField>

              <FormField
                label="Способ задания"
                htmlFor="parameter-assignment"
                required
                error={errors.assignment_method?.message}
                hint="Разрешительный способ выбирается только явно."
              >
                <Select
                  id="parameter-assignment"
                  {...register('assignment_method')}
                  disabled={!canEdit}
                >
                  <option value="restrictive">Запретительный (restrictive)</option>
                  <option value="permissive">Разрешительный (permissive)</option>
                </Select>
              </FormField>

              <div className="space-y-4 sm:col-span-2">
                <h3 className="text-sm font-medium">Область значений</h3>
                {dataType === 'num' ? (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <FormField label="Минимальное значение" htmlFor="domain-min">
                      <Input
                        id="domain-min"
                        type="number"
                        step="any"
                        value={domainMin}
                        onChange={(event) => setDomainMin(event.target.value)}
                        disabled={!canEdit}
                      />
                    </FormField>
                    <FormField label="Максимальное значение" htmlFor="domain-max">
                      <Input
                        id="domain-max"
                        type="number"
                        step="any"
                        value={domainMax}
                        onChange={(event) => setDomainMax(event.target.value)}
                        disabled={!canEdit}
                      />
                    </FormField>
                    <FormField label="Шаг" htmlFor="domain-step">
                      <Input
                        id="domain-step"
                        type="number"
                        step="any"
                        value={domainStep}
                        onChange={(event) => setDomainStep(event.target.value)}
                        disabled={!canEdit}
                      />
                    </FormField>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={includeMin}
                        onChange={(event) => setIncludeMin(event.target.checked)}
                        disabled={!canEdit}
                      />
                      Включать минимальное значение
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={includeMax}
                        onChange={(event) => setIncludeMax(event.target.checked)}
                        disabled={!canEdit}
                      />
                      Включать максимальное значение
                    </label>
                  </div>
                ) : null}
                {dataType === 'cat' || dataType === 'ord' ? (
                  <FormField
                    label="Значения перечня"
                    htmlFor="domain-options"
                    hint="По одному значению в строке. Повторы не допускаются."
                  >
                    <Textarea
                      id="domain-options"
                      rows={4}
                      value={optionsText}
                      onChange={(event) => setOptionsText(event.target.value)}
                      disabled={!canEdit}
                    />
                  </FormField>
                ) : null}
                {dataType === 'bool' ? (
                  <p className="text-sm text-muted-foreground">
                    Для логического параметра область значений не задаётся (0 или 1).
                  </p>
                ) : null}
                {dataType === 'layer' ? (
                  <p className="text-sm text-muted-foreground">
                    Для слоя область значений не задаётся.
                  </p>
                ) : null}
              </div>

              <FormField
                label="Типовые функции"
                htmlFor="parameter-functions"
                className="sm:col-span-2"
              >
                <Textarea
                  id="parameter-functions"
                  rows={3}
                  {...register('typical_functions')}
                  disabled={!canEdit}
                />
              </FormField>
            </CardContent>
          </Card>
        </div>

        <div
          role="tabpanel"
          id="parameter-panel-passport"
          aria-labelledby="parameter-tab-passport"
          hidden={tab !== 'passport'}
        >
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Паспорт параметра (форма 1.2)</CardTitle>
              <CardDescription>
                Общая часть паспорта. Поля этапа 4 отмечаются в паспорте и уточняются на этапе 4.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField label="Определение" htmlFor="parameter-definition">
                <Textarea
                  id="parameter-definition"
                  rows={4}
                  {...register('definition')}
                  disabled={!canEdit}
                />
              </FormField>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  {...register('is_calculated')}
                  disabled={!canEdit}
                />
                Расчётный параметр
              </label>

              <FormField
                label="Влияние на функции (предварительно)"
                htmlFor="parameter-influence"
              >
                <Textarea
                  id="parameter-influence"
                  rows={3}
                  {...register('influence_functions')}
                  disabled={!canEdit}
                />
              </FormField>

              <FormField
                label="Поля этапа 4 (отметка)"
                htmlFor="parameter-stage4"
                hint="Отметка о заполнении полей этапа 4. Подробные сведения задаются на вкладке «Измерение»."
              >
                <Input
                  id="parameter-stage4"
                  value={measurement.stage4_fields_mark ?? ''}
                  onChange={(event) =>
                    setMeasurement((previous) => ({
                      ...previous,
                      stage4_fields_mark: event.target.value,
                    }))
                  }
                  disabled={!canEdit}
                />
              </FormField>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Этап происхождения"
                  htmlFor="parameter-origin-stage"
                  hint="Например, 1, 2, 5.dynamic."
                >
                  <Input
                    id="parameter-origin-stage"
                    {...register('origin_stage')}
                    disabled={!canEdit}
                  />
                </FormField>
                <FormField label="Ссылка на происхождение" htmlFor="parameter-origin-ref">
                  <Input
                    id="parameter-origin-ref"
                    {...register('origin_ref')}
                    disabled={!canEdit}
                  />
                </FormField>
              </div>
            </CardContent>
          </Card>
        </div>

        <div
          role="tabpanel"
          id="parameter-panel-calc"
          aria-labelledby="parameter-tab-calc"
          hidden={tab !== 'calc'}
        >
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Расчётная модель (форма 1.3)</CardTitle>
              <CardDescription>
                Заполняется для расчётных параметров. Входные параметры выбираются из кодов
                классификации.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField label="Формула" htmlFor="parameter-formula">
                <Textarea
                  id="parameter-formula"
                  rows={3}
                  {...register('calc_formula')}
                  disabled={!canEdit}
                  className="font-mono text-xs"
                />
              </FormField>

              <div className="space-y-2">
                <h3 className="text-sm font-medium">Входные параметры (идентификаторы)</h3>
                {calcOptions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    В классификации нет других параметров для выбора.
                  </p>
                ) : (
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-3">
                    {calcOptions.map((item) => (
                      <label key={item.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={calcInputs.includes(item.code)}
                          onChange={() => toggleCalcInput(item.code)}
                          disabled={!canEdit}
                        />
                        <span className="font-mono text-xs">{item.code}</span>
                        <span className="text-muted-foreground">{item.name}</span>
                      </label>
                    ))}
                  </div>
                )}
                {!isCalculated ? (
                  <p className="text-xs text-muted-foreground">
                    Параметр отмечен как нерасчётный. Входные параметры можно сохранить заранее.
                  </p>
                ) : null}
              </div>

              <FormField
                label="Эмпирическая составляющая и источник модели"
                htmlFor="parameter-empirical"
              >
                <Textarea
                  id="parameter-empirical"
                  rows={3}
                  {...register('empirical_source')}
                  disabled={!canEdit}
                />
              </FormField>

              <FormField
                label="Относительная ошибка модели"
                htmlFor="parameter-relative-error"
                hint="Число от 0 до 1."
                error={errors.relative_error?.message}
              >
                <Input
                  id="parameter-relative-error"
                  type="number"
                  step="any"
                  min={0}
                  max={1}
                  {...register('relative_error')}
                  disabled={!canEdit}
                />
              </FormField>

              <FormField label="Примечание" htmlFor="parameter-calc-note">
                <Textarea
                  id="parameter-calc-note"
                  rows={2}
                  value={measurement.calc_note ?? ''}
                  onChange={(event) =>
                    setMeasurement((previous) => ({
                      ...previous,
                      calc_note: event.target.value,
                    }))
                  }
                  disabled={!canEdit}
                />
              </FormField>
            </CardContent>
          </Card>
        </div>

        <div
          role="tabpanel"
          id="parameter-panel-measurement"
          aria-labelledby="parameter-tab-measurement"
          hidden={tab !== 'measurement'}
        >
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Измерение (форма 4.6)</CardTitle>
              <CardDescription>
                Сведения об измерении и наблюдаемости параметра. На этом шаге доступно
                редактирование черновика, полноценные проверки появятся в шаге 11.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {MEASUREMENT_FIELDS.map((field) => (
                <FormField
                  key={field.key}
                  label={field.label}
                  htmlFor={`measurement-${field.key}`}
                >
                  <Textarea
                    id={`measurement-${field.key}`}
                    rows={2}
                    value={measurement[field.key] ?? ''}
                    onChange={(event) =>
                      setMeasurement((previous) => ({
                        ...previous,
                        [field.key]: event.target.value,
                      }))
                    }
                    disabled={!canEdit}
                  />
                </FormField>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {!isNew ? (
              <Button
                type="button"
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => setDeleteOpen(true)}
                disabled={!canEdit || deleteMutation.isPending}
              >
                <Trash2 className="h-4 w-4" />
                Удалить
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" asChild>
              <Link to={backLink}>Отмена</Link>
            </Button>
            <Button type="submit" disabled={!canEdit || pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Сохранить
            </Button>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Удалить параметр?"
        description="Параметр и его дочерние уточнения будут удалены. Если параметр используется в расчётных моделях, удаление будет заблокировано."
        confirmLabel="Удалить"
        destructive
        onConfirm={async () => {
          await deleteMutation.mutateAsync().catch(() => undefined)
        }}
      />
    </div>
  )
}
