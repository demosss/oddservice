import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Download } from 'lucide-react'
import { Link } from 'react-router-dom'

import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { WorkflowProgress } from '@/features/workflow/WorkflowProgress'
import type { WorkflowSummary } from '@/features/workflow/types'

export function ProjectOverviewPage() {
  const project = useProject()
  const workflowQuery = useQuery({
    queryKey: ['project', project.id, 'workflow'],
    queryFn: () => api.get<WorkflowSummary>(`/projects/${project.id}/workflow`),
  })

  if (workflowQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-20 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }
  if (workflowQuery.isError || !workflowQuery.data) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          Не удалось загрузить ход работы.
          <Button variant="outline" size="sm" className="ml-3" onClick={() => workflowQuery.refetch()}>
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  const workflow = workflowQuery.data
  const metrics = [
    { label: 'Параметры', value: workflow.metrics.parameters },
    { label: 'Фазы рейса', value: workflow.metrics.phases },
    { label: 'Функции систем', value: workflow.metrics.functions },
    {
      label: 'Границы заполнены',
      value: `${workflow.metrics.complete_boundaries} из ${workflow.metrics.total_boundaries}`,
    },
  ]

  return (
    <div className="space-y-8">
      <PageHeader
        title={project.name}
        description={project.description || 'Упрощённое определение граничных условий эксплуатации.'}
      >
        <Button asChild variant="outline">
          <Link to={`/projects/${project.id}/export`}>
            <Download className="h-4 w-4" />
            Результаты
          </Link>
        </Button>
        {workflow.next_route ? (
          <Button asChild>
            <Link to={workflow.next_route}>
              Продолжить работу
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        ) : null}
      </PageHeader>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold">Порядок работы</h2>
          <p className="text-sm text-muted-foreground">
            Классификация → фазы рейса → системы и функции → граничные значения → требования к датасету.
          </p>
        </div>
        <WorkflowProgress projectId={project.id} />
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((item) => (
          <Card key={item.label}>
            <CardHeader className="pb-2">
              <CardDescription>{item.label}</CardDescription>
              <CardTitle className="text-2xl">{item.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Сведения о проекте</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-muted-foreground">Вид транспорта</p>
            <p className="mt-1 font-medium">{project.transport_profile_name}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Участников</p>
            <p className="mt-1 font-medium">{project.members.length}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Статус</p>
            <p className="mt-1 font-medium">
              {workflow.next_route ? 'Работа продолжается' : 'Все пять этапов завершены'}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
