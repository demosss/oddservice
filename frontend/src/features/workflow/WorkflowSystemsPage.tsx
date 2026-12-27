import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Classification, ClassificationDetail } from '@/types'

import { WorkflowFunctionDialog } from './WorkflowFunctionDialog'
import { WorkflowSystemDialog } from './WorkflowSystemDialog'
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
    () =>
      (classificationQuery.data?.parameters ?? []).filter(
        (parameter) => parameter.level > 0 && parameter.data_type === 'num',
      ),
    [classificationQuery.data],
  )
  const systems = useMemo(() => systemsQuery.data ?? [], [systemsQuery.data])
  const functions = functionsQuery.data ?? []
  const systemById = useMemo(() => new Map(systems.map((system) => [system.id, system])), [systems])

  const deleteSystemMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/workflow/systems/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
      setDeletingSystem(null)
      toast.success('Система удалена')
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить систему'),
  })
  const deleteFunctionMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/workflow/functions/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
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
        description="Выполните декомпозицию систем, затем свяжите каждую функцию с фазами рейса и числовыми параметрами."
      >
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setEditingSystem(null)
                  setSystemDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Добавить систему
              </Button>
              <Button
                onClick={() => {
                  setEditingFunction(null)
                  setFunctionDialogOpen(true)
                }}
                disabled={systems.length === 0 || (phasesQuery.data?.length ?? 0) === 0 || parameters.length === 0}
              >
                <Plus className="h-4 w-4" />
                Добавить функцию
              </Button>
            </>
          ) : null}
        </div>
      </PageHeader>

      {systems.length > 0 && ((phasesQuery.data?.length ?? 0) === 0 || parameters.length === 0) ? (
        <Alert>
          <AlertTitle>Нужны исходные данные</AlertTitle>
          <AlertDescription>
            Для добавления функции сначала создайте хотя бы одну фазу и один числовой параметр классификации.
          </AlertDescription>
        </Alert>
      ) : null}
      {loading ? <Skeleton className="h-64 w-full" /> : null}
      {systemsQuery.isError || functionsQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>Не удалось загрузить системы и функции.</AlertDescription>
        </Alert>
      ) : null}

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">Декомпозиция систем</h2>
          <p className="text-sm text-muted-foreground">Системы могут быть вложены друг в друга.</p>
        </div>
        {systems.length === 0 && !loading ? (
          <Alert>
            <AlertDescription>Добавьте первую систему проекта.</AlertDescription>
          </Alert>
        ) : null}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {systems.map((system) => (
            <Card key={system.id}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardDescription>{system.code}</CardDescription>
                    <CardTitle className="text-base">{system.name}</CardTitle>
                  </div>
                  {canEdit ? (
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Редактировать систему ${system.name}`}
                        onClick={() => {
                          setEditingSystem(system)
                          setSystemDialogOpen(true)
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Удалить систему ${system.name}`}
                        onClick={() => setDeletingSystem(system)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Badge variant="secondary">{system.kind}</Badge>
                {system.parent_id ? (
                  <p className="text-muted-foreground">Входит в: {systemById.get(system.parent_id)?.name ?? '—'}</p>
                ) : null}
                {system.notes ? <p>{system.notes}</p> : null}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">Функции систем</h2>
          <p className="text-sm text-muted-foreground">Пары «фаза × функция» создаются автоматически после сохранения.</p>
        </div>
        {functions.length === 0 && !loading ? (
          <Alert>
            <AlertDescription>Функции ещё не добавлены.</AlertDescription>
          </Alert>
        ) : null}
        <div className="space-y-3">
          {functions.map((func) => (
            <Card key={func.id}>
              <CardContent className="flex items-start gap-4 py-4">
                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <p className="font-mono text-xs text-muted-foreground">{func.code} · {func.system_name}</p>
                    <h3 className="font-medium">{func.name}</h3>
                    {func.tasks ? <p className="mt-1 text-sm text-muted-foreground">{func.tasks}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {func.phase_codes.map((code) => <Badge key={code} variant="secondary">{code}</Badge>)}
                    {func.parameter_codes.map((code) => <Badge key={code} variant="outline">{code}</Badge>)}
                  </div>
                </div>
                {canEdit ? (
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Редактировать функцию ${func.name}`}
                      onClick={() => {
                        setEditingFunction(func)
                        setFunctionDialogOpen(true)
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Удалить функцию ${func.name}`}
                      onClick={() => setDeletingFunction(func)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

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
        onConfirm={() => {
          if (deletingSystem) deleteSystemMutation.mutate(deletingSystem.id)
        }}
      />
      <ConfirmDialog
        open={deletingFunction !== null}
        onOpenChange={(open) => !open && setDeletingFunction(null)}
        title="Удалить функцию?"
        description="Функция, связанные пары и введённые для них граничные значения будут удалены."
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deletingFunction) deleteFunctionMutation.mutate(deletingFunction.id)
        }}
      />
    </div>
  )
}
