import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'

import type { WorkflowSystem } from './types'

export function WorkflowSystemDialog({
  projectId,
  systems,
  editing,
  open,
  onOpenChange,
}: {
  projectId: number
  systems: WorkflowSystem[]
  editing: WorkflowSystem | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [parentId, setParentId] = useState('')
  const [kind, setKind] = useState('system')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setName(editing?.name ?? '')
    setParentId(editing?.parent_id ? String(editing.parent_id) : '')
    setKind(editing?.kind ?? 'system')
    setNotes(editing?.notes ?? '')
    setError('')
  }, [open, editing])

  const mutation = useMutation({
    mutationFn: () =>
      editing
        ? api.patch<WorkflowSystem>(`/projects/${projectId}/workflow/systems/${editing.id}`, {
            name,
            parent_id: parentId ? Number(parentId) : null,
            kind,
            notes,
          })
        : api.post<WorkflowSystem>(`/projects/${projectId}/workflow/systems`, {
            name,
            parent_id: parentId ? Number(parentId) : null,
            kind,
            notes,
          }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
      onOpenChange(false)
      toast.success(editing ? 'Система обновлена' : 'Система добавлена')
    },
    onError: (requestError) => {
      setError(requestError instanceof ApiError ? requestError.message : 'Не удалось сохранить систему')
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) {
      setError('Укажите наименование системы')
      return
    }
    mutation.mutate()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? 'Редактирование системы' : 'Новая система'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <FormField label="Наименование" htmlFor="workflow-system-name" required>
            <Input id="workflow-system-name" value={name} onChange={(event) => setName(event.target.value)} />
          </FormField>
          <FormField label="Родительская система" htmlFor="workflow-system-parent">
            <Select id="workflow-system-parent" value={parentId} onChange={(event) => setParentId(event.target.value)}>
              <option value="">Верхний уровень</option>
              {systems
                .filter((system) => system.id !== editing?.id)
                .map((system) => (
                  <option key={system.id} value={system.id}>
                    {system.name}
                  </option>
                ))}
            </Select>
          </FormField>
          <FormField label="Вид" htmlFor="workflow-system-kind">
            <Select id="workflow-system-kind" value={kind} onChange={(event) => setKind(event.target.value)}>
              <option value="system">Система</option>
              <option value="subsystem">Подсистема</option>
              <option value="external">Внешняя система</option>
            </Select>
          </FormField>
          <FormField label="Примечание" htmlFor="workflow-system-notes">
            <Textarea id="workflow-system-notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
          </FormField>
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
