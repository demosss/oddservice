import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { term } from '@/lib/terms'
import type {
  Classification,
  ClassificationDetail,
  NormativeStatement,
  Parameter,
  TransportProfile,
  TripPhase,
} from '@/types'

import { formatNumber } from './stage3'

interface PhasesTabProps {
  projectId: number
  canEdit: boolean
  profile: TransportProfile | null
  terms: Record<string, string>
}

interface RangeRow {
  key: number
  parameter_code: string
  min: string
  max: string
  unit: string
}

interface CheckboxGroupProps {
  label: string
  options: string[]
  selected: string[]
  onChange: (next: string[]) => void
}

function CheckboxGroup({ label, options, selected, onChange }: CheckboxGroupProps) {
  const toggle = (option: string) => {
    onChange(
      selected.includes(option)
        ? selected.filter((item) => item !== option)
        : [...selected, option],
    )
  }
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      {options.length === 0 ? (
        <p className="text-xs text-muted-foreground">Варианты не заданы.</p>
      ) : (
        <div className="flex flex-wrap gap-3">
          {options.map((option) => (
            <label key={option} className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={selected.includes(option)}
                onChange={() => toggle(option)}
              />
              {option}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function mergeOptions(templates: string[], selected: string[]): string[] {
  return [...new Set([...templates, ...selected])]
}

interface PhaseDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: TripPhase | null
  parameters: Parameter[]
  sectionTypes: string[]
  nodeTypes: string[]
  modifierTemplates: string[]
  normativeOptions: string[]
}

function PhaseDialog({
  open,
  onOpenChange,
  projectId,
  initial,
  parameters,
  sectionTypes,
  nodeTypes,
  modifierTemplates,
  normativeOptions,
}: PhaseDialogProps) {
  const queryClient = useQueryClient()
  const counter = useRef(0)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [order, setOrder] = useState('0')
  const [isNew, setIsNew] = useState(false)
  const [tasks, setTasks] = useState('')
  const [allowedSectionTypes, setAllowedSectionTypes] = useState<string[]>([])
  const [allowedNodeTypes, setAllowedNodeTypes] = useState<string[]>([])
  const [modifiers, setModifiers] = useState<string[]>([])
  const [normativeConditions, setNormativeConditions] = useState<string[]>([])
  const [sourceGroup, setSourceGroup] = useState('')
  const [notes, setNotes] = useState('')
  const [ranges, setRanges] = useState<RangeRow[]>([])
  const [errors, setErrors] = useState<string[]>([])

  const newRange = (partial: Partial<RangeRow> = {}): RangeRow => {
    counter.current += 1
    return { key: counter.current, parameter_code: '', min: '', max: '', unit: '', ...partial }
  }

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setCode(initial.code)
      setName(initial.name)
      setOrder(String(initial.phase_order))
      setIsNew(initial.is_new_attribute)
      setTasks(initial.tasks)
      setAllowedSectionTypes(initial.allowed_section_types)
      setAllowedNodeTypes(initial.allowed_node_types)
      setModifiers(initial.modifiers)
      setNormativeConditions(initial.normative_conditions)
      setSourceGroup(initial.source_group)
      setNotes(initial.notes)
      setRanges(
        initial.parameter_ranges.map((item) =>
          newRange({
            parameter_code: item.parameter_code,
            min: item.min === null ? '' : String(item.min),
            max: item.max === null ? '' : String(item.max),
            unit: item.unit ?? '',
          }),
        ),
      )
    } else {
      setCode('')
      setName('')
      setOrder('0')
      setIsNew(false)
      setTasks('')
      setAllowedSectionTypes([])
      setAllowedNodeTypes([])
      setModifiers([])
      setNormativeConditions([])
      setSourceGroup('')
      setNotes('')
      setRanges([newRange()])
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<TripPhase>(`/stage3/phases/${initial.id}`, body)
        : api.post<TripPhase>(`/projects/${projectId}/stage3/phases`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? `Фаза ${saved.code} обновлена` : `Фаза ${saved.code} добавлена`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить фазу'
      setErrors([message])
      toast.error(message)
    },
  })

  const updateRange = (key: number, patch: Partial<RangeRow>) => {
    setRanges((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    )
  }

  const handleParameterChange = (key: number, codeValue: string) => {
    const parameter = parameters.find((item) => item.code === codeValue)
    updateRange(key, {
      parameter_code: codeValue,
      unit: parameter?.unit ?? '',
    })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: string[] = []
    if (!name.trim()) nextErrors.push('Укажите наименование фазы')
    const parameterRanges = ranges
      .filter((row) => row.parameter_code.trim())
      .map((row) => ({
        parameter_code: row.parameter_code.trim(),
        min: row.min.trim() === '' ? null : Number(row.min),
        max: row.max.trim() === '' ? null : Number(row.max),
        unit: row.unit.trim() || null,
      }))
    if (parameterRanges.some((item) => item.min === null || item.max === null)) {
      nextErrors.push('Для каждого параметра фазы укажите минимум и максимум')
    }
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    saveMutation.mutate({
      code: code.trim() || null,
      name: name.trim(),
      phase_order: Number(order) || 0,
      is_new_attribute: isNew,
      tasks: tasks.trim(),
      allowed_section_types: allowedSectionTypes,
      allowed_node_types: allowedNodeTypes,
      parameter_ranges: parameterRanges,
      modifiers,
      normative_conditions: normativeConditions,
      source_group: sourceGroup.trim(),
      notes: notes.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование фазы ${initial.code}` : 'Новая фаза с параметрами'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.8. Диапазоны параметров задаются с запасом: 10 % размаха, но не менее 1 %
            наибольшего модуля значения. Ночь, туман, лёд и сильный ветер задаются модификаторами.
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

          <div className="grid gap-4 md:grid-cols-4">
            <FormField label="Код" htmlFor="phase-code" hint="Пусто – автоматически Ф-01.">
              <Input id="phase-code" value={code} onChange={(event) => setCode(event.target.value)} />
            </FormField>
            <FormField label="Наименование" htmlFor="phase-name" required className="md:col-span-2">
              <Input id="phase-name" value={name} onChange={(event) => setName(event.target.value)} />
            </FormField>
            <FormField label="Порядок" htmlFor="phase-order">
              <Input
                id="phase-order"
                type="number"
                min={0}
                value={order}
                onChange={(event) => setOrder(event.target.value)}
              />
            </FormField>
          </div>

          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={isNew}
              onChange={(event) => setIsNew(event.target.checked)}
            />
            Новое значение атрибута «фаза» (передать на этап 1)
          </label>

          <FormField label="Состав задач" htmlFor="phase-tasks">
            <Textarea
              id="phase-tasks"
              rows={2}
              value={tasks}
              onChange={(event) => setTasks(event.target.value)}
            />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Параметры фазы и диапазоны</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRanges((previous) => [...previous, newRange()])}
                disabled={parameters.length === 0}
              >
                <Plus className="h-4 w-4" />
                Добавить параметр
              </Button>
            </div>
            {parameters.length === 0 ? (
              <Alert>
                <AlertDescription>
                  Для задания параметров фазы нужна классификация параметров проекта.
                </AlertDescription>
              </Alert>
            ) : null}
            {ranges.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                Параметры не добавлены. У каждой фазы должны быть параметры.
              </p>
            ) : (
              <div className="space-y-2">
                {ranges.map((row, index) => (
                  <div key={row.key} className="grid gap-2 rounded-md border p-3 md:grid-cols-12">
                    <Select
                      className="md:col-span-5"
                      aria-label={`Параметр фазы ${index + 1}`}
                      value={row.parameter_code}
                      onChange={(event) => handleParameterChange(row.key, event.target.value)}
                    >
                      <option value="">– выберите параметр –</option>
                      {parameters
                        .filter((item) => item.data_type !== 'layer')
                        .map((item) => (
                          <option key={item.id} value={item.code}>
                            {item.code} – {item.name}
                          </option>
                        ))}
                    </Select>
                    <Input
                      className="md:col-span-2"
                      aria-label={`Минимум параметра ${index + 1}`}
                      type="number"
                      step="any"
                      placeholder="Минимум"
                      value={row.min}
                      onChange={(event) => updateRange(row.key, { min: event.target.value })}
                    />
                    <Input
                      className="md:col-span-2"
                      aria-label={`Максимум параметра ${index + 1}`}
                      type="number"
                      step="any"
                      placeholder="Максимум"
                      value={row.max}
                      onChange={(event) => updateRange(row.key, { max: event.target.value })}
                    />
                    <Input
                      className="md:col-span-2"
                      aria-label={`Единица измерения параметра ${index + 1}`}
                      placeholder="Ед."
                      value={row.unit}
                      onChange={(event) => updateRange(row.key, { unit: event.target.value })}
                    />
                    <div className="flex items-center justify-end md:col-span-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Удалить параметр ${index + 1}`}
                        onClick={() =>
                          setRanges((previous) => previous.filter((item) => item.key !== row.key))
                        }
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <CheckboxGroup
              label={`Допустимые типы ${term({}, 'route_section')}`}
              options={mergeOptions(sectionTypes, allowedSectionTypes)}
              selected={allowedSectionTypes}
              onChange={setAllowedSectionTypes}
            />
            <CheckboxGroup
              label={`Допустимые типы ${term({}, 'route_node')}`}
              options={mergeOptions(nodeTypes, allowedNodeTypes)}
              selected={allowedNodeTypes}
              onChange={setAllowedNodeTypes}
            />
            <CheckboxGroup
              label="Модификаторы"
              options={mergeOptions(modifierTemplates, modifiers)}
              selected={modifiers}
              onChange={setModifiers}
            />
            <CheckboxGroup
              label="Нормативные граничные условия (этап 2)"
              options={mergeOptions(normativeOptions, normativeConditions)}
              selected={normativeConditions}
              onChange={setNormativeConditions}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Источник (группа участков, типовая фаза)" htmlFor="phase-source">
              <Input
                id="phase-source"
                value={sourceGroup}
                onChange={(event) => setSourceGroup(event.target.value)}
              />
            </FormField>
            <FormField label="Примечания" htmlFor="phase-notes">
              <Input
                id="phase-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </FormField>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saveMutation.isPending}>
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить фазу
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function PhasesTab({ projectId, canEdit, profile, terms }: PhasesTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<TripPhase | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<TripPhase | null>(null)

  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })
  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })
  const statementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'statements'],
    queryFn: () =>
      api.get<NormativeStatement[]>(`/projects/${projectId}/stage2/statements`),
  })

  const activeClassification = useMemo(() => {
    const items = [...(classificationsQuery.data ?? [])]
    items.sort(
      (first, second) =>
        second.updated_at.localeCompare(first.updated_at) || second.id - first.id,
    )
    return items[0] ?? null
  }, [classificationsQuery.data])

  const classificationDetailQuery = useQuery({
    queryKey: [
      'project',
      projectId,
      'stage3',
      'classification',
      activeClassification?.id,
    ],
    queryFn: () =>
      api.get<ClassificationDetail>(`/classifications/${activeClassification?.id}`),
    enabled: Boolean(activeClassification),
  })

  const parameters = useMemo(
    () => classificationDetailQuery.data?.parameters ?? [],
    [classificationDetailQuery.data],
  )
  const parameterByCode = useMemo(
    () => new Map(parameters.map((item) => [item.code, item])),
    [parameters],
  )
  const phases = phasesQuery.data ?? []
  const normativeOptions = useMemo(
    () => (statementsQuery.data ?? []).map((item) => item.code),
    [statementsQuery.data],
  )

  const deleteMutation = useMutation({
    mutationFn: (phaseId: number) => api.delete(`/stage3/phases/${phaseId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success('Фаза удалена')
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить фазу')
    },
  })

  if (phasesQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">
            {term(terms, 'phase')}: задачи, параметры, модификаторы (форма 3.8)
          </h2>
          <p className="text-sm text-muted-foreground">
            Проверка 3.8а: каждый элемент графа попадает ровно в одну фазу своего типа. Ночь,
            туман, лёд и сильный ветер оформляются модификаторами, а не фазами.
          </p>
        </div>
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
            Добавить фазу
          </Button>
        ) : null}
      </div>

      {phases.length === 0 ? (
        <Alert>
          <AlertTitle>Фазы не заданы</AlertTitle>
          <AlertDescription>
            Создайте фазы по группам участков и видам узлов. У каждой фазы должны быть параметры
            с диапазонами и запасом.
          </AlertDescription>
        </Alert>
      ) : (
        <div className="space-y-4">
          {phases.map((phase) => (
            <Card key={phase.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">{phase.code}</span>
                      <CardTitle className="text-base">{phase.name}</CardTitle>
                      {phase.is_new_attribute ? (
                        <Badge variant="secondary">Новое значение атрибута</Badge>
                      ) : null}
                    </div>
                    {phase.tasks ? <p className="text-sm">{phase.tasks}</p> : null}
                  </div>
                  {canEdit ? (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Редактировать фазу ${phase.code}`}
                        onClick={() => {
                          setEditing(phase)
                          setDialogOpen(true)
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Удалить фазу ${phase.code}`}
                        onClick={() => setDeleteTarget(phase)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="flex flex-wrap gap-2">
                  {phase.allowed_section_types.map((item) => (
                    <Badge key={item} variant="secondary">
                      {term(terms, 'route_section')}: {item}
                    </Badge>
                  ))}
                  {phase.allowed_node_types.map((item) => (
                    <Badge key={item} variant="secondary">
                      {term(terms, 'route_node')}: {item}
                    </Badge>
                  ))}
                  {phase.modifiers.map((item) => (
                    <Badge key={item} variant="outline">
                      Модификатор: {item}
                    </Badge>
                  ))}
                  {phase.normative_conditions.map((item) => (
                    <Badge key={item} variant="muted">
                      Норма: {item}
                    </Badge>
                  ))}
                </div>

                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[700px] text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Код параметра</th>
                        <th className="px-3 py-2 font-medium">Минимум</th>
                        <th className="px-3 py-2 font-medium">Максимум</th>
                        <th className="px-3 py-2 font-medium">Запас</th>
                        <th className="px-3 py-2 font-medium">Итоговый диапазон</th>
                        <th className="px-3 py-2 font-medium">Единица</th>
                      </tr>
                    </thead>
                    <tbody>
                      {phase.parameter_ranges_calculated.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">
                            Параметры фазы не заданы.
                          </td>
                        </tr>
                      ) : (
                        phase.parameter_ranges_calculated.map((item) => {
                          const parameter = parameterByCode.get(item.parameter_code)
                          return (
                            <tr key={item.parameter_code} className="border-b last:border-0">
                              <td className="px-3 py-2">
                                <div className="space-y-0.5">
                                  <p className="font-mono text-xs">{item.parameter_code}</p>
                                  {parameter ? (
                                    <p className="text-xs text-muted-foreground">{parameter.name}</p>
                                  ) : null}
                                </div>
                              </td>
                              <td className="px-3 py-2">{formatNumber(item.min, 3)}</td>
                              <td className="px-3 py-2">{formatNumber(item.max, 3)}</td>
                              <td className="px-3 py-2">{formatNumber(item.margin, 3)}</td>
                              <td className="px-3 py-2">
                                {item.calculated_min === null || item.calculated_max === null
                                  ? '–'
                                  : `[${formatNumber(item.calculated_min, 3)}; ${formatNumber(item.calculated_max, 3)}]`}
                              </td>
                              <td className="px-3 py-2">{item.unit ?? parameter?.unit ?? '–'}</td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                  <span>Источник: {phase.source_group || '–'}</span>
                  <span>Примечания: {phase.notes || '–'}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <PhaseDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        initial={editing}
        parameters={parameters}
        sectionTypes={profile?.config.section_templates ?? []}
        nodeTypes={profile?.config.node_templates ?? []}
        modifierTemplates={profile?.config.modifier_templates ?? []}
        normativeOptions={normativeOptions}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить фазу?"
        description={
          deleteTarget ? `Фаза ${deleteTarget.code} «${deleteTarget.name}» будет удалена.` : ''
        }
        confirmLabel="Удалить фазу"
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
