import { CheckCircle2, Loader2, ShieldCheck, XCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { cn, formatDateTime } from '@/lib/utils'
import type { StageCriterion } from '@/types'

interface CriteriaPanelProps {
  criteria: StageCriterion[]
  canApprove: boolean
  approved?: boolean
  approvedAt?: string | null
  approving?: boolean
  onApprove?: () => void | Promise<void>
  title?: string
  description?: string
  approveLabel?: string
  approvedLabel?: string
  pendingNote?: string
  forbiddenNote?: string
}

export function CriteriaPanel({
  criteria,
  canApprove,
  approved = false,
  approvedAt = null,
  approving = false,
  onApprove,
  title = 'Критерии завершения этапа 1',
  description,
  approveLabel = 'Утвердить этап',
  approvedLabel = 'Этап утверждён',
  pendingNote = 'Утверждение фиксирует результат этапа 1 и открывает переход к этапу 2.',
  forbiddenNote = 'Утверждать этап могут владелец и руководитель проекта.',
}: CriteriaPanelProps) {
  const passedCount = criteria.filter((item) => item.passed).length
  const allPassed = criteria.length > 0 && passedCount === criteria.length
  const approveDisabled = !canApprove || !allPassed || approving || approved
  const descriptionText =
    description ??
    `Выполнено критериев: ${passedCount} из ${criteria.length}. Этап утверждается только после выполнения всех критериев К1–К7.`

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription>{descriptionText}</CardDescription>
          </div>
          {approved ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800">
              <ShieldCheck className="h-4 w-4" />
              {approvedLabel}
            </span>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {criteria.map((criterion) => (
            <li
              key={criterion.code}
              className={cn(
                'flex items-start gap-3 rounded-lg border px-3 py-2.5',
                criterion.passed ? 'border-emerald-200 bg-emerald-50/60' : 'border-destructive/30 bg-destructive/5',
              )}
            >
              {criterion.passed ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : (
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  <span className="font-mono">{criterion.code}</span>. {criterion.title}
                </p>
                <p
                  className={cn(
                    'mt-0.5 text-sm',
                    criterion.passed ? 'text-emerald-800' : 'text-destructive',
                  )}
                >
                  {criterion.message}
                </p>
              </div>
              <span className="sr-only">{criterion.passed ? 'Критерий выполнен' : 'Критерий не выполнен'}</span>
            </li>
          ))}
        </ul>
      </CardContent>
      <CardFooter className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          {approved ? (
            <span>
              {approvedLabel}
              {approvedAt ? ` ${formatDateTime(approvedAt)}` : ''}.
            </span>
          ) : canApprove ? (
            <span>{pendingNote}</span>
          ) : (
            <span>{forbiddenNote}</span>
          )}
        </div>
        <Button type="button" onClick={() => onApprove?.()} disabled={approveDisabled}>
          {approving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          {approveLabel}
        </Button>
      </CardFooter>
    </Card>
  )
}
