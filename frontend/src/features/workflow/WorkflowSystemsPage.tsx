import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Classification, ClassificationDetail } from '@/types'

import { WorkflowFunctionDialog } from './WorkflowFunctionDialog'
import { WorkflowSystemDialog } from './WorkflowSystemDialog'
import { WorkflowSystemTree } from './WorkflowSystemTree'
import type { WorkflowFunction, WorkflowPhase, WorkflowSystem } from './types'

export function WorkflowSystemsPage() {
  const project = useProject()
  const projectId = project.id
  const canEdit = ['owner', 'manager', 'analyst'].includes(project.role)
  const queryClient = useQueryClient()
  const [systemDialogOpen, setSystemDialogOpen] = useState(false)
  const [functionDialogOpen, setFunctionDialogOpen] = useState(false)
  const [editingSystem, setEditingSystem] = useState<WorkflowSystem | null>(null)
  const [editingFunction, setEditingFunction] = useState<WorkflowFunction | null>(null)
  const [deletingSystem, setDeletingSystem] = useState<WorkflowSystem | null>(null)
  const [deletingFunction, setDeletingFunction] = useState<WorkflowFunction | null>(null)

  const systemsQuery = useQuery({
    queryKey: ['project', projectId, 'workflow', 'systems'],
    queryFn: () => api.get<WorkflowSystem[]>(`/projects/${projectId}/workflow/systems`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'workflow', 'functions'],
    queryFn: () => api.get<WorkflowFunction[]>(`/projects/${projectId}/workflow/functions`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'workflow', 'phases'],
    queryFn: () => api.get<WorkflowPhase[]>(`/projects/${projectId}/workflow/phases`),
  })
  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })
  const activeClassification = useMemo(
    () => [...(classificationsQuery.data ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0],
    [classificationsQuery.data],
  )
  const classificationQuery = useQuery({
    queryKey: ['classification', activeClassification?.id],
    queryFn: () => api.get<ClassificationDetail>(`/classifications/${activeClassification?.id}`),
    enabled: Boolean(activeClassification),
  })
  const parameters = useMemo(
    () => (classificationQuery.data?.parameters ?? []).filter((parameter) => parameter.level > 0),
    [classificationQuery.data],
  )
  const systems = useMemo(() => systemsQuery.data ?? [], [systemsQuery.data])
  const functions = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })

  const deleteSystemMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/workflow/systems/${id}`),
    onSuccess: () => {
      invalidate()
      setDeletingSystem(null)
      toast.success('Система удалена')
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить систему'),
  })
  const deleteFunctionMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/workflow/functions/${id}`),
    onSuccess: () => {
      invalidate()
      setDeletingFunction(null)
      toast.success('Функция удалена')
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить функцию'),
  })

  const loading = systemsQuery.isLoading || functionsQuery.isLoading || phasesQuery.isLoading

  return (
    <div className="space-y-6">
      <PageHeader
        title="Шаг 3. Системы и функции"
        description="Иерархия систем и подсистем с функциями, фазами рейса и параметрами ОЭП внутри соответствующих узлов."
      >
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <>
              <Button variant="outline" onClick={() => { setEditingSystem(null); setSystemDialogOpen(true) }}>
                <Plus className="h-4 w-4" />Добавить систему
              </Button>
              <Button
                onClick={() => { setEditingFunction(null); setFunctionDialogOpen(true) }}
                disabled={systems.length === 0 || (phasesQuery.data?.length ?? 0) === 0 || parameters.length === 0}
              >
                <Plus className="h-4 w-4" />Добавить функцию
              </Button>
            </>
          ) : null}
        </div>
      </PageHeader>

      {systems.length > 0 && ((phasesQuery.data?.length ?? 0) === 0 || parameters.length === 0) ? (
        <Alert>
          <AlertTitle>Нужны исходные данные</AlertTitle>
          <AlertDescription>Для добавления функции сначала создайте хотя бы одну фазу и один параметр классификации.</AlertDescription>
        </Alert>
      ) : null}
      {loading ? <Skeleton className="h-64 w-full" /> : null}
      {systemsQuery.isError || functionsQuery.isError ? (
        <Alert variant="destructive"><AlertDescription>Не удалось загрузить системы и функции.</AlertDescription></Alert>
      ) : null}
      {systems.length === 0 && !loading ? <Alert><AlertDescription>Добавьте первую систему проекта.</AlertDescription></Alert> : null}

      {systems.length > 0 ? (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-semibold">Иерархия систем и функций</h2>
            <p className="text-sm text-muted-foreground">Подсистемы вложены в родительские системы, а функции расположены в узле, к которому привязаны.</p>
          </div>
          <WorkflowSystemTree
            systems={systems}
            functions={functions}
            canEdit={canEdit}
            onEditSystem={(system) => { setEditingSystem(system); setSystemDialogOpen(true) }}
            onDeleteSystem={setDeletingSystem}
            onEditFunction={(func) => { setEditingFunction(func); setFunctionDialogOpen(true) }}
            onDeleteFunction={setDeletingFunction}
          />
        </section>
      ) : null}

      <WorkflowSystemDialog
        projectId={projectId}
        systems={systems}
        editing={editingSystem}
        open={systemDialogOpen}
        onOpenChange={setSystemDialogOpen}
      />
      <WorkflowFunctionDialog
        projectId={projectId}
        systems={systems}
        phases={phasesQuery.data ?? []}
        parameters={parameters}
        editing={editingFunction}
        open={functionDialogOpen}
        onOpenChange={setFunctionDialogOpen}
      />
      <ConfirmDialog
        open={deletingSystem !== null}
        onOpenChange={(open) => !open && setDeletingSystem(null)}
        title="Удалить систему?"
        description="Систему можно удалить только после удаления или перемещения её подсистем и функций."
        confirmLabel="Удалить"
        destructive
        onConfirm={() => { if (deletingSystem) deleteSystemMutation.mutate(deletingSystem.id) }}
      />
      <ConfirmDialog
        open={deletingFunction !== null}
        onOpenChange={(open) => !open && setDeletingFunction(null)}
        title="Удалить функцию?"
        description="Функция, связанные пары и введённые для них граничные значения будут удалены."
        confirmLabel="Удалить"
        destructive
        onConfirm={() => { if (deletingFunction) deleteFunctionMutation.mutate(deletingFunction.id) }}
      />
    </div>
  )
}
