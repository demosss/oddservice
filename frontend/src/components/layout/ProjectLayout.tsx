import { useState } from 'react'
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronRight,
  Compass,
  Download,
  GitBranch,
  History,
  LayoutDashboard,
  ListTree,
  Menu,
  MessageSquare,
  Search,
  Settings2,
  X,
} from 'lucide-react'

import { UserMenu } from '@/components/layout/UserMenu'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { SearchDialog } from '@/features/search/SearchDialog'
import { api, ApiError } from '@/lib/api'
import { STAGES } from '@/lib/stages'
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
    isActive
      ? 'bg-primary/10 font-medium text-primary'
      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
  )
}

function ProjectSidebar({ project, onNavigate }: { project: ProjectDetail; onNavigate?: () => void }) {
  const base = `/projects/${project.id}`
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-3 py-1">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Compass className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" title={project.name}>
            {project.name}
          </p>
          <p className="truncate text-xs text-muted-foreground">{project.transport_profile_name}</p>
        </div>
      </div>

      <nav className="mt-4 flex-1 space-y-6 overflow-y-auto px-2 pb-6">
        <div className="space-y-1">
          <NavLink to={base} end className={navLinkClass} onClick={onNavigate}>
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            Обзор проекта
          </NavLink>
          <NavLink to={`${base}/classification`} className={navLinkClass} onClick={onNavigate}>
            <ListTree className="h-4 w-4 shrink-0" />
            Классификация параметров
          </NavLink>
          <NavLink to={`${base}/feedback`} className={navLinkClass} onClick={onNavigate}>
            <MessageSquare className="h-4 w-4 shrink-0" />
            Обратные связи
          </NavLink>
          <NavLink to={`${base}/changelog`} className={navLinkClass} onClick={onNavigate}>
            <History className="h-4 w-4 shrink-0" />
            Журнал изменений
          </NavLink>
          <NavLink to={`${base}/traceability`} className={navLinkClass} onClick={onNavigate}>
            <GitBranch className="h-4 w-4 shrink-0" />
            Трассировка
          </NavLink>
          <NavLink to={`${base}/export`} className={navLinkClass} onClick={onNavigate}>
            <Download className="h-4 w-4 shrink-0" />
            Экспорт
          </NavLink>
          <NavLink to={`${base}/settings`} className={navLinkClass} onClick={onNavigate}>
            <Settings2 className="h-4 w-4 shrink-0" />
            Настройки проекта
          </NavLink>
        </div>

        <div>
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Этапы методики
          </p>
          <div className="space-y-0.5">
            {STAGES.map((stage) => (
              <NavLink
                key={stage.number}
                to={`${base}/stages/${stage.number}`}
                className={navLinkClass}
                onClick={onNavigate}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
                  {stage.number}
                </span>
                <span className="truncate" title={stage.title}>
                  {stage.title}
                </span>
              </NavLink>
            ))}
          </div>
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
  const [searchOpen, setSearchOpen] = useState(false)

  const projectQuery = useQuery({
    queryKey: ['project', id],
    queryFn: () => api.get<ProjectDetail>(`/projects/${id}`),
    enabled: Number.isFinite(id) && id > 0,
    retry: false,
  })

  if (projectQuery.isLoading) {
    return (
      <div className="min-h-screen bg-background p-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="mt-4 h-64 w-full" />
      </div>
    )
  }

  if (projectQuery.isError || !projectQuery.data) {
    const status = projectQuery.error instanceof ApiError ? projectQuery.error.status : null
    const message =
      status === 403
        ? 'У вас нет доступа к этому проекту.'
        : status === 404
          ? 'Проект не найден.'
          : 'Произошла ошибка при загрузке данных проекта.'
    return (
      <div className="container max-w-lg py-16">
        <Alert variant="destructive">
          <AlertTitle>Не удалось открыть проект</AlertTitle>
          <AlertDescription>
            <p>{message}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void projectQuery.refetch()
                }}
              >
                Повторить
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/projects">К списку проектов</Link>
              </Button>
            </div>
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
        <div className="h-full pt-4">
          <ProjectSidebar project={project} />
        </div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r bg-card pt-4 shadow-lg">
            <div className="flex justify-end px-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
                aria-label="Закрыть меню"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <ProjectSidebar project={project} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-72">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/80 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Открыть меню"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <nav className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
              <Link to="/projects" className="hover:text-foreground">
                Проекты
              </Link>
              <ChevronRight className="h-4 w-4 shrink-0" />
              <span className="truncate font-medium text-foreground">{project.name}</span>
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setSearchOpen(true)}
              aria-label="Поиск по проекту"
              title="Поиск по проекту"
            >
              <Search className="h-4 w-4" />
            </Button>
            <Badge variant="secondary" className="hidden md:inline-flex">
              {project.transport_profile_name}
            </Badge>
            <UserMenu />
          </div>
        </header>
        <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
          <Outlet context={context} />
        </main>
      </div>
      <SearchDialog projectId={id} open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  )
}
