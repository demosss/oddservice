import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CircleDashed, ClipboardCheck, FlaskConical, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'

import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import { StatusBadge } from '@/components/common/StatusBadge'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { Stage1Overview, StageProgress } from '@/types'

import { ChecklistTab } from './ChecklistTab'
import { ExpertTab } from './ExpertTab'
import { HazardousTab } from './HazardousTab'
import { SignificantTab } from './SignificantTab'
import { DECISION_LABELS, formatNumber, STAGE1_STATUS_LABELS } from './stage1'

type TabKey = 'overview' | 'checklists' | 'hazardous' | 'experts' | 'significant'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Обзор' },
  { key: 'checklists', label: 'Контрольные списки' },
  { key: 'hazardous', label: 'Опасные сочетания' },
  { key: 'experts', label: 'Экспертная оценка' },
  { key: 'significant', label: 'Значимые параметры и версия' },
]

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const MANAGE_ROLES = ['owner', 'manager']

export function Stage1Page() {
  const project = useProject()
  const projectId = project.id
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<TabKey>('overview')

  const canEdit = EDIT_ROLES.includes(project.role)
  const canManage = MANAGE_ROLES.includes(project.role)

  const overviewQuery = useQuery({
    queryKey: ['project', projectId, 'stage', 1],
    queryFn: () => api.get<Stage1Overview>(`/projects/${projectId}/stages/1`),
  })

  const approveMutation = useMutation({
    mutationFn: (classificationId: number | null) =>
      api.post<StageProgress>(
        `/projects/${projectId}/stages/1/approve${classificationId ? `?classification_id=${classificationId}` : ''}`,
      ),
    onSuccess: () => {
      toast.success('Этап 1 утверждён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage', 1] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось утвердить этап 1')
    },
  })

  const reload = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage', 1] })
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
  }

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить этап 1</AlertTitle>
        <AlertDescription>
          <p>
            {overviewQuery.error instanceof ApiError && overviewQuery.error.status === 403
              ? 'У вас нет доступа к этому проекту.'
              : 'Проверьте соединение с сервером и повторите попытку.'}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => overviewQuery.refetch()}>
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  const overview = overviewQuery.data
  const status = overview.progress.status
  const classificationLink = overview.classification_id
    ? `/projects/${projectId}/classification?classification=${overview.classification_id}`
    : `/projects/${projectId}/classification`

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 1. Определение классификации параметров ОЭП"
        description="Контрольные списки полноты, опасные сочетания условий, экспертная оценка значимости параметров, версия классификации и правило расширения."
      >
        <div className="flex flex-wrap items-center gap-2">
          {overview.classification_version ? (
            <Badge variant="secondary" className="font-mono">
              v{overview.classification_version}
            </Badge>
          ) : null}
          <StatusBadge status={status} label={STAGE1_STATUS_LABELS[status]} />
          <Button asChild variant="outline" size="sm">
            <Link to={classificationLink}>Открыть классификацию</Link>
          </Button>
        </div>
      </PageHeader>

      {overview.classification_missing ? (
        <Alert>
          <TriangleAlert className="h-4 w-4" />
          <AlertTitle>Классификация ещё не создана</AlertTitle>
          <AlertDescription>
            <p>
              Для выполнения этапа 1 создайте классификацию параметров. После создания будут доступны
              контрольные списки, опасные сочетания и экспертная оценка.
            </p>
            <Button asChild size="sm" className="mt-3">
              <Link to={`/projects/${projectId}/classification`}>Перейти к классификации</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы этапа 1"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage1-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage1-panel-${item.key}`}
            onClick={() => setTab(item.key)}
            className={cn(
              'rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === item.key
                ? 'bg-background font-medium shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`stage1-panel-${tab}`} aria-labelledby={`stage1-tab-${tab}`}>
        {tab === 'overview' ? (
          <OverviewTab
            overview={overview}
            canApprove={canManage}
            approving={approveMutation.isPending}
            onApprove={() => approveMutation.mutate(overview.classification_id)}
          />
        ) : null}
        {tab === 'checklists' && overview.classification_id ? (
          <ChecklistTab
            projectId={projectId}
            classificationId={overview.classification_id}
            kappa={overview.kappa}
            canEdit={canEdit}
            onChanged={reload}
          />
        ) : null}
        {tab === 'hazardous' && overview.classification_id ? (
          <HazardousTab
            projectId={projectId}
            classificationId={overview.classification_id}
            canEdit={canEdit}
            onChanged={reload}
          />
        ) : null}
        {tab === 'experts' && overview.classification_id ? (
          <ExpertTab
            projectId={projectId}
            classificationId={overview.classification_id}
            rounds={overview.rounds}
            canEdit={canEdit}
            canContribute={project.role !== 'viewer'}
            onChanged={reload}
          />
        ) : null}
        {tab === 'significant' && overview.classification_id ? (
          <SignificantTab
            projectId={projectId}
            classificationId={overview.classification_id}
            overview={overview}
            canEdit={canEdit}
            onChanged={reload}
          />
        ) : null}
        {tab !== 'overview' && !overview.classification_id ? (
          <Alert>
            <AlertTitle>Создайте классификацию</AlertTitle>
            <AlertDescription>
              Данные этапа 1 привязаны к классификации параметров. Создайте классификацию на странице
              проекта и вернитесь к этапу.
            </AlertDescription>
          </Alert>
        ) : null}
      </div>
    </div>
  )
}

interface OverviewTabProps {
  overview: Stage1Overview
  canApprove: boolean
  approving: boolean
  onApprove: () => void
}

function OverviewTab({ overview, canApprove, approving, onApprove }: OverviewTabProps) {
  const { kappa, rounds } = overview
  const latestRound = rounds[0]
  const decisionLabel = latestRound?.decision ? DECISION_LABELS[latestRound.decision] : null
  return (
    <div className="space-y-6">
      <CriteriaPanel
        criteria={overview.criteria}
        canApprove={canApprove}
        approved={overview.progress.status === 'approved'}
        approvedAt={overview.progress.approved_at}
        approving={approving}
        onApprove={onApprove}
      />

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <ClipboardCheck className="h-4 w-4 text-primary" />
              Контрольные списки
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-2xl font-semibold">
              κ = {formatNumber(kappa.kappa, 3)}
              {kappa.complete ? (
                <CheckCircle2 className="ml-2 inline h-5 w-5 text-emerald-600" aria-label="Полнота подтверждена" />
              ) : (
                <CircleDashed className="ml-2 inline h-5 w-5 text-muted-foreground" aria-label="Полнота не подтверждена" />
              )}
            </p>
            <p className="text-muted-foreground">
              Принято пунктов: {kappa.accepted} из {kappa.total}.
            </p>
            <p className="text-muted-foreground">
              Списков: {kappa.checklists} (требуется не менее {kappa.checklists_min}).
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <TriangleAlert className="h-4 w-4 text-amber-600" />
              Опасные сочетания условий
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-2xl font-semibold">{overview.hazardous_count}</p>
            <p className="text-muted-foreground">
              Зафиксированные сочетания формы 1.5 с ограничениями и обоснованием механизмом.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <FlaskConical className="h-4 w-4 text-primary" />
              Экспертная оценка
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {latestRound ? (
              <>
                <p className="text-2xl font-semibold">
                  Тур {latestRound.round_number}
                  {decisionLabel ? (
                    <Badge variant={latestRound.decision === 'accepted' ? 'default' : 'secondary'} className="ml-2 align-middle">
                      {decisionLabel}
                    </Badge>
                  ) : (
                    <Badge variant="muted" className="ml-2 align-middle">
                      Открыт
                    </Badge>
                  )}
                </p>
                <p className="text-muted-foreground">
                  W = {formatNumber(latestRound.kendall_w, 3)}, χ² = {formatNumber(latestRound.chi_square, 3)}, p ={' '}
                  {formatNumber(latestRound.p_value, 4)}.
                </p>
                <p className="text-muted-foreground">
                  Экспертов: {latestRound.m}, параметров: {latestRound.n}.
                </p>
              </>
            ) : (
              <>
                <p className="text-2xl font-semibold">Тур не проводился</p>
                <p className="text-muted-foreground">
                  Создайте тур экспертной оценки на вкладке «Экспертная оценка».
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
