import { AlertTriangle, CheckCircle2, Gauge, Server } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { WorkloadSummary } from '@/types'

import { formatNumber } from './stage4'

interface WorkloadResultPanelProps {
  summary: WorkloadSummary | null | undefined
  loading?: boolean
}

export function WorkloadResultPanel({ summary, loading = false }: WorkloadResultPanelProps) {
  if (loading) {
    return <Skeleton className="h-48 w-full" />
  }
  if (!summary) {
    return (
      <p className="text-sm text-muted-foreground">Результаты расчёта нагрузки недоступны.</p>
    )
  }

  const statusLabel = summary.o8_passed
    ? 'О8 выполнено'
    : summary.o8_satisfied
      ? 'О8 выполнено с диспетчеризацией'
      : 'О8 не выполнено'

  return (
    <Card data-testid="workload-result-panel">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Результаты расчёта нагрузки (проверка 4.6а)</CardTitle>
            <CardDescription>
              W̄ = (Σ tᵢ·ωᵢ + Σ τⱼ) / T. Допустимый предел W* = {formatNumber(summary.w_star, 2)},
              P* = {formatNumber(summary.p_star, 3)}.
            </CardDescription>
          </div>
          <Badge
            variant={summary.o8_satisfied ? 'default' : 'destructive'}
            className={cn(!summary.o8_satisfied && 'bg-destructive text-destructive-foreground')}
          >
            {summary.o8_satisfied ? (
              <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            )}
            {statusLabel}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border px-4 py-3">
            <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              W̄, средняя нагрузка
            </p>
            <p className="text-2xl font-semibold">{formatNumber(summary.W_bar)}</p>
            <p className="text-xs text-muted-foreground">
              N·W̄ = {formatNumber(summary.n_w_bar)} при N = {summary.N}
            </p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">N_max</p>
            <p className="text-2xl font-semibold">{summary.N_max}</p>
            <p className="text-xs text-muted-foreground">floor(W* / W̄)</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              P, вероятность запросов
            </p>
            <p className="text-2xl font-semibold">{formatNumber(summary.P, 4)}</p>
            <p className="text-xs text-muted-foreground">p = {formatNumber(summary.p, 3)}</p>
          </div>
          <div className="rounded-lg border px-4 py-3">
            <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
              <Server className="h-3.5 w-3.5" aria-hidden="true" />
              ρ, очередь
            </p>
            <p
              className={cn(
                'text-2xl font-semibold',
                summary.rho_ok ? 'text-foreground' : 'text-destructive',
              )}
            >
              {formatNumber(summary.rho, 3)}
            </p>
            <p className="text-xs text-muted-foreground">
              ρ = N·q = {summary.N}·{formatNumber(summary.q, 3)}; требуется ρ &lt; 1
            </p>
          </div>
        </div>

        {summary.warnings.length > 0 ? (
          <Alert variant={summary.o8_satisfied ? 'default' : 'destructive'}>
            <AlertTitle>Замечания по проверке О8</AlertTitle>
            <AlertDescription>
              <ul className="list-inside list-disc space-y-0.5">
                {summary.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : (
          <p className="text-sm text-emerald-700">
            Средняя нагрузка и вероятность совпадения запросов в пределах допустимых значений.
          </p>
        )}

        {summary.dispatch_allowed ? (
          <Alert>
            <AlertTitle>Допускается ввести диспетчеризацию</AlertTitle>
            <AlertDescription>
              Превышено только P при допустимой средней нагрузке и ρ &lt; 1. Очередь разрешает
              вход в фазы полного внимания по одной. Расписание диспетчеризации:{' '}
              {summary.dispatch_schedule || 'не задано'}.
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
