import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { StatusBadge } from '@/components/common/StatusBadge'
import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { Stage8Summary } from '@/types'

import { ApprovalTab } from './ApprovalTab'
import { ChecksTab } from './ChecksTab'
import { CriteriaTab } from './CriteriaTab'
import { MetricsTab } from './MetricsTab'
import { MonitorTab } from './MonitorTab'
import { RecordedDataTab } from './RecordedDataTab'
import { SpecificationTab } from './SpecificationTab'
import { VersionsTab } from './VersionsTab'
import { ViewsTab } from './ViewsTab'
import { formatKappa } from './stage8'

type TabKey =
  | 'spec'
  | 'checks'
  | 'versions'
  | 'monitor'
  | 'recorded'
  | 'views'
  | 'metrics'
  | 'approval'
  | 'criteria'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const MANAGE_ROLES = ['owner', 'manager']
const CONTRIBUTE_ROLES = ['owner', 'manager', 'analyst', 'expert', 'reviewer']

export function Stage8Page() {
  const project = useProject()
  const projectId = project.id
  const [tab, setTab] = useState<TabKey>('spec')
  const [editCode, setEditCode] = useState<string | null>(null)
  const canEdit = EDIT_ROLES.includes(project.role)
  const canPublish = MANAGE_ROLES.includes(project.role)
  const canContribute = CONTRIBUTE_ROLES.includes(project.role)

  const tabs: { key: TabKey; label: string }[] = useMemo(
    () => [
      { key: 'spec', label: 'Спецификация' },
      { key: 'checks', label: 'Автопроверки' },
      { key: 'versions', label: 'История версий' },
      { key: 'monitor', label: 'Монитор ОЭП' },
      { key: 'recorded', label: 'Регистрация данных' },
      { key: 'views', label: 'Представления' },
      { key: 'metrics', label: 'Метрики, версии и меры' },
      { key: 'approval', label: 'Согласование' },
      { key: 'criteria', label: 'Критерии' },
    ],
    [],
  )

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'summary'],
    queryFn: () => api.get<Stage8Summary>(`/projects/${projectId}/stage8/summary`),
  })
  const summary = summaryQuery.data
  const specification = summary?.specification ?? null

  const handleFix = useCallback((code: string) => {
    setEditCode(code)
    setTab('spec')
  }, [])
  const handleEditHandled = useCallback(() => setEditCode(null), [])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 8. Представление ПУЭ и мониторинг ОЭП"
        description="Формальная спецификация ОЭП и ПУЭ над онтологией, реестр утверждений и автоматические проверки типов, однозначности, вложенности, полноты и прослеживаемости. Монитор, представления и метрики добавляются на следующем шаге."
      >
        <div className="flex flex-wrap items-center gap-2">
          {specification ? (
            <>
              <Badge variant="secondary" className="font-mono">
                v{specification.version}
              </Badge>
              <StatusBadge status={specification.status} label={specification.status_label} />
            </>
          ) : (
            <StatusBadge status="draft" label="Не начат" />
          )}
        </div>
      </PageHeader>

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Спецификация</p>
            <p className="text-2xl font-semibold" data-testid="summary-version">
              {specification ? specification.version : '–'}
            </p>
            <p className="text-xs text-muted-foreground">
              {specification ? specification.status_label : 'не создана'}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Онтология</p>
            <p className="text-2xl font-semibold">
              {specification?.ontology_version ?? summary.active_ontology_version ?? '–'}
            </p>
            <p className="text-xs text-muted-foreground">версия классификации</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Автопроверки</p>
            <p className="text-2xl font-semibold" data-testid="summary-checks">
              {!summary.checks_run
                ? '–'
                : summary.checks_passed && summary.checks_current
                  ? 'Пройдены'
                  : `Ошибок: ${summary.violations_count}`}
            </p>
            <p className="text-xs text-muted-foreground">
              {summary.checks_run && !summary.checks_current ? 'отчёт устарел' : 'шаг 8.3'}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">κ_spec</p>
            <p className="text-2xl font-semibold">{formatKappa(summary.kappa_spec)}</p>
            <p className="text-xs text-muted-foreground">требуется 1</p>
          </div>
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы этапа 8"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage8-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage8-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage8-panel-${tab}`} aria-labelledby={`stage8-tab-${tab}`}>
        {tab === 'spec' ? (
          <SpecificationTab
            projectId={projectId}
            canEdit={canEdit}
            canPublish={canPublish}
            summary={summary}
            editCode={editCode}
            onEditHandled={handleEditHandled}
          />
        ) : null}
        {tab === 'checks' ? (
          <ChecksTab projectId={projectId} canEdit={canEdit} onFixStatement={handleFix} />
        ) : null}
        {tab === 'versions' ? <VersionsTab projectId={projectId} /> : null}
        {tab === 'monitor' ? <MonitorTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'recorded' ? <RecordedDataTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'views' ? <ViewsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'metrics' ? <MetricsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'approval' ? <ApprovalTab projectId={projectId} canContribute={canContribute} /> : null}
        {tab === 'criteria' ? (
          <CriteriaTab projectId={projectId} canApprove={canPublish} summary={summary} />
        ) : null}
      </div>

      {summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить сводку этапа 8</AlertTitle>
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
