import { useEffect, useState, type FormEvent } from 'react'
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
import type { Parameter } from '@/types'

import type { WorkflowFunction, WorkflowPhase, WorkflowSystem } from './types'

function toggle(values: string[], value: string) {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value]
}

export function WorkflowFunctionDialog({
  projectId,
  systems,
  phases,
  parameters,
  editing,
  open,
  onOpenChange,
}: {
  projectId: number
  systems: WorkflowSystem[]
  phases: WorkflowPhase[]
  parameters: Parameter[]
  editing: WorkflowFunction | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [systemId, setSystemId] = useState('')
  const [name, setName] = useState('')
  const [tasks, setTasks] = useState('')
  const [phaseCodes, setPhaseCodes] = useState<string[]>([])
  const [parameterCodes, setParameterCodes] = useState<string[]>([])
  const [sortOrder, setSortOrder] = useState('0')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setSystemId(editing?.system_id ? String(editing.system_id) : (systems[0] ? String(systems[0].id) : ''))
    setName(editing?.name ?? '')
    setTasks(editing?.tasks ?? '')
    setPhaseCodes(editing?.phase_codes ?? [])
    setParameterCodes(editing?.parameter_codes ?? [])
    setSortOrder(String(editing?.sort_order ?? 0))
    setNotes(editing?.notes ?? '')
    setError('')
  }, [open, editing, systems])

  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        system_id: Number(systemId),
        name,
        tasks,
        phase_codes: phaseCodes,
        parameter_codes: parameterCodes,
        sort_order: Number(sortOrder),
        notes,
      }
      return editing
        ? api.patch<WorkflowFunction>(`/projects/${projectId}/workflow/functions/${editing.id}`, body)
        : api.post<WorkflowFunction>(`/projects/${projectId}/workflow/functions`, body)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
      onOpenChange(false)
      toast.success(editing ? 'Функция обновлена' : 'Функция добавлена')
    },
    onError: (requestError) => {
      setError(requestError instanceof ApiError ? requestError.message : 'Не удалось сохранить функцию')
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!systemId || !name.trim()) {
      setError('Выберите систему и укажите наименование функции')
      return
    }
    if (phaseCodes.length === 0 || parameterCodes.length === 0) {
      setError('Выберите хотя бы одну фазу и один числовой параметр')
      return
    }
    mutation.mutate()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Редактирование функции' : 'Новая функция системы'}</DialogTitle>
          <DialogDescription>
            Выбранные фазы и параметры определят строки рабочей таблицы границ.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Система" htmlFor="workflow-function-system" required>
              <Select id="workflow-function-system" value={systemId} onChange={(event) => setSystemId(event.target.value)}>
                <option value="">Выберите систему</option>
                {systems.map((system) => (
                  <option key={system.id} value={system.id}>
                    {system.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Наименование функции" htmlFor="workflow-function-name" required>
              <Input id="workflow-function-name" value={name} onChange={(event) => setName(event.target.value)} />
            </FormField>
          </div>
          <FormField label="Задачи функции" htmlFor="workflow-function-tasks">
            <Textarea id="workflow-function-tasks" value={tasks} onChange={(event) => setTasks(event.target.value)} />
          </FormField>
          <div className="grid gap-4 md:grid-cols-2">
            <fieldset className="space-y-2 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">Фазы рейса</legend>
              {phases.map((phase) => (
                <label key={phase.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={phaseCodes.includes(phase.code)}
                    onChange={() => setPhaseCodes(toggle(phaseCodes, phase.code))}
                  />
                  <span>{phase.code} — {phase.name}</span>
                </label>
              ))}
            </fieldset>
            <fieldset className="space-y-2 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">Числовые параметры</legend>
              {parameters.map((parameter) => (
                <label key={parameter.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={parameterCodes.includes(parameter.code)}
                    onChange={() => setParameterCodes(toggle(parameterCodes, parameter.code))}
                  />
                  <span>
                    {parameter.code} — {parameter.name}
                    {parameter.unit ? `, ${parameter.unit}` : ''}
                  </span>
                </label>
              ))}
            </fieldset>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Порядок" htmlFor="workflow-function-order">
              <Input
                id="workflow-function-order"
                type="number"
                min={0}
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)}
              />
            </FormField>
            <FormField label="Примечание" htmlFor="workflow-function-notes">
              <Input id="workflow-function-notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
            </FormField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              Сохранить
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
