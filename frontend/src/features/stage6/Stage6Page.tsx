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
import type { Stage6Summary } from '@/types'

import { CriteriaTab } from './CriteriaTab'
import { DegradedTab } from './DegradedTab'
import { DetectorsTab } from './DetectorsTab'
import { EventsTab } from './EventsTab'
import { ExpertReviewTab } from './ExpertReviewTab'
import { FmeaTab } from './FmeaTab'
import { IndicatorsTab } from './IndicatorsTab'
import { RecoveryTab } from './RecoveryTab'
import { RodTab } from './RodTab'
import { STAGE6_STATUS_LABELS } from './stage6'

type TabKey =
  | 'events'
  | 'fmea'
  | 'degraded'
  | 'rod'
  | 'recovery'
  | 'detectors'
  | 'indicators'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const CONTRIBUTE_ROLES = ['owner', 'manager', 'analyst', 'expert', 'reviewer']
const MANAGE_ROLES = ['owner', 'manager']

export function Stage6Page() {
  const project = useProject()
  const projectId = project.id
  const [tab, setTab] = useState<TabKey>('events')
  const canEdit = EDIT_ROLES.includes(project.role)
  const canContribute = CONTRIBUTE_ROLES.includes(project.role)
  const canApprove = MANAGE_ROLES.includes(project.role)

  const tabs: { key: TabKey; label: string }[] = useMemo(
    () => [
      { key: 'events', label: 'События деградации' },
      { key: 'fmea', label: 'АВПО и STPA' },
      { key: 'degraded', label: 'Ухудшенные характеристики' },
      { key: 'rod', label: 'Правила сужения и СОЭП' },
      { key: 'recovery', label: 'Восстановление' },
      { key: 'detectors', label: 'Детекторы' },
      { key: 'indicators', label: 'Показатели и критерии' },
    ],
    [],
  )

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'summary'],
    queryFn: () => api.get<Stage6Summary>(`/projects/${projectId}/stage6/summary`),
  })
  const summary = summaryQuery.data
  const status = summary?.approved
    ? 'approved'
    : summary && summary.events_count > 0
      ? 'in_progress'
      : 'draft'
  const version = summary?.progress?.version
  const criteriaPassed = summary
    ? summary.criteria.filter((item) => item.passed).length
    : 0

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 6. Деградация и отказы"
        description="Реестр событий деградации, АВПО/STPA, ухудшенные характеристики и значимые двойные отказы, правила сужения и СОЭП, реакции и резервные состояния, условия восстановления, детекторы, показатели ограниченной функциональности и утверждение этапа."
      >
        <div className="flex flex-wrap items-center gap-2">
          {version ? (
            <Badge variant="secondary" className="font-mono">
              v{version}
            </Badge>
          ) : null}
          <StatusBadge status={status} label={STAGE6_STATUS_LABELS[status]} />
        </div>
      </PageHeader>

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">События</p>
            <p className="text-2xl font-semibold">{summary.events_count}</p>
            <p className="text-xs text-muted-foreground">
              покрытие: {summary.coverage.covered_elements.length} из {summary.coverage.elements_total}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Ухудшенные характеристики</p>
            <p className="text-2xl font-semibold">{summary.degraded_count}</p>
            <p className="text-xs text-muted-foreground">
              значимых двойных отказов: {summary.significant_double_failures}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">СОЭП</p>
            <p className="text-2xl font-semibold">{summary.rod_count}</p>
            <p className="text-xs text-muted-foreground">
              монотонность: {summary.rod_check.monotonicity_ok ? 'да' : 'нет'}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Восстановление</p>
            <p className="text-2xl font-semibold">{summary.recovery_count}</p>
            <p className="text-xs text-muted-foreground">условий возврата</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Детекторы</p>
            <p className="text-2xl font-semibold">{summary.detectors_count}</p>
            <p className="text-xs text-muted-foreground">
              t_обн &lt; МВР + Δ: {summary.detectors_ok_count}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Критерии</p>
            <p className="text-2xl font-semibold">
              {criteriaPassed} / {summary.criteria.length}
            </p>
            <p className="text-xs text-muted-foreground">К1–К7</p>
          </div>
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы этапа 6"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage6-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage6-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage6-panel-${tab}`} aria-labelledby={`stage6-tab-${tab}`}>
        {tab === 'events' ? <EventsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'fmea' ? <FmeaTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'degraded' ? <DegradedTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'rod' ? <RodTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'recovery' ? <RecoveryTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'detectors' ? <DetectorsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'indicators' ? (
          <div className="space-y-8">
            <IndicatorsTab projectId={projectId} canEdit={canEdit} summary={summary} />
            <ExpertReviewTab
              projectId={projectId}
              canContribute={canContribute}
              questions={summary?.expert_questions}
            />
            <CriteriaTab
              projectId={projectId}
              canApprove={canApprove}
              summary={summary}
              loading={summaryQuery.isLoading}
            />
          </div>
        ) : null}
      </div>

      {summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить сводку этапа 6</AlertTitle>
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
