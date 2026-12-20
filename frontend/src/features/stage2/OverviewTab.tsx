import { CheckCircle2, CircleDashed } from 'lucide-react'

import { StatusBadge } from '@/components/common/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { Stage2Summary } from '@/types'

import { formatScore, formatShare, STAGE2_STATUS_LABELS } from './stage2'

interface OverviewTabProps {
  summary: Stage2Summary | undefined
  loading: boolean
}

export function OverviewTab({ summary, loading }: OverviewTabProps) {
  if (loading || !summary) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-52 w-full" />
      </div>
    )
  }

  const passed = summary.criteria.filter((item) => item.passed).length
  const metrics = [
    {
      title: 'Покрытие документов',
      value: formatShare(summary.metrics.document_coverage),
      note: `${summary.metrics.documents_covered} из ${summary.metrics.documents_total} документов`,
      ok: summary.metrics.documents_total > 0 && summary.metrics.document_coverage >= 1,
    },
    {
      title: 'Полнота перевода',
      value: formatShare(summary.metrics.translation_completeness),
      note: `${summary.metrics.conditions_translated} из ${summary.metrics.conditions_total} требований-условий`,
      ok: summary.metrics.conditions_total > 0 && summary.metrics.translation_completeness >= 1,
    },
    {
      title: 'Коэффициент κ',
      value: formatScore(summary.coding.kappa, 3),
      note: `Порог ${formatScore(summary.coding.cohen_kappa_min, 2)}`,
      ok: summary.coding.meets_kappa,
    },
  ]

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        {metrics.map((item) => (
          <Card key={item.title}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between gap-2 text-sm font-medium">
                {item.title}
                {item.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Выполнено" />
                ) : (
                  <CircleDashed
                    className="h-4 w-4 text-muted-foreground"
                    aria-label="Не выполнено"
                  />
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="text-2xl font-semibold">{item.value}</p>
              <p className="text-muted-foreground">{item.note}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Готовность этапа 2</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span>Статус:</span>
              <StatusBadge
                status={summary.progress.status}
                label={STAGE2_STATUS_LABELS[summary.progress.status]}
              />
              {summary.progress.version ? (
                <span className="font-mono text-xs text-muted-foreground">
                  v{summary.progress.version}
                </span>
              ) : null}
            </p>
            <p>
              Критерии К1–К8: выполнено {passed} из {summary.criteria.length}.
            </p>
            <p className="text-muted-foreground">
              Документов: {summary.documents_count}. Требований: {summary.requirements_count}.
              Утверждений ОЭП: {summary.statements_count}. Пробелов: {summary.gaps_count}.
              Сторон: {summary.stakeholders_count}.
            </p>
            <p className="text-muted-foreground">
              ЦОЭ′: исключено условий {summary.tod_exclusions_total}.
            </p>
            <p className="text-muted-foreground">
              Требований без результата обработки: {summary.requirements_unprocessed.length}.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Критерии завершения</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-sm">
              {summary.criteria.map((criterion) => (
                <li key={criterion.code} className="flex items-start gap-2">
                  {criterion.passed ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                      aria-hidden="true"
                    />
                  ) : (
                    <CircleDashed
                      className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    <span className="font-mono">{criterion.code}</span>. {criterion.title}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
