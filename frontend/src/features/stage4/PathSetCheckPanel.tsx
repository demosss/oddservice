import { CheckCircle2, XCircle } from 'lucide-react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { PathSetCheckResult } from '@/types'

interface PathSetCheckPanelProps {
  result: PathSetCheckResult | null
  loading?: boolean
}

export function PathSetCheckPanel({ result, loading = false }: PathSetCheckPanelProps) {
  const violations = result?.violations ?? []
  const criticalCount = result?.critical_count ?? 0

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Проверка 4.2а критичных функций</CardTitle>
        <CardDescription>
          Для каждой критичной функции должен быть набор путей и кратность r ≥ 2 либо способ
          компенсации, независимый от основного пути.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="text-sm text-muted-foreground">Проверка выполняется…</p>
        ) : result === null ? (
          <p className="text-sm text-muted-foreground">Результат проверки недоступен.</p>
        ) : criticalCount === 0 ? (
          <p className="text-sm text-muted-foreground">
            Критичные функции не отмечены. Отметьте критичные функции на вкладке «Функции».
          </p>
        ) : violations.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-sm text-emerald-800">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            Проверка пройдена: критичных функций {criticalCount}, нарушений нет.
          </div>
        ) : (
          <ul className="space-y-2">
            {violations.map((violation) => (
              <li
                key={`${violation.function_code}-${violation.kind}`}
                className={cn(
                  'flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5',
                )}
              >
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    Нарушение проверки 4.2а: {violation.function_code}
                  </p>
                  <p className="mt-0.5 text-sm text-destructive">{violation.message}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
