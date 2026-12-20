import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ListTree } from 'lucide-react'

import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useProjectTerms } from '@/features/project/useProjectTerms'
import { api } from '@/lib/api'
import { STAGES } from '@/lib/stages'
import { ROLE_LABELS, term } from '@/lib/terms'
import type { StageFeedback, TransportProfile } from '@/types'

const TERM_KEYS = ['trip', 'phase', 'vehicle', 'operator', 'control_center', 'mrc', 'emergency_state']

export function ProjectOverviewPage() {
  const project = useProject()
  const profilesQuery = useQuery({
    queryKey: ['transport-profiles'],
    queryFn: () => api.get<TransportProfile[]>('/transport-profiles'),
    staleTime: 5 * 60_000,
  })
  const profile = profilesQuery.data?.find((item) => item.id === project.transport_profile_id)
  const terms = useProjectTerms(project.id)
  const openFeedbackQuery = useQuery({
    queryKey: ['feedback', project.id, 'open'],
    queryFn: () => api.get<StageFeedback[]>(`/projects/${project.id}/feedback?status=open`),
  })

  return (
    <div className="space-y-8">
      <PageHeader title={project.name} description={project.description || 'Описание проекта не заполнено.'}>
        <Button asChild variant="outline">
          <Link to={`/projects/${project.id}/classification`}>
            <ListTree className="h-4 w-4" />
            Классификация
          </Link>
        </Button>
        <Button asChild>
          <Link to={`/projects/${project.id}/stages/1`}>
            Начать с этапа 1
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Вид транспорта</CardDescription>
            <CardTitle className="text-base">{project.transport_profile_name}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {profile?.description || 'Профиль вида транспорта задаёт терминологию и шаблоны проекта.'}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Ваша роль</CardDescription>
            <CardTitle className="text-base">{ROLE_LABELS[project.role]}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Участников: {project.members.length}. Владелец проекта: {project.members.find((m) => m.role === 'owner')?.full_name ?? 'не указан'}.
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Открытые обратные связи</CardDescription>
            <CardTitle className="text-base">
              {openFeedbackQuery.data ? openFeedbackQuery.data.length : '–'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            <Link
              to={`/projects/${project.id}/feedback`}
              className="text-primary hover:underline"
            >
              Перейти к обратным связям
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Готовность этапов</CardDescription>
            <CardTitle className="text-base">0 из {STAGES.length}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full w-0 bg-primary" />
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Классификация параметров ещё не создана. Начните с этапа 1 и классификации.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Порядок реализации методики</CardTitle>
            <CardDescription>
              Этапы выполняются последовательно и итерационно. Каждый этап опирается на результаты предыдущих и завершается проверками.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-2 sm:grid-cols-2">
              {STAGES.map((stage) => (
                <li key={stage.number}>
                  <Link
                    to={`/projects/${project.id}/stages/${stage.number}`}
                    className="flex h-full items-start gap-3 rounded-lg border p-3 text-sm transition-colors hover:border-primary/40 hover:bg-accent/50"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {stage.number}
                    </span>
                    <span>
                      <span className="block font-medium">{stage.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{stage.short}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Термины вида транспорта</CardTitle>
              <CardDescription>Отображаются в интерфейсе проекта.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {TERM_KEYS.map((key) => (
                <Badge key={key} variant="outline">
                  {term(terms, key)}
                </Badge>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Участники</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {project.members.map((member) => (
                <div key={member.id} className="flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{member.full_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                  </div>
                  <Badge variant="secondary">{ROLE_LABELS[member.role]}</Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
