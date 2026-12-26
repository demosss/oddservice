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
import type { Stage7Summary } from '@/types'

import { AutomatonTab } from './AutomatonTab'
import { CriteriaTab } from './CriteriaTab'
import { FallbackTab } from './FallbackTab'
import { FormalCheckTab } from './FormalCheckTab'
import { MapTab } from './MapTab'
import { PueTab } from './PueTab'
import { RequestPointsTab } from './RequestPointsTab'
import { RequirementsTab } from './RequirementsTab'
import { ReviewTab } from './ReviewTab'
import { ShareTab } from './ShareTab'
import { STAGE7_STATUS_LABELS, formatPercent, formatWhole } from './stage7'
import { TmrTab } from './TmrTab'

type TabKey =
  | 'pue'
  | 'tmr'
  | 'fallback'
  | 'automaton'
  | 'requests'
  | 'formal'
  | 'map'
  | 'share'
  | 'requirements'
  | 'review'
  | 'criteria'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const CONTRIBUTE_ROLES = ['owner', 'manager', 'analyst', 'expert', 'reviewer']
const MANAGE_ROLES = ['owner', 'manager']

export function Stage7Page() {
  const project = useProject()
  const projectId = project.id
  const [tab, setTab] = useState<TabKey>('pue')
  const canEdit = EDIT_ROLES.includes(project.role)
  const canContribute = CONTRIBUTE_ROLES.includes(project.role)
  const canApprove = MANAGE_ROLES.includes(project.role)

  const tabs: { key: TabKey; label: string }[] = useMemo(
    () => [
      { key: 'pue', label: 'Композиция ПУЭ' },
      { key: 'tmr', label: 'Эксперимент МВР' },
      { key: 'fallback', label: 'Каталог РС' },
      { key: 'automaton', label: 'Автомат режимов' },
      { key: 'requests', label: 'КСР и точки запроса' },
      { key: 'formal', label: 'Формальная проверка' },
      { key: 'map', label: 'Карта ОЭП' },
      { key: 'share', label: 'Доля ОА и меры' },
      { key: 'requirements', label: 'Требования к ЦДУ, ЧМИ и связи' },
      { key: 'review', label: 'Экспертиза' },
      { key: 'criteria', label: 'Критерии' },
    ],
    [],
  )

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'summary'],
    queryFn: () => api.get<Stage7Summary>(`/projects/${projectId}/stage7/summary`),
  })
  const summary = summaryQuery.data
  const status = summary?.approved
    ? 'approved'
    : summary &&
        (summary.pue_cells_count > 0 ||
          summary.transitions_count > 0 ||
          summary.map_cells_count > 0)
      ? 'in_progress'
      : 'draft'
  const version = summary?.progress?.version
  const criteriaPassed = summary
    ? summary.criteria.filter((item) => item.passed).length
    : 0
  const mainShare = summary?.conditions.find((item) => item.has_map) ?? null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 7. Композиция ПУЭ и передача управления"
        description="Композиция ПУЭ, эксперимент по времени реакции, каталог резервных состояний, автомат режимов, КСР и точки запроса, формальная проверка автоматов, карта ОЭП, доля ОА, требования к центру управления, ЧМИ и связи, экспертиза и утверждение."
      >
        <div className="flex flex-wrap items-center gap-2">
          {version ? (
            <Badge variant="secondary" className="font-mono">
              v{version}
            </Badge>
          ) : null}
          <StatusBadge status={status} label={STAGE7_STATUS_LABELS[status]} />
        </div>
      </PageHeader>

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Клетки ПУЭ</p>
            <p className="text-2xl font-semibold">{summary.pue_cells_count}</p>
            <p className="text-xs text-muted-foreground">
              У1: {summary.y1_ok ? 'да' : 'нет'}; У2: {summary.y2_ok ? 'да' : 'нет'}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">МВР</p>
            <p className="text-2xl font-semibold">
              {summary.accepted_mvr_sec === null ? '–' : formatWhole(summary.accepted_mvr_sec)}
            </p>
            <p className="text-xs text-muted-foreground">
              предварительное: {formatWhole(summary.preliminary_mvr_sec)} с
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">МВР + Δ</p>
            <p className="text-2xl font-semibold">{formatWhole(summary.mvr_plus_delta_sec)}</p>
            <p className="text-xs text-muted-foreground">запас Δ = {formatWhole(summary.delta_sec)} с</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Каталог РС</p>
            <p className="text-2xl font-semibold">{summary.fallback_count}</p>
            <p className="text-xs text-muted-foreground">
              проверка: {summary.fallback_check.ok ? 'выполнена' : 'есть нарушения'}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Автомат</p>
            <p className="text-2xl font-semibold">{summary.transitions_count}</p>
            <p className="text-xs text-muted-foreground">переходов</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Доля ОА</p>
            <p className="text-2xl font-semibold" data-testid="summary-oa-share">
              {mainShare ? formatPercent(mainShare.rho_time) : '–'}
            </p>
            <p className="text-xs text-muted-foreground">
              {mainShare
                ? `по времени, условие «${mainShare.condition_key}»`
                : 'карта не построена'}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Критерии</p>
            <p className="text-2xl font-semibold">
              {criteriaPassed} / {summary.criteria.length}
            </p>
            <p className="text-xs text-muted-foreground">К1–К8</p>
          </div>
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы этапа 7"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage7-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage7-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage7-panel-${tab}`} aria-labelledby={`stage7-tab-${tab}`}>
        {tab === 'pue' ? <PueTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'tmr' ? <TmrTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'fallback' ? <FallbackTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'automaton' ? <AutomatonTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'requests' ? <RequestPointsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'formal' ? <FormalCheckTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'map' ? <MapTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'share' ? <ShareTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'requirements' ? (
          <RequirementsTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'review' ? (
          <ReviewTab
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
          <AlertTitle>Не удалось загрузить сводку этапа 7</AlertTitle>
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
