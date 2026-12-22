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
import type { Stage5Summary } from '@/types'

import { AlignmentTab } from './AlignmentTab'
import { BoundaryRegisterTab } from './BoundaryRegisterTab'
import { CriteriaTab } from './CriteriaTab'
import { DynamicTab } from './DynamicTab'
import { ExpertReviewTab } from './ExpertReviewTab'
import { FinalBoundaryTab } from './FinalBoundaryTab'
import { NormativeTab } from './NormativeTab'
import { OoaTab } from './OoaTab'
import { PairsTab } from './PairsTab'
import { RiskTab } from './RiskTab'
import { TechnicalTab } from './TechnicalTab'
import { PRIORITY_LABELS, STAGE5_STATUS_LABELS } from './stage5'

type TabKey =
  | 'pairs'
  | 'normative'
  | 'dynamic'
  | 'technical'
  | 'risk'
  | 'final'
  | 'ooa'
  | 'register'
  | 'alignment'
  | 'reviews'
  | 'criteria'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const CONTRIBUTE_ROLES = ['owner', 'manager', 'analyst', 'expert', 'reviewer']
const MANAGE_ROLES = ['owner', 'manager']

export function Stage5Page() {
  const project = useProject()
  const projectId = project.id
  const [tab, setTab] = useState<TabKey>('pairs')
  const [selectedPairId, setSelectedPairId] = useState<number | null>(null)
  const canEdit = EDIT_ROLES.includes(project.role)
  const canContribute = CONTRIBUTE_ROLES.includes(project.role)
  const canApprove = MANAGE_ROLES.includes(project.role)

  const tabs: { key: TabKey; label: string }[] = useMemo(
    () => [
      { key: 'pairs', label: 'Пары' },
      { key: 'normative', label: 'Нормативный критерий' },
      { key: 'dynamic', label: 'Динамический критерий' },
      { key: 'technical', label: 'Технический критерий' },
      { key: 'risk', label: 'Риск-ориентированный критерий' },
      { key: 'final', label: 'Итоговая граница и k*' },
      { key: 'ooa', label: 'События, КСР и ООА' },
      { key: 'register', label: 'Реестр границ' },
      { key: 'alignment', label: 'Согласование с ФО₀' },
      { key: 'reviews', label: 'Экспертиза' },
      { key: 'criteria', label: 'Критерии' },
    ],
    [],
  )

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage5', 'summary'],
    queryFn: () => api.get<Stage5Summary>(`/projects/${projectId}/stage5/summary`),
  })

  const summary = summaryQuery.data
  const status = summary?.approved
    ? 'approved'
    : summary && summary.pairs_count > 0
      ? 'in_progress'
      : 'draft'
  const version = summary?.progress?.version

  const handleOpenCriterion = (pairId: number, criterion: 'normative' | 'dynamic') => {
    setSelectedPairId(pairId)
    setTab(criterion)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 5. Определение границ и критериев"
        description="Перечень пар «функция × фаза», четыре критерия границы (нормативный, динамический, технический, риск-ориентированный), итоговая граница, определяющий критерий k*, условие ОА, события и КСР, реестр границ, согласование с ФО₀ и независимая экспертиза."
      >
        <div className="flex flex-wrap items-center gap-2">
          {version ? (
            <Badge variant="secondary" className="font-mono">
              v{version}
            </Badge>
          ) : null}
          <StatusBadge status={status} label={STAGE5_STATUS_LABELS[status]} />
        </div>
      </PageHeader>

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Пары</p>
            <p className="text-2xl font-semibold">{summary.pairs_count}</p>
            <p className="text-xs text-muted-foreground">
              приоритет 1 (ОА): {summary.priority_counts['1'] ?? 0}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Нормативный</p>
            <p className="text-2xl font-semibold">{summary.normative_count}</p>
            <p className="text-xs text-muted-foreground">из {summary.pairs_count} пар</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Динамический</p>
            <p className="text-2xl font-semibold">{summary.dynamic_count}</p>
            <p className="text-xs text-muted-foreground">из {summary.pairs_count} пар</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Технический</p>
            <p className="text-2xl font-semibold">{summary.technical_count ?? 0}</p>
            <p className="text-xs text-muted-foreground">из {summary.pairs_count} пар</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Риск-ориентированный</p>
            <p className="text-2xl font-semibold">{summary.risk_count ?? 0}</p>
            <p className="text-xs text-muted-foreground">из {summary.pairs_count} пар</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Итоговая граница</p>
            <p className="text-2xl font-semibold">{summary.final_count ?? 0}</p>
            <p className="text-xs text-muted-foreground">
              все критерии: {summary.complete_final_count ?? 0}
            </p>
          </div>
        </div>
      ) : null}

      {summary ? (
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((priority) => (
            <span key={priority} className="text-xs text-muted-foreground">
              {priority}. {PRIORITY_LABELS[priority]}: {summary.priority_counts[String(priority)] ?? 0}
            </span>
          ))}
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы этапа 5"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage5-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage5-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage5-panel-${tab}`} aria-labelledby={`stage5-tab-${tab}`}>
        {tab === 'pairs' ? (
          <PairsTab
            projectId={projectId}
            canEdit={canEdit}
            onOpenCriterion={handleOpenCriterion}
          />
        ) : null}
        {tab === 'normative' ? (
          <NormativeTab
            projectId={projectId}
            canEdit={canEdit}
            initialPairId={selectedPairId}
          />
        ) : null}
        {tab === 'dynamic' ? (
          <DynamicTab
            projectId={projectId}
            canEdit={canEdit}
            initialPairId={selectedPairId}
          />
        ) : null}
        {tab === 'technical' ? (
          <TechnicalTab
            projectId={projectId}
            canEdit={canEdit}
            initialPairId={selectedPairId}
          />
        ) : null}
        {tab === 'risk' ? (
          <RiskTab
            projectId={projectId}
            canEdit={canEdit}
            initialPairId={selectedPairId}
          />
        ) : null}
        {tab === 'final' ? (
          <FinalBoundaryTab
            projectId={projectId}
            canEdit={canEdit}
            initialPairId={selectedPairId}
          />
        ) : null}
        {tab === 'ooa' ? (
          <OoaTab
            projectId={projectId}
            canEdit={canEdit}
            initialPairId={selectedPairId}
          />
        ) : null}
        {tab === 'register' ? (
          <BoundaryRegisterTab
            projectId={projectId}
            canEdit={canEdit}
            initialPairId={selectedPairId}
          />
        ) : null}
        {tab === 'alignment' ? (
          <AlignmentTab
            projectId={projectId}
            canEdit={canEdit}
            initialPairId={selectedPairId}
          />
        ) : null}
        {tab === 'reviews' ? (
          <ExpertReviewTab
            projectId={projectId}
            canContribute={canContribute}
            questions={summary?.expert_questions}
          />
        ) : null}
        {tab === 'criteria' ? (
          <CriteriaTab
            projectId={projectId}
            canApprove={canApprove}
            summary={summary}
            loading={summaryQuery.isLoading}
          />
        ) : null}
      </div>

      {summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить сводку этапа 5</AlertTitle>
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
