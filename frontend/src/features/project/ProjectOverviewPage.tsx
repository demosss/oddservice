import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  GitBranch,
  History,
  ListTree,
  MessageSquare,
} from 'lucide-react'

import { StatusBadge } from '@/components/common/StatusBadge'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type { ProjectDashboard } from '@/types'

export function ProjectOverviewPage() {
  const project = useProject()
  const dashboardQuery = useQuery({
    queryKey: ['project', project.id, 'dashboard'],
    queryFn: () => api.get<ProjectDashboard>(`/projects/${project.id}/dashboard`),
  })

  if (dashboardQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-16 w-2/3" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((item) => (
            <Skeleton key={item} className="h-32 w-full" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить дашборд проекта</AlertTitle>
        <AlertDescription>
          <p>
            {dashboardQuery.error instanceof ApiError
              ? dashboardQuery.error.message
              : 'Проверьте соединение с сервером и повторите попытку.'}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => dashboardQuery.refetch()}
          >
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  const dashboard = dashboardQuery.data
  const stages = dashboard.stages
  const approvedCount = stages.filter((stage) => stage.status === 'approved').length
  const progressPercent = Math.round((approvedCount / Math.max(1, stages.length)) * 100)
  const active = dashboard.classification.active
  const nextStep = dashboard.next_step

  return (
    <div className="space-y-8">
      <PageHeader
        title={dashboard.project.name}
        description={dashboard.project.description || 'Описание проекта не заполнено.'}
      >
        <Button asChild variant="outline">
          <Link to={`/projects/${project.id}/classification`}>
            <ListTree className="h-4 w-4" />
            Классификация
          </Link>
        </Button>
        {nextStep ? (
          <Button asChild>
            <Link to={nextStep.route}>
              Продолжить с этапа {nextStep.stage}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        ) : (
          <Badge variant="secondary" className="px-3 py-1.5">
            <CheckCircle2 className="h-4 w-4" />
            Все этапы утверждены
          </Badge>
        )}
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Следующий шаг</CardDescription>
            <CardTitle className="text-base">
              {nextStep ? `Этап ${nextStep.stage}` : 'Методика пройдена'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>{nextStep ? nextStep.title : 'Все этапы 1–10 утверждены.'}</p>
            {nextStep ? (
              <Button asChild size="sm">
                <Link to={nextStep.route}>
                  Перейти к этапу {nextStep.stage}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Открытые обратные связи</CardDescription>
            <CardTitle className="text-base" data-testid="open-feedback-count">
              {dashboard.open_feedback}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            <Link to={`/projects/${project.id}/feedback`} className="text-primary hover:underline">
              Перейти к обратным связям
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Замечания экспертов</CardDescription>
            <CardTitle className="text-base" data-testid="open-reviews-count">
              {dashboard.open_expert_reviews}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Открытые замечания и рецензии по всем этапам.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Спецификация</CardDescription>
            <CardTitle className="text-base">
              {dashboard.pending_specifications > 0
                ? `Ожидают одобрения: ${dashboard.pending_specifications}`
                : 'Нет ожидающих одобрения'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            <Link to={`/projects/${project.id}/stages/8`} className="text-primary hover:underline">
              Перейти к этапу 8
            </Link>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Прогресс этапов</CardTitle>
            <CardDescription>
              Утверждено этапов: {approvedCount} из {stages.length}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Готовность методики</span>
                <span className="font-medium" data-testid="stages-progress-percent">
                  {progressPercent}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
            <ol className="space-y-2">
              {stages.map((stage) => (
                <li key={stage.stage}>
                  <Link
                    to={`/projects/${project.id}/stages/${stage.stage}`}
                    className="flex items-start gap-3 rounded-lg border p-3 text-sm transition-colors hover:border-primary/40 hover:bg-accent/50"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {stage.stage}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{stage.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {stage.short}
                        {stage.status === 'approved' && stage.total_criteria !== null
                          ? ` · Критерии: ${stage.passed_criteria ?? 0} из ${stage.total_criteria}`
                          : ''}
                        {stage.status === 'approved' && stage.approved_at
                          ? ` · Утверждён ${formatDateTime(stage.approved_at)}`
                          : ''}
                      </span>
                    </span>
                    <StatusBadge status={stage.status} />
                  </Link>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Классификация параметров</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {active ? (
                <>
                  <p className="font-medium">{active.name}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">Версия {active.version}</Badge>
                    <StatusBadge status={active.status} />
                  </div>
                  <p className="text-muted-foreground">
                    Параметров: {active.parameters_count}, значимых: {active.significant_count}.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Всего классификаций в проекте: {dashboard.classification.count}.
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">
                  Классификация ещё не создана. Создайте её на странице классификации или в мастере
                  нового проекта.
                </p>
              )}
              <Button asChild variant="outline" size="sm" className="mt-2">
                <Link to={`/projects/${project.id}/classification`}>
                  <ListTree className="h-4 w-4" />
                  Открыть классификацию
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Сведения о проекте</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Вид транспорта</span>
                <span className="text-right font-medium">
                  {dashboard.project.transport_profile_name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Ваша роль</span>
                <span className="font-medium">{dashboard.project.role_label}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Участников</span>
                <span className="font-medium">{dashboard.project.members_count}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Владелец</span>
                <span className="text-right font-medium">
                  {dashboard.project.owner_name ?? 'не указан'}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Сквозные разделы</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <Link
                to={`/projects/${project.id}/feedback`}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <MessageSquare className="h-4 w-4" />
                Обратные связи
              </Link>
              <Link
                to={`/projects/${project.id}/changelog`}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <History className="h-4 w-4" />
                Журнал изменений
              </Link>
              <Link
                to={`/projects/${project.id}/traceability`}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <GitBranch className="h-4 w-4" />
                Трассировка
              </Link>
              <Link
                to={`/projects/${project.id}/export`}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Download className="h-4 w-4" />
                Экспорт
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>

      {dashboard.open_feedback > 0 ? (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Есть открытые обратные связи</AlertTitle>
          <AlertDescription>
            Открытых связей: {dashboard.open_feedback}. Проверьте, требуют ли они возврата к
            предыдущим этапам.
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
