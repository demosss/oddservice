import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { StatusBadge } from '@/components/common/StatusBadge'
import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { Stage9Summary } from '@/types'

import { BoundaryPointsTab } from './BoundaryPointsTab'
import { ChangesConvergenceTab } from './ChangesConvergenceTab'
import { CoverageTab } from './CoverageTab'
import { CriteriaTab } from './CriteriaTab'
import { MlCheckTab } from './MlCheckTab'
import { ProtocolsTab } from './ProtocolsTab'
import { ScenariosTab } from './ScenariosTab'
import { TestPlanTab } from './TestPlanTab'
import { formatNumber, formatPercent } from './stage9'

type TabKey =
  | 'scenarios'
  | 'points'
  | 'plan'
  | 'protocols'
  | 'changes'
  | 'coverage'
  | 'ml'
  | 'criteria'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const MANAGE_ROLES = ['owner', 'manager']

export function Stage9Page() {
  const project = useProject()
  const projectId = project.id
  const [tab, setTab] = useState<TabKey>('scenarios')
  const canEdit = EDIT_ROLES.includes(project.role)
  const canApprove = MANAGE_ROLES.includes(project.role)

  const tabs: { key: TabKey; label: string }[] = useMemo(
    () => [
      { key: 'scenarios', label: 'Сценарии и матрица' },
      { key: 'points', label: 'Точки границ' },
      { key: 'plan', label: 'План испытаний' },
      { key: 'protocols', label: 'Протоколы испытаний' },
      { key: 'changes', label: 'Изменения и сходимость' },
      { key: 'coverage', label: 'Эксплуатация и покрытие' },
      { key: 'ml', label: 'Проверка МО' },
      { key: 'criteria', label: 'Критерии' },
    ],
    [],
  )

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage9', 'summary'],
    queryFn: () => api.get<Stage9Summary>(`/projects/${projectId}/stage9/summary`),
  })
  const summary = summaryQuery.data

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 9. Верификация и валидация"
        description="Сценарная матрица и семейства, точки проверки границ, план и протоколы испытаний, разбор отказов и журнал изменений, проверка на данных эксплуатации, покрытие, статистическая достаточность и сходимость итераций."
      >
        <div className="flex flex-wrap items-center gap-2">
          {summary?.approved ? (
            <>
              <Badge variant="secondary" className="font-mono">
                v{summary.version ?? '1.0.0'}
              </Badge>
              <StatusBadge status="approved" label="Утверждён" />
            </>
          ) : (
            <StatusBadge status="in_progress" label="В работе" />
          )}
        </div>
      </PageHeader>

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Семейства сценариев</p>
            <p className="text-2xl font-semibold" data-testid="summary-families">
              {summary.families_count}
            </p>
            <p className="text-xs text-muted-foreground">точек границ: {summary.check_points_count}</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Протоколы испытаний</p>
            <p className="text-2xl font-semibold" data-testid="summary-protocols">
              {summary.protocols_count}
            </p>
            <p className="text-xs text-muted-foreground">
              доля успешных: {formatPercent(summary.success_rate)}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Покрытие</p>
            <p className="text-2xl font-semibold" data-testid="summary-coverage">
              cov₂ = {formatNumber(summary.coverage?.cov2, 3)}
            </p>
            <p className="text-xs text-muted-foreground">
              Covw = {formatNumber(summary.coverage?.covw, 3)} из {formatNumber(summary.coverage?.cov_target, 2)}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Сходимость</p>
            <p className="text-2xl font-semibold" data-testid="summary-convergence">
              {summary.convergence?.converged ? 'Достигнута' : 'Не достигнута'}
            </p>
            <p className="text-xs text-muted-foreground">
              Δk = {summary.convergence?.delta_k ?? 0}, Punseen = {formatNumber(summary.convergence?.p_unseen, 6)}
            </p>
          </div>
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы этапа 9"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage9-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage9-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage9-panel-${tab}`} aria-labelledby={`stage9-tab-${tab}`}>
        {tab === 'scenarios' ? <ScenariosTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'points' ? <BoundaryPointsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'plan' ? <TestPlanTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'protocols' ? <ProtocolsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'changes' ? (
          <ChangesConvergenceTab
            projectId={projectId}
            canEdit={canEdit}
            convergence={summary?.convergence}
          />
        ) : null}
        {tab === 'coverage' ? (
          <CoverageTab projectId={projectId} canEdit={canEdit} summary={summary} />
        ) : null}
        {tab === 'ml' ? <MlCheckTab /> : null}
        {tab === 'criteria' ? (
          <CriteriaTab projectId={projectId} canApprove={canApprove} summary={summary} />
        ) : null}
      </div>

      {summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить сводку этапа 9</AlertTitle>
          <AlertDescription>
            <p>Проверьте соединение с сервером и повторите попытку.</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => summaryQuery.refetch()}
            >
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
