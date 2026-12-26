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
import type { Stage10Summary } from '@/types'

import { ArgumentTab } from './ArgumentTab'
import { ChangesTab } from './ChangesTab'
import { DocumentsTab } from './DocumentsTab'
import { EquivalenceTab } from './EquivalenceTab'
import { EvidenceTab } from './EvidenceTab'
import { NestingTab } from './NestingTab'
import { ReviewsCriteriaTab } from './ReviewsCriteriaTab'
import { SupervisionTab } from './SupervisionTab'
import { TraceabilityTab } from './TraceabilityTab'
import { formatNumber } from './stage10'

type TabKey =
  | 'argument'
  | 'evidence'
  | 'traceability'
  | 'equivalence'
  | 'documents'
  | 'nesting'
  | 'supervision'
  | 'changes'
  | 'reviews'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const MANAGE_ROLES = ['owner', 'manager']
const CONTRIBUTE_ROLES = ['owner', 'manager', 'analyst', 'expert', 'reviewer']

export function Stage10Page() {
  const project = useProject()
  const projectId = project.id
  const [tab, setTab] = useState<TabKey>('argument')
  const canEdit = EDIT_ROLES.includes(project.role)
  const canApprove = MANAGE_ROLES.includes(project.role)
  const canReview = CONTRIBUTE_ROLES.includes(project.role)

  const tabs: { key: TabKey; label: string }[] = useMemo(
    () => [
      { key: 'argument', label: 'Аргумент безопасности' },
      { key: 'evidence', label: 'Свидетельства и уверенность' },
      { key: 'traceability', label: 'Трассировка' },
      { key: 'equivalence', label: 'МО и эквивалентность' },
      { key: 'documents', label: 'Комплект документов' },
      { key: 'nesting', label: 'Повторное одобрение' },
      { key: 'supervision', label: 'Надзор и статистический контроль' },
      { key: 'changes', label: 'Управление изменениями' },
      { key: 'reviews', label: 'Рецензирование и критерии' },
    ],
    [],
  )

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'summary'],
    queryFn: () => api.get<Stage10Summary>(`/projects/${projectId}/stage10/summary`),
  })
  const summary = summaryQuery.data
  const confidence = summary?.argument.confidence
  const violations = summary?.argument.violations.length ?? 0
  const traceability = summary?.traceability

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 10. Аргумент безопасности и одобрение"
        description="Структура аргумента GSN, свидетельства и уверенность, трассировка и чувствительность, обоснование МО и эквивалентного уровня, комплект документов безопасности, повторное одобрение по вложенности, надзор, статистический контроль, управление изменениями, рецензирование и критерии К1–К8."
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
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Уверенность аргумента</p>
            <p className="text-2xl font-semibold" data-testid="summary-c-g0">
              c(G0) = {formatNumber(confidence?.c_G0, 3)}
            </p>
            <p className="text-xs text-muted-foreground">
              цель c* = {formatNumber(confidence?.c_target ?? summary.c_target, 2)} · вершин:{' '}
              {summary.argument.nodes_count}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Правила Г1–Г5</p>
            <p className="text-2xl font-semibold" data-testid="summary-violations">
              {violations === 0 ? 'Выполнены' : `Нарушений: ${violations}`}
            </p>
            <p className="text-xs text-muted-foreground">свидетельств: {summary.argument.evidence_count}</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Трассировка τtr</p>
            <p className="text-2xl font-semibold" data-testid="summary-tau">
              {formatNumber(traceability?.tau_tr, 3)}
            </p>
            <p className="text-xs text-muted-foreground">
              полных цепочек: {traceability?.complete ?? 0} из {traceability?.total ?? 0}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Комплект документов</p>
            <p className="text-2xl font-semibold" data-testid="summary-docs">
              {summary.counts.documents} из 9
            </p>
            <p className="text-xs text-muted-foreground">
              открытых замечаний: {summary.counts.reviews_open}
            </p>
          </div>
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Разделы этапа 10"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`stage10-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`stage10-panel-${item.key}`}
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

      <div role="tabpanel" id={`stage10-panel-${tab}`} aria-labelledby={`stage10-tab-${tab}`}>
        {tab === 'argument' ? <ArgumentTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'evidence' ? <EvidenceTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'traceability' ? <TraceabilityTab projectId={projectId} /> : null}
        {tab === 'equivalence' ? <EquivalenceTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'documents' ? <DocumentsTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'nesting' ? <NestingTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'supervision' ? <SupervisionTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'changes' ? <ChangesTab projectId={projectId} canEdit={canEdit} /> : null}
        {tab === 'reviews' ? (
          <ReviewsCriteriaTab
            projectId={projectId}
            canApprove={canApprove}
            canReview={canReview}
            summary={summary}
          />
        ) : null}
      </div>

      {summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить сводку этапа 10</AlertTitle>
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
