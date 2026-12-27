import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { StatusBadge } from '@/components/common/StatusBadge'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { Stage4Summary, TransportProfile } from '@/types'

import { ControlStructureTab } from './ControlStructureTab'
import { CriteriaTab } from './CriteriaTab'
import { ElementsPathsTab } from './ElementsPathsTab'
import { ExpertAssessmentTab } from './ExpertAssessmentTab'
import { ExpertReviewTab } from './ExpertReviewTab'
import { ExternalSystemsTab } from './ExternalSystemsTab'
import { FoMatrixTab } from './FoMatrixTab'
import { FunctionsTab } from './FunctionsTab'
import { MeasurementTab } from './MeasurementTab'
import { OperationModesTab } from './OperationModesTab'
import { WorkloadTab } from './WorkloadTab'
import { STAGE4_STATUS_LABELS } from './stage4'

type TabKey =
  | 'functions'
  | 'assessment'
  | 'elements'
  | 'control'
  | 'measurement'
  | 'fo'
  | 'workload'
  | 'external'
  | 'operation'
  | 'reviews'
  | 'criteria'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const CONTRIBUTE_ROLES = ['owner', 'manager', 'analyst', 'expert', 'reviewer']
const MANAGE_ROLES = ['owner', 'manager']

export function Stage4Page() {
  const project = useProject()
  const projectId = project.id
  const [tab, setTab] = useState<TabKey>('functions')
  const canEdit = EDIT_ROLES.includes(project.role)
  const canContribute = CONTRIBUTE_ROLES.includes(project.role)
  const canApprove = MANAGE_ROLES.includes(project.role)

  const tabs: { key: TabKey; label: string }[] = useMemo(
    () => [
      { key: 'functions', label: 'Функции' },
      { key: 'assessment', label: 'Оценка значимости' },
      { key: 'elements', label: 'Элементы и пути' },
      { key: 'control', label: 'Структура управления' },
      { key: 'measurement', label: 'Измерения' },
      { key: 'fo', label: 'Матрица ФО₀' },
      { key: 'workload', label: 'Нагрузка оператора' },
      { key: 'external', label: 'Внешние системы' },
      { key: 'operation', label: 'Режим эксплуатации' },
      { key: 'reviews', label: 'Экспертная проверка' },
      { key: 'criteria', label: 'Критерии' },
    ],
    [],
  )

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'summary'],
    queryFn: () => api.get<Stage4Summary>(`/projects/${projectId}/stage4/summary`),
  })

  const profilesQuery = useQuery({
    queryKey: ['transport-profiles'],
    queryFn: () => api.get<TransportProfile[]>('/transport-profiles'),
  })

  const profile = useMemo(
    () =>
      (profilesQuery.data ?? []).find((item) => item.id === project.transport_profile_id) ?? null,
    [profilesQuery.data, project.transport_profile_id],
  )

  const status = summaryQuery.data?.progress.status ?? 'draft'
  const version = summaryQuery.data?.progress.version
  const summary = summaryQuery.data

  const summaryError = summaryQuery.isError ? (
    <Alert variant="destructive">
      <AlertTitle>Не удалось загрузить сводку этапа 4</AlertTitle>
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
  ) : null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 4. Функции, архитектура, структура управления, ФО₀ и нагрузка"
        description="Функции и пофункциональная экспертная оценка значимости параметров, функциональная и физическая архитектура, наборы путей с ЕТО и кратностью r, структура управления и допустимость каналов по фазам, паспорта измерений, матрица ФО₀, нагрузка оператора, внешние системы и режим эксплуатации."
      >
        <div className="flex flex-wrap items-center gap-2">
          {version ? (
            <Badge variant="secondary" className="font-mono">
              v{version}
            </Badge>
          ) : null}
          <StatusBadge status={status} label={STAGE4_STATUS_LABELS[status]} />
        </div>
      </PageHeader>

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Функции</p>
            <p className="text-2xl font-semibold">{summary.metrics.functions_count}</p>
            <p className="text-xs text-muted-foreground">
              критичных: {summary.metrics.critical_functions_count}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Элементы</p>
            <p className="text-2xl font-semibold">{summary.metrics.elements_count}</p>
            <p className="text-xs text-muted-foreground">
              наборов путей: {summary.metrics.path_sets_count}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Каналы</p>
            <p className="text-2xl font-semibold">{summary.metrics.channel_admissibility_count}</p>
            <p className="text-xs text-muted-foreground">
              связей: {summary.metrics.control_links_count}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Измерения</p>
            <p className="text-2xl font-semibold">
              {summary.metrics.measurement_complete_count} из{' '}
              {summary.metrics.significant_parameters_count}
            </p>
            <p className="text-xs text-muted-foreground">значимых параметров заполнено</p>
          </div>
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы этапа 4"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage4-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage4-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage4-panel-${tab}`} aria-labelledby={`stage4-tab-${tab}`}>
        {tab === 'functions' ? (
          <FunctionsTab
            projectId={projectId}
            canEdit={canEdit}
            typicalFunctions={profile?.config.function_templates ?? []}
          />
        ) : null}
        {tab === 'assessment' ? (
          <ExpertAssessmentTab
            projectId={projectId}
            canEdit={canEdit}
            canContribute={canContribute}
          />
        ) : null}
        {tab === 'elements' ? (
          <ElementsPathsTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'control' ? (
          <ControlStructureTab
            projectId={projectId}
            canEdit={canEdit}
            thresholds={summary?.thresholds ?? null}
          />
        ) : null}
        {tab === 'measurement' ? (
          <MeasurementTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'fo' ? <FoMatrixTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'workload' ? (
          <WorkloadTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'external' ? (
          <ExternalSystemsTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'operation' ? (
          <OperationModesTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'reviews' ? (
          <ExpertReviewTab projectId={projectId} canContribute={canContribute} />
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

      {summaryError}
    </div>
  )
}
