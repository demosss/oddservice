import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import type { Stage7OaShare } from '@/types'

import { formatPercent } from './stage7'

interface OaShareCardProps {
  share: Stage7OaShare
}

/** Карточка доли ОА по условию: ρ_ОА по времени и длине, цель ρ*, число передач и статус. */
export function OaShareCard({ share }: OaShareCardProps) {
  let statusLabel = 'Цель достигнута'
  let tone: 'default' | 'destructive' | 'secondary' = 'default'
  if (!share.has_map) {
    statusLabel = 'Карта не построена'
    tone = 'secondary'
  } else if (!share.target_defined) {
    statusLabel = 'Цель ρ* не задана'
    tone = 'secondary'
  } else if (!share.meets_target) {
    statusLabel = 'Цель не достигнута'
    tone = 'destructive'
  }

  return (
    <div className="rounded-lg border p-4" data-testid="oa-share-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Условие «{share.condition_key}»</h3>
        <Badge variant={tone} data-testid="oa-share-status">
          {statusLabel}
        </Badge>
      </div>
      {share.has_map ? (
        <dl className="mt-3 grid gap-3 sm:grid-cols-4">
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">
              ρ_ОА по времени
            </dt>
            <dd className="text-2xl font-semibold" data-testid="oa-share-time">
              {formatPercent(share.rho_time)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">
              ρ_ОА по длине
            </dt>
            <dd className="text-2xl font-semibold" data-testid="oa-share-length">
              {formatPercent(share.rho_length)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Цель ρ*</dt>
            <dd className="text-2xl font-semibold" data-testid="oa-share-target">
              {share.target_defined ? formatPercent(share.target_rho) : '–'}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">
              Передач управления
            </dt>
            <dd className="text-2xl font-semibold" data-testid="oa-share-handovers">
              {share.n_ho}
            </dd>
            <dd className="text-xs text-muted-foreground">всего смен режима: {share.n_transitions}</dd>
          </div>
        </dl>
      ) : (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <Info className="h-4 w-4" />
          Постройте карту ОЭП для этого условия на вкладке «Карта ОЭП».
        </p>
      )}
      {share.has_map && share.target_defined && !share.meets_target ? (
        <p
          className="mt-3 flex items-start gap-2 text-sm text-destructive"
          data-testid="oa-share-warning"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Доля ОА по времени ниже целевой. Предложите и зафиксируйте меры расширения ОЭП с
          ожидаемым эффектом и адресатом либо пересмотрите ФО₀ и фазы.
        </p>
      ) : null}
      {share.has_map && share.target_defined && share.meets_target ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4" />
          Целевая доля ОА достигнута, меры расширения не требуются.
        </p>
      ) : null}
    </div>
  )
}
