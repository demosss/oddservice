import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { StatusBadge } from '@/components/common/StatusBadge'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { term } from '@/lib/terms'
import { cn } from '@/lib/utils'
import type { Stage3Summary, TransportProfile } from '@/types'

import { ChecksExposureTab } from './ChecksExposureTab'
import { GroupingTab } from './GroupingTab'
import { HierarchyTab } from './HierarchyTab'
import { OperationStagesTab } from './OperationStagesTab'
import { PhasesTab } from './PhasesTab'
import { RouteProfileTab } from './RouteProfileTab'
import { SectionsGraphTab } from './SectionsGraphTab'
import { STAGE3_STATUS_LABELS } from './stage3'
import { TodTab } from './TodTab'
import { useProjectTerms } from '@/features/project/useProjectTerms'

type TabKey =
  | 'tod'
  | 'stages'
  | 'hierarchy'
  | 'profile'
  | 'sections'
  | 'grouping'
  | 'phases'
  | 'checks'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const MANAGE_ROLES = ['owner', 'manager']

export function Stage3Page() {
  const project = useProject()
  const projectId = project.id
  const terms = useProjectTerms(projectId)
  const [tab, setTab] = useState<TabKey>('tod')
  const canEdit = EDIT_ROLES.includes(project.role)
  const canManage = MANAGE_ROLES.includes(project.role)

  const tabs: { key: TabKey; label: string }[] = useMemo(
    () => [
      { key: 'tod', label: 'ЦОЭ и концепция' },
      { key: 'stages', label: 'Стадии и функции' },
      { key: 'hierarchy', label: 'Иерархия фаз' },
      { key: 'profile', label: `Профиль ${term(terms, 'route')}` },
      { key: 'sections', label: 'Участки и граф' },
      { key: 'grouping', label: 'Обобщение участков' },
      { key: 'phases', label: 'Фазы и параметры' },
      { key: 'checks', label: 'Проверки и экспозиция' },
    ],
    [terms],
  )

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'summary'],
    queryFn: () => api.get<Stage3Summary>(`/projects/${projectId}/stage3/summary`),
  })

  const profilesQuery = useQuery({
    queryKey: ['transport-profiles'],
    queryFn: () => api.get<TransportProfile[]>('/transport-profiles'),
  })

  const profile = useMemo(
    () => (profilesQuery.data ?? []).find((item) => item.id === project.transport_profile_id) ?? null,
    [profilesQuery.data, project.transport_profile_id],
  )

  const status = summaryQuery.data?.progress.status ?? 'draft'
  const version = summaryQuery.data?.progress.version
  const summary = summaryQuery.data

  const summaryError = summaryQuery.isError ? (
    <Alert variant="destructive">
      <AlertTitle>Не удалось загрузить сводку этапа 3</AlertTitle>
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
        title="Этап 3. Декомпозиция эксплуатации"
        description={`Целевая область эксплуатации, стадии и ${term(terms, 'phase')}, профиль и граф ${term(terms, 'route')}, однородные участки, фазы с параметрами и экспозиция условий.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {version ? (
            <Badge variant="secondary" className="font-mono">
              v{version}
            </Badge>
          ) : null}
          <StatusBadge status={status} label={STAGE3_STATUS_LABELS[status]} />
        </div>
      </PageHeader>

      <div
        role="tablist"
        aria-label="Разделы этапа 3"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage3-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage3-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage3-panel-${tab}`} aria-labelledby={`stage3-tab-${tab}`}>
        {tab === 'tod' ? (
          <TodTab
            projectId={projectId}
            canEdit={canEdit}
            stage2Exclusions={summary?.priorities.stage2_tod_exclusions ?? []}
          />
        ) : null}
        {tab === 'stages' ? (
          <OperationStagesTab projectId={projectId} canEdit={canEdit} profile={profile} />
        ) : null}
        {tab === 'hierarchy' ? (
          <HierarchyTab projectId={projectId} canEdit={canEdit} terms={terms} />
        ) : null}
        {tab === 'profile' ? (
          <RouteProfileTab
            projectId={projectId}
            canEdit={canEdit}
            lMin={summary?.metrics.l_min ?? null}
            deltaS={summary?.metrics.delta_s ?? null}
            terms={terms}
          />
        ) : null}
        {tab === 'sections' ? (
          <SectionsGraphTab
            projectId={projectId}
            canEdit={canEdit}
            terms={terms}
            profile={profile}
          />
        ) : null}
        {tab === 'grouping' ? (
          <GroupingTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'phases' ? (
          <PhasesTab projectId={projectId} canEdit={canEdit} profile={profile} terms={terms} />
        ) : null}
        {tab === 'checks' ? (
          summaryError ?? (
            <ChecksExposureTab
              projectId={projectId}
              canEdit={canEdit}
              canApprove={canManage}
              summary={summary}
              loading={summaryQuery.isLoading}
            />
          )
        ) : null}
      </div>
    </div>
  )
}
