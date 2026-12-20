import { CheckCircle2, CircleDashed, TriangleAlert } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { CodingSummary as CodingSummaryData } from '@/types'

import { DECISION_LABELS, formatScore } from './stage2'

interface CodingSummaryProps {
  summary: CodingSummaryData
}

export function CodingSummary({ summary }: CodingSummaryProps) {
  const decisionLabel = DECISION_LABELS[summary.decision_code] ?? summary.decision
  const categoryEntries = Object.entries(summary.category_counts)
  return (
    <Card id="coding-summary">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Сводка двойного кодирования (форма 2.4)</CardTitle>
            <CardDescription>
              Порог согласия κ ≥ {formatScore(summary.cohen_kappa_min, 2)}. Уточнённые правила
              применяются ко всему реестру, а не только к выборке.
            </CardDescription>
          </div>
          <Badge variant={summary.meets_kappa ? 'default' : 'secondary'} className="font-mono">
            κ = {formatScore(summary.kappa, 3)}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Объём выборки</p>
            <p className="mt-1 flex items-center gap-2 text-lg font-semibold">
              {summary.sample_size} из {summary.sample_required}
              {summary.meets_size ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Объём выборки достаточен" />
              ) : (
                <CircleDashed className="h-4 w-4 text-muted-foreground" aria-label="Объём выборки недостаточен" />
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Требуется не менее max(40; 5 % требований), всего требований: {summary.requirements_total}.
            </p>
            <p
              className={cn(
                'mt-1 text-xs',
                summary.meets_category_min ? 'text-emerald-700' : 'text-amber-700',
              )}
            >
              Минимум по {summary.category_sample_min} требований каждой представленной категории:{' '}
              {summary.meets_category_min ? 'выполнен' : 'не выполнен'}.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Категории выборки:{' '}
              {categoryEntries.map(([label, count]) => `${label} – ${count}`).join('; ')}
            </p>
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Согласие Коэна</p>
            <p className="mt-1 text-lg font-semibold">κ = {formatScore(summary.kappa, 3)}</p>
            <Badge variant={summary.meets_kappa ? 'default' : 'secondary'} className="mt-1">
              {summary.meets_kappa ? 'Порог достигнут' : 'Порог не достигнут'}
            </Badge>
            <p className="mt-2 text-xs text-muted-foreground">
              P₀ = {formatScore(summary.observed_agreement, 3)}. Pₑ ={' '}
              {formatScore(summary.expected_agreement, 3)}.
            </p>
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Решение</p>
            <p className="mt-1 text-sm font-medium">{summary.decision}</p>
            <Badge variant="outline" className="mt-1">
              {decisionLabel}
            </Badge>
          </div>
        </div>

        <div className="rounded-lg border bg-muted/30 p-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <TriangleAlert className="h-4 w-4 text-amber-600" />
            Рекомендации по парам категорий
          </p>
          {summary.recommendations.length > 0 ? (
            <ul className="mt-2 space-y-1 text-sm">
              {summary.recommendations.map((item) => (
                <li key={item.label}>
                  <span className="font-medium">{item.label}</span>: расхождений {item.disagreements}.
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              Расхождений между кодировщиками нет.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
