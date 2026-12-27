import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { FormField } from '@/components/common/FormField'
import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { ClassificationDetail, Parameter, ParameterDataType } from '@/types'

export function WorkflowParameterEditorPage() {
  const project = useProject()
  const projectId = project.id
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { parameterId } = useParams()
  const [searchParams] = useSearchParams()
  const isNew = parameterId === 'new'
  const numericId = isNew ? null : Number(parameterId)
  const canEdit = ['owner', 'manager', 'analyst'].includes(project.role)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [level, setLevel] = useState(Number(searchParams.get('level') ?? 1))
  const [parentId, setParentId] = useState(searchParams.get('parent_id') ?? '')
  const [layerCode, setLayerCode] = useState(searchParams.get('layer_code') ?? '')
  const [dataType, setDataType] = useState<ParameterDataType>('num')
  const [unit, setUnit] = useState('')
  const [definition, setDefinition] = useState('')
  const [minimum, setMinimum] = useState('')
  const [maximum, setMaximum] = useState('')
  const [optionsText, setOptionsText] = useState('')
  const [binsText, setBinsText] = useState('[]')
  const [useInSituations, setUseInSituations] = useState(false)
  const [granularity, setGranularity] = useState<'scene' | 'frame' | 'object'>('scene')
  const [error, setError] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)

  const parameterQuery = useQuery({
    queryKey: ['parameter', numericId],
    queryFn: () => api.get<Parameter>(`/parameters/${numericId}`),
    enabled: !isNew && numericId !== null,
  })
  const classificationId = isNew ? Number(searchParams.get('classificationId')) : parameterQuery.data?.classification_id
  const classificationQuery = useQuery({
    queryKey: ['classification', classificationId],
    queryFn: () => api.get<ClassificationDetail>(`/classifications/${classificationId}`),
    enabled: Number.isFinite(classificationId) && Number(classificationId) > 0,
  })

  useEffect(() => {
    if (!parameterQuery.data) return
    const parameter = parameterQuery.data
    setCode(parameter.code)
    setName(parameter.name)
    setLevel(parameter.level)
    setParentId(parameter.parent_id ? String(parameter.parent_id) : '')
    setLayerCode(parameter.layer_code)
    setDataType(parameter.data_type)
    setUnit(parameter.unit ?? '')
    setDefinition(parameter.definition ?? '')
    setMinimum(parameter.value_domain.min !== undefined ? String(parameter.value_domain.min) : '')
    setMaximum(parameter.value_domain.max !== undefined ? String(parameter.value_domain.max) : '')
    setOptionsText((parameter.value_domain.options ?? []).join('\n'))
    setBinsText(JSON.stringify(parameter.value_domain.bins ?? [], null, 2))
    setUseInSituations(parameter.use_in_situations ?? false)
    setGranularity(parameter.dataset_granularity ?? 'scene')
  }, [parameterQuery.data])

  const parameters = useMemo(() => classificationQuery.data?.parameters ?? [], [classificationQuery.data])
  const parents = parameters.filter((parameter) =>
    level === 1 ? parameter.level === 0 : level === 2 ? parameter.level === 1 : false,
  )
  const backLink = `/projects/${projectId}/classification?classification=${classificationId ?? ''}`

  const saveMutation = useMutation({
    mutationFn: () => {
      let valueDomain: Record<string, unknown> = {}
      if (level > 0 && dataType === 'num') {
        valueDomain = { min: Number(minimum), max: Number(maximum) }
        if (useInSituations) {
          try {
            valueDomain.bins = JSON.parse(binsText) as unknown
          } catch {
            throw new Error('Проверьте синтаксис JSON интервалов')
          }
        }
      } else if (level > 0 && (dataType === 'cat' || dataType === 'ord')) {
        valueDomain = { options: optionsText.split('\n').map((item) => item.trim()).filter(Boolean) }
      }
      const body = {
        code: code.trim(),
        name: name.trim(),
        level,
        parent_id: parentId ? Number(parentId) : null,
        layer_code: level === 0 ? code.trim() : layerCode.trim(),
        data_type: level === 0 ? 'layer' : dataType,
        unit: level > 0 && dataType === 'num' ? unit.trim() : null,
        definition: definition.trim() || null,
        assignment_method: 'restrictive',
        value_domain: valueDomain,
        use_in_situations: level > 0 && useInSituations,
        dataset_granularity: granularity,
      }
      return isNew
        ? api.post<Parameter>(`/classifications/${classificationId}/parameters`, body)
        : api.patch<Parameter>(`/parameters/${numericId}`, body)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'dataset'] })
      toast.success(isNew ? 'Параметр создан' : 'Параметр сохранён')
      navigate(backLink)
    },
    onError: (requestError) => {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : 'Не удалось сохранить параметр',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/parameters/${numericId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'dataset'] })
      toast.success('Параметр удалён')
      navigate(backLink)
    },
    onError: (requestError) => {
      setDeleteOpen(false)
      setError(requestError instanceof ApiError ? requestError.message : 'Не удалось удалить параметр')
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!code.trim() || !name.trim()) {
      setError('Укажите идентификатор и название параметра')
      return
    }
    if (level > 0 && dataType === 'num' && (!unit.trim() || minimum.trim() === '' || maximum.trim() === '')) {
      setError('Для числового параметра укажите единицу, минимум и максимум')
      return
    }
    saveMutation.mutate()
  }

  if ((!isNew && parameterQuery.isLoading) || classificationQuery.isLoading) return <Skeleton className="h-96 w-full" />
  if ((!isNew && parameterQuery.isError) || classificationQuery.isError) {
    return <Alert variant="destructive"><AlertDescription>Не удалось загрузить параметр или классификацию.</AlertDescription></Alert>
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to={backLink}><ArrowLeft className="h-4 w-4" />К классификации</Link></Button>
      <PageHeader title={isNew ? 'Новый параметр' : `Параметр ${code}`} description="Границы ОЭП, оси ситуаций и машиночитаемые атрибуты датасета." />
      <Card><CardContent className="py-6"><form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Идентификатор" htmlFor="simple-parameter-code" required>
            <Input id="simple-parameter-code" value={code} disabled={!canEdit || !isNew} onChange={(event) => setCode(event.target.value)} />
          </FormField>
          <FormField label="Название" htmlFor="simple-parameter-name" required>
            <Input id="simple-parameter-name" value={name} disabled={!canEdit} onChange={(event) => setName(event.target.value)} />
          </FormField>
          <FormField label="Уровень" htmlFor="simple-parameter-level">
            <Select id="simple-parameter-level" value={level} disabled={!canEdit || !isNew} onChange={(event) => { setLevel(Number(event.target.value)); setParentId('') }}>
              <option value={0}>Слой</option><option value={1}>Параметр</option><option value={2}>Уточнение параметра</option>
            </Select>
          </FormField>
          {level > 0 ? (
            <FormField label="Тип параметра" htmlFor="simple-parameter-type">
              <Select id="simple-parameter-type" value={dataType} disabled={!canEdit} onChange={(event) => setDataType(event.target.value as ParameterDataType)}>
                <option value="num">Числовой</option><option value="cat">Категориальный</option><option value="ord">Упорядоченный</option><option value="bool">Логический</option>
              </Select>
            </FormField>
          ) : null}
          {level > 0 ? <FormField label="Родитель" htmlFor="simple-parameter-parent"><Select id="simple-parameter-parent" value={parentId} disabled={!canEdit} onChange={(event) => setParentId(event.target.value)}><option value="">Не выбран</option>{parents.map((parent) => <option key={parent.id} value={parent.id}>{parent.code} — {parent.name}</option>)}</Select></FormField> : null}
          {level > 0 ? <FormField label="Код слоя" htmlFor="simple-parameter-layer"><Input id="simple-parameter-layer" value={layerCode} disabled={!canEdit} onChange={(event) => setLayerCode(event.target.value)} /></FormField> : null}
          {level > 0 && dataType === 'num' ? <FormField label="Единица измерения" htmlFor="simple-parameter-unit" required><Input id="simple-parameter-unit" value={unit} disabled={!canEdit} onChange={(event) => setUnit(event.target.value)} /></FormField> : null}
        </div>
        {level > 0 && dataType === 'num' ? <div className="grid gap-4 sm:grid-cols-2"><FormField label="Минимум области значений" htmlFor="simple-parameter-min" required><Input id="simple-parameter-min" type="number" step="any" value={minimum} disabled={!canEdit} onChange={(event) => setMinimum(event.target.value)} /></FormField><FormField label="Максимум области значений" htmlFor="simple-parameter-max" required><Input id="simple-parameter-max" type="number" step="any" value={maximum} disabled={!canEdit} onChange={(event) => setMaximum(event.target.value)} /></FormField></div> : null}
        {level > 0 && (dataType === 'cat' || dataType === 'ord') ? <FormField label="Машиночитаемые значения" htmlFor="simple-parameter-options" hint="По одному значению в строке."><Textarea id="simple-parameter-options" rows={5} value={optionsText} disabled={!canEdit} onChange={(event) => setOptionsText(event.target.value)} /></FormField> : null}
        {level > 0 ? (
          <div className="space-y-4 rounded-lg border p-4">
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={useInSituations} disabled={!canEdit} onChange={(event) => setUseInSituations(event.target.checked)} />Использовать как ось формирования ситуаций</label>
            <FormField label="Уровень атрибута датасета" htmlFor="simple-parameter-granularity"><Select id="simple-parameter-granularity" value={granularity} disabled={!canEdit} onChange={(event) => setGranularity(event.target.value as 'scene' | 'frame' | 'object')}><option value="scene">Сцена</option><option value="frame">Кадр</option><option value="object">Объект</option></Select></FormField>
            {useInSituations && dataType === 'num' ? <FormField label="Интервалы числовой оси (JSON)" htmlFor="simple-parameter-bins" hint='Пример: [{"code":"small","min":16,"max":50,"include_min":true,"include_max":false}]'><Textarea id="simple-parameter-bins" rows={8} className="font-mono text-xs" value={binsText} disabled={!canEdit} onChange={(event) => setBinsText(event.target.value)} /></FormField> : null}
          </div>
        ) : null}
        <FormField label="Определение" htmlFor="simple-parameter-definition"><Textarea id="simple-parameter-definition" rows={4} value={definition} disabled={!canEdit} onChange={(event) => setDefinition(event.target.value)} /></FormField>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!isNew && canEdit ? (
            <Button type="button" variant="outline" className="text-destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4" />Удалить параметр
            </Button>
          ) : <span />}
          <div className="flex gap-2"><Button asChild type="button" variant="outline"><Link to={backLink}>Отмена</Link></Button>{canEdit ? <Button type="submit" disabled={saveMutation.isPending}>Сохранить</Button> : null}</div>
        </div>
      </form></CardContent></Card>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Удалить параметр ${code}?`}
        description="Параметр и его дочерние параметры будут удалены. Также удалятся его привязки к функциям, граничные значения и ситуации, где он использовался как ось. Действие нельзя отменить."
        confirmLabel="Удалить"
        destructive
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  )
}
