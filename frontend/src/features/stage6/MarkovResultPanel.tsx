import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { Stage6MarkovResult } from '@/types'

import { formatNumber } from './stage6'

interface MarkovResultPanelProps {
  result: Stage6MarkovResult | null | undefined
  missing?: string[]
}

const STATE_LABELS: { key: 'p0' | 'p1' | 'p2' | 'p3'; label: string }[] = [
  { key: 'p0', label: '0 – норма' },
  { key: 'p1', label: '1 – СОЭП' },
  { key: 'p2', label: '2 – СМР' },
  { key: 'p3', label: '3 – аварийное состояние' },
]

export function MarkovResultPanel({ result, missing = [] }: MarkovResultPanelProps) {
  if (!result) {
    return (
      <Card data-testid="markov-panel">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Результат марковской модели</CardTitle>
          <CardDescription>
            Задайте интенсивности переходов 0→1, 1→0, 1→2 и 2→3 и нажмите «Рассчитать марковскую
            модель».
          </CardDescription>
        </CardHeader>
        <CardContent>
          {missing.length > 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="markov-missing">
              Не заданы переходы: {missing.join(', ')}.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Результат ещё не рассчитан.</p>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <Card data-testid="markov-panel">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Результат марковской модели</CardTitle>
        <CardDescription>
          Состояния: 0 – норма, 1 – СОЭП, 2 – СМР, 3 – аварийное состояние (поглощающее). Горизонт
          операции T = {formatNumber(result.t_end, 2)} ч.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STATE_LABELS.map((item) => (
            <div key={item.key} className="rounded-lg border px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{item.label}</p>
              <p className="text-2xl font-semibold" data-testid={`markov-${item.key}`}>
                {formatNumber(result[item.key], 6)}
              </p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="secondary" data-testid="markov-fallback">
            Вероятность резервного состояния P2 + P3 = {formatNumber(result.p_fallback, 6)}
          </Badge>
          <Badge variant="outline" data-testid="markov-transitions">
            E[N_СОЭП] = λ · T = {formatNumber(result.expected_transitions, 6)}
          </Badge>
          <Badge variant="outline" data-testid="markov-sum">
            Сумма вероятностей = {formatNumber(result.probability_sum, 6)}
          </Badge>
        </div>
        <div className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-4">
          <span>λ = {formatNumber(result.lambda ?? null, 6)}</span>
          <span>μ = {formatNumber(result.mu ?? null, 6)}</span>
          <span>ν = {formatNumber(result.nu ?? null, 6)}</span>
          <span>ξ = {formatNumber(result.xi ?? null, 6)}</span>
        </div>
        {result.formula ? (
          <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {result.formula}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
