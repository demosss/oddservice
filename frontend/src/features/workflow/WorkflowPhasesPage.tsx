import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { FormField } from '@/components/common/FormField'
import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'

import type { WorkflowPhase } from './types'

interface PhaseForm {
  name: string
  phase_order: string
  tasks: string
  notes: string
}

const EMPTY_FORM: PhaseForm = { name: '', phase_order: '0', tasks: '', notes: '' }

export function WorkflowPhasesPage() {
  const project = useProject()
  const projectId = project.id
  const canEdit = ['owner', 'manager', 'analyst'].includes(project.role)
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<WorkflowPhase | null>(null)
  const [deleting, setDeleting] = useState<WorkflowPhase | null>(null)
  const [form, setForm] = useState<PhaseForm>(EMPTY_FORM)
  const [error, setError] = useState('')

  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'workflow', 'phases'],
    queryFn: () => api.get<WorkflowPhase[]>(`/projects/${projectId}/workflow/phases`),
  })

  useEffect(() => {
    if (!dialogOpen) return
    setError('')
    setForm(
      editing
        ? {
            name: editing.name,
            phase_order: String(editing.phase_order),
            tasks: editing.tasks,
            notes: editing.notes,
          }
        : { ...EMPTY_FORM, phase_order: String((phasesQuery.data?.length ?? 0) + 1) },
    )
  }, [dialogOpen, editing, phasesQuery.data?.length])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
  }
  const saveMutation = useMutation({
    mutationFn: () =>
      editing
        ? api.patch<WorkflowPhase>(`/projects/${projectId}/workflow/phases/${editing.id}`, {
            ...form,
            phase_order: Number(form.phase_order),
          })
        : api.post<WorkflowPhase>(`/projects/${projectId}/workflow/phases`, {
            ...form,
            phase_order: Number(form.phase_order),
          }),
    onSuccess: () => {
      invalidate()
      setDialogOpen(false)
      toast.success(editing ? 'Фаза обновлена' : 'Фаза добавлена')
    },
    onError: (requestError) => {
      setError(requestError instanceof ApiError ? requestError.message : 'Не удалось сохранить фазу')
    },
  })
  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/workflow/phases/${id}`),
    onSuccess: () => {
      invalidate()
      setDeleting(null)
      toast.success('Фаза удалена')
    },
    onError: (requestError) => {
      toast.error(requestError instanceof ApiError ? requestError.message : 'Не удалось удалить фазу')
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!form.name.trim()) {
      setError('Укажите наименование фазы')
      return
    }
    saveMutation.mutate()
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Шаг 2. Фазы рейса"
        description="Определите последовательность фаз и задачи, выполняемые в каждой фазе."
      >
        {canEdit ? (
          <Button
            onClick={() => {
              setEditing(null)
              setDialogOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Добавить фазу
          </Button>
        ) : null}
      </PageHeader>

      {phasesQuery.isLoading ? <Skeleton className="h-64 w-full" /> : null}
      {phasesQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить фазы</AlertTitle>
          <AlertDescription>Проверьте соединение и повторите попытку.</AlertDescription>
        </Alert>
      ) : null}
      {phasesQuery.data?.length === 0 ? (
        <Alert>
          <AlertTitle>Фазы ещё не добавлены</AlertTitle>
          <AlertDescription>Добавьте первую фазу, например «Подготовка к рейсу» или «Движение по маршруту».</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-3">
        {phasesQuery.data?.map((phase) => (
          <Card key={phase.id}>
            <CardContent className="flex items-start gap-4 py-4">
              <div className="w-20 shrink-0">
                <p className="font-mono text-sm">{phase.code}</p>
                <p className="text-xs text-muted-foreground">Порядок: {phase.phase_order}</p>
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-medium">{phase.name}</h2>
                {phase.tasks ? <p className="mt-1 text-sm text-muted-foreground">{phase.tasks}</p> : null}
                {phase.notes ? <p className="mt-1 text-xs text-muted-foreground">{phase.notes}</p> : null}
              </div>
              {canEdit ? (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Редактировать фазу ${phase.name}`}
                    onClick={() => {
                      setEditing(phase)
                      setDialogOpen(true)
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Удалить фазу ${phase.name}`}
                    onClick={() => setDeleting(phase)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Редактирование фазы' : 'Новая фаза рейса'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <FormField label="Наименование" htmlFor="workflow-phase-name" required>
              <Input
                id="workflow-phase-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </FormField>
            <FormField label="Порядок" htmlFor="workflow-phase-order">
              <Input
                id="workflow-phase-order"
                type="number"
                min={0}
                value={form.phase_order}
                onChange={(event) => setForm({ ...form, phase_order: event.target.value })}
              />
            </FormField>
            <FormField label="Состав задач" htmlFor="workflow-phase-tasks">
              <Textarea
                id="workflow-phase-tasks"
                value={form.tasks}
                onChange={(event) => setForm({ ...form, tasks: event.target.value })}
              />
            </FormField>
            <FormField label="Примечание" htmlFor="workflow-phase-notes">
              <Textarea
                id="workflow-phase-notes"
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
              />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                Сохранить
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Удалить фазу?"
        description="Фаза, связанные с ней пары и граничные значения будут удалены."
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleting) deleteMutation.mutate(deleting.id)
        }}
      />
    </div>
  )
}
