import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { StakeholderClass } from '@/types'

import { STAKEHOLDER_CLASS_LABELS } from './stage2'

const CLASS_STYLES: Record<StakeholderClass, string> = {
  key: 'border-transparent bg-destructive text-destructive-foreground',
  significant: 'border-transparent bg-blue-600 text-white',
  background: 'border-transparent bg-muted text-muted-foreground',
}

interface StakeholderClassBadgeProps {
  stakeholderClass: StakeholderClass
  className?: string
}

export function StakeholderClassBadge({
  stakeholderClass,
  className,
}: StakeholderClassBadgeProps) {
  return (
    <Badge
      variant="outline"
      data-stakeholder-class={stakeholderClass}
      className={cn(CLASS_STYLES[stakeholderClass], className)}
    >
      {STAKEHOLDER_CLASS_LABELS[stakeholderClass] ?? stakeholderClass}
    </Badge>
  )
}
