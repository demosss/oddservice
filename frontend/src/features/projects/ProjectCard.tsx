import { Link } from 'react-router-dom'
import { ArrowUpRight, Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ROLE_LABELS } from '@/lib/terms'
import { formatDateTime } from '@/lib/utils'
import type { Project } from '@/types'

interface ProjectCardProps {
  project: Project
  onDelete?: () => void
}

export function ProjectCard({ project, onDelete }: ProjectCardProps) {
  return (
    <div className="relative">
      <Link
        to={`/projects/${project.id}`}
        className="group block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Card className="h-full transition-all group-hover:border-primary/40 group-hover:shadow-md">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-3">
              <CardTitle className={onDelete ? 'pr-8 text-base leading-snug' : 'text-base leading-snug'}>
                {project.name}
              </CardTitle>
              {onDelete ? null : (
                <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
              )}
            </div>
            <CardDescription className="line-clamp-2 min-h-[2.5rem]">
              {project.description || 'Описание не заполнено'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2 pt-0">
            <Badge variant="secondary">{project.transport_profile_name}</Badge>
            <Badge variant="outline">{ROLE_LABELS[project.role]}</Badge>
            <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(project.updated_at)}</span>
          </CardContent>
        </Card>
      </Link>
      {onDelete ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-2 top-2 text-destructive"
          aria-label={`Удалить проект ${project.name}`}
          title="Удалить проект"
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      ) : null}
    </div>
  )
}
