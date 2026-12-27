import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Compass, Download, LayoutDashboard, Menu, Settings2, X } from 'lucide-react'
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom'

import { UserMenu } from '@/components/layout/UserMenu'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { ROLE_LABELS } from '@/lib/terms'
import { cn } from '@/lib/utils'
import type { ProjectDetail } from '@/types'

export interface ProjectOutletContext {
  project: ProjectDetail
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProject(): ProjectDetail {
  return useOutletContext<ProjectOutletContext>().project
}

function navLinkClass({ isActive }: { isActive: boolean }) {
  return cn(
    'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
    isActive ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
  )
}

function ProjectSidebar({ project, onNavigate }: { project: ProjectDetail; onNavigate?: () => void }) {
  const base = `/projects/${project.id}`
  const steps = [
    { number: 1, title: 'Классификация', path: 'classification' },
    { number: 2, title: 'Фазы рейса', path: 'phases' },
    { number: 3, title: 'Системы и функции', path: 'systems' },
    { number: 4, title: 'Граничные значения', path: 'boundaries' },
    { number: 5, title: 'Требования к датасету', path: 'dataset' },
  ]
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-3 py-1">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Compass className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" title={project.name}>{project.name}</p>
          <p className="truncate text-xs text-muted-foreground">{project.transport_profile_name}</p>
        </div>
      </div>
      <nav className="mt-4 flex-1 space-y-6 overflow-y-auto px-2 pb-6">
        <div className="space-y-1">
          <NavLink to={base} end className={navLinkClass} onClick={onNavigate}>
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            Обзор проекта
          </NavLink>
        </div>
        <div>
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Порядок работы</p>
          <div className="space-y-0.5">
            {steps.map((step) => (
              <NavLink key={step.number} to={`${base}/${step.path}`} className={navLinkClass} onClick={onNavigate}>
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
                  {step.number}
                </span>
                {step.title}
              </NavLink>
            ))}
          </div>
        </div>
        <div className="space-y-1">
          <NavLink to={`${base}/export`} className={navLinkClass} onClick={onNavigate}>
            <Download className="h-4 w-4 shrink-0" />
            Результаты и экспорт
          </NavLink>
          <NavLink to={`${base}/settings`} className={navLinkClass} onClick={onNavigate}>
            <Settings2 className="h-4 w-4 shrink-0" />
            Настройки проекта
          </NavLink>
        </div>
      </nav>
      <div className="border-t px-4 py-3">
        <p className="text-xs text-muted-foreground">Ваша роль</p>
        <p className="text-sm font-medium">{ROLE_LABELS[project.role]}</p>
      </div>
    </div>
  )
}

export function ProjectLayout() {
  const { projectId } = useParams()
  const id = Number(projectId)
  const [mobileOpen, setMobileOpen] = useState(false)
  const projectQuery = useQuery({
    queryKey: ['project', id],
    queryFn: () => api.get<ProjectDetail>(`/projects/${id}`),
    enabled: Number.isFinite(id) && id > 0,
    retry: false,
  })

  if (projectQuery.isLoading) {
    return <div className="min-h-screen bg-background p-6"><Skeleton className="h-10 w-64" /><Skeleton className="mt-4 h-64 w-full" /></div>
  }
  if (projectQuery.isError || !projectQuery.data) {
    const status = projectQuery.error instanceof ApiError ? projectQuery.error.status : null
    return (
      <div className="container max-w-lg py-16">
        <Alert variant="destructive">
          <AlertTitle>Не удалось открыть проект</AlertTitle>
          <AlertDescription>
            <p>{status === 403 ? 'У вас нет доступа к этому проекту.' : status === 404 ? 'Проект не найден.' : 'Ошибка загрузки проекта.'}</p>
            <Button asChild variant="outline" className="mt-4"><Link to="/projects">К списку проектов</Link></Button>
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  const project = projectQuery.data
  const context: ProjectOutletContext = { project }
  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 border-r bg-card lg:block">
        <div className="h-full pt-4"><ProjectSidebar project={project} /></div>
      </aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r bg-card pt-4 shadow-lg">
            <div className="flex justify-end px-2">
              <Button variant="ghost" size="icon" aria-label="Закрыть меню" onClick={() => setMobileOpen(false)}><X className="h-5 w-5" /></Button>
            </div>
            <ProjectSidebar project={project} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}
      <div className="lg:pl-72">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b bg-card/95 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Открыть меню" onClick={() => setMobileOpen(true)}><Menu className="h-5 w-5" /></Button>
            <nav className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
              <Link to="/projects" className="hover:text-foreground">Проекты</Link>
              <ChevronRight className="h-4 w-4 shrink-0" />
              <span className="truncate font-medium text-foreground">{project.name}</span>
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="hidden md:inline-flex">{project.transport_profile_name}</Badge>
            <UserMenu />
          </div>
        </header>
        <main className="w-full px-4 py-8 sm:px-6 lg:px-8"><Outlet context={context} /></main>
      </div>
    </div>
  )
}
