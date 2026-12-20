import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Compass, FolderPlus, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { UserMenu } from '@/components/layout/UserMenu'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/AuthProvider'
import { ProjectCard } from '@/features/projects/ProjectCard'
import { api, ApiError } from '@/lib/api'
import type { Project } from '@/types'

export function ProjectsPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null)

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get<Project[]>('/projects'),
  })

  const deleteMutation = useMutation({
    mutationFn: (projectId: number) => api.delete(`/projects/${projectId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['transport-profiles'] })
      setProjectToDelete(null)
      toast.success('Проект удалён')
    },
    onError: (error) => {
      setProjectToDelete(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить проект')
    },
  })

  const projects = projectsQuery.data ?? []
  const isAdmin = user?.global_role === 'admin'

  const handleDelete = async () => {
    if (!projectToDelete) return
    await deleteMutation.mutateAsync(projectToDelete.id).catch(() => undefined)
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container flex h-16 items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold leading-none">Методика ОЭП/ПУЭ</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Универсальная методика для автономного транспорта
              </p>
            </div>
          </div>
          <UserMenu />
        </div>
      </header>
      <main className="container py-8">
        <PageHeader title="Проекты" description="Выберите проект или создайте новый для работы по методике.">
          <Button asChild>
            <Link to="/projects/new">
              <Plus className="h-4 w-4" />
              Новый проект
            </Link>
          </Button>
        </PageHeader>

        {projectsQuery.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((item) => (
              <Skeleton key={item} className="h-40 w-full rounded-xl" />
            ))}
          </div>
        ) : null}

        {projectsQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить проекты</AlertTitle>
            <AlertDescription>
              <p>Проверьте соединение с сервером и повторите попытку.</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => projectsQuery.refetch()}>
                Повторить
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {!projectsQuery.isLoading && !projectsQuery.isError && projects.length === 0 ? (
          <EmptyState
            icon={FolderPlus}
            title="Проектов пока нет"
            description="Создайте первый проект: выберите вид автономного транспорта и начните с классификации параметров."
            action={
              <Button asChild>
                <Link to="/projects/new">
                  <Plus className="h-4 w-4" />
                  Создать проект
                </Link>
              </Button>
            }
          />
        ) : null}

        {!projectsQuery.isLoading && !projectsQuery.isError && projects.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onDelete={isAdmin ? () => setProjectToDelete(project) : undefined}
              />
            ))}
          </div>
        ) : null}
      </main>

      <ConfirmDialog
        open={projectToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setProjectToDelete(null)
        }}
        title="Удалить проект?"
        description={
          projectToDelete
            ? `Проект «${projectToDelete.name}» и все его данные будут удалены без возможности восстановления.`
            : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={handleDelete}
      />
    </div>
  )
}
