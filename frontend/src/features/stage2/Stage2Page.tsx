import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { StatusBadge } from '@/components/common/StatusBadge'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { Stage2Summary } from '@/types'

import { CodingTab } from './CodingTab'
import { CompletenessTab } from './CompletenessTab'
import { DocumentsTab } from './DocumentsTab'
import { GapsTab } from './GapsTab'
import { NormativeGroupTab } from './NormativeGroupTab'
import { OverviewTab } from './OverviewTab'
import { RequirementsTab } from './RequirementsTab'
import { StakeholdersTab } from './StakeholdersTab'
import { StatementsTab } from './StatementsTab'
import { STAGE2_STATUS_LABELS } from './stage2'

type TabKey =
  | 'overview'
  | 'normative-group'
  | 'documents'
  | 'requirements'
  | 'coding'
  | 'statements'
  | 'gaps'
  | 'stakeholders'
  | 'completeness'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Обзор' },
  { key: 'normative-group', label: 'Нормативная группа' },
  { key: 'documents', label: 'Корпус документов' },
  { key: 'requirements', label: 'Реестр требований' },
  { key: 'coding', label: 'Двойное кодирование' },
  { key: 'statements', label: 'Утверждения ОЭП' },
  { key: 'gaps', label: 'Пробелы и допущения' },
  { key: 'stakeholders', label: 'Заинтересованные стороны' },
  { key: 'completeness', label: 'Проверка полноты' },
]

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const MANAGE_ROLES = ['owner', 'manager']

export function Stage2Page() {
  const project = useProject()
  const projectId = project.id
  const [tab, setTab] = useState<TabKey>('overview')
  const [editRequirementId, setEditRequirementId] = useState<number | null>(null)
  const canEdit = EDIT_ROLES.includes(project.role)
  const canManage = MANAGE_ROLES.includes(project.role)

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'summary'],
    queryFn: () => api.get<Stage2Summary>(`/projects/${projectId}/stage2/summary`),
  })

  const status = summaryQuery.data?.progress.status ?? 'draft'
  const version = summaryQuery.data?.progress.version

  const openRequirement = (requirementId: number) => {
    setEditRequirementId(requirementId)
    setTab('requirements')
  }

  const summaryError = summaryQuery.isError ? (
    <Alert variant="destructive">
      <AlertTitle>Не удалось загрузить сводку этапа 2</AlertTitle>
      <AlertDescription>
        <p>
          Проверьте соединение с сервером и повторите попытку.
        </p>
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
        title="Этап 2. Нормативные ограничения"
        description="Нормативная группа, корпус документов, реестр требований, двойное кодирование, утверждения ОЭП, пробелы и допущения с ЦОЭ′, заинтересованные стороны и проверка полноты."
      >
        <div className="flex flex-wrap items-center gap-2">
          {version ? (
            <Badge variant="secondary" className="font-mono">
              v{version}
            </Badge>
          ) : null}
          <StatusBadge status={status} label={STAGE2_STATUS_LABELS[status]} />
        </div>
      </PageHeader>

      <div
        role="tablist"
        aria-label="Разделы этапа 2"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage2-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage2-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage2-panel-${tab}`} aria-labelledby={`stage2-tab-${tab}`}>
        {tab === 'overview' ? (
          summaryError ?? (
            <OverviewTab summary={summaryQuery.data} loading={summaryQuery.isLoading} />
          )
        ) : null}
        {tab === 'normative-group' ? (
          <NormativeGroupTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'documents' ? (
          <DocumentsTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'requirements' ? (
          <RequirementsTab
            projectId={projectId}
            canEdit={canEdit}
            openRequirementId={editRequirementId}
            onOpenedRequirement={() => setEditRequirementId(null)}
          />
        ) : null}
        {tab === 'coding' ? (
          <CodingTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'statements' ? (
          <StatementsTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'gaps' ? <GapsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'stakeholders' ? (
          <StakeholdersTab projectId={projectId} canEdit={canEdit} />
        ) : null}
        {tab === 'completeness' ? (
          summaryError ?? (
            <CompletenessTab
              projectId={projectId}
              canApprove={canManage}
              summary={summaryQuery.data}
              loading={summaryQuery.isLoading}
              onEditRequirement={openRequirement}
            />
          )
        ) : null}
      </div>
    </div>
  )
}
