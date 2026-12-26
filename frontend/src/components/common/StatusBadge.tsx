import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  draft: {
    label: 'Черновик',
    className: 'border-transparent bg-muted text-muted-foreground',
  },
  published: {
    label: 'Опубликована',
    className: 'border-transparent bg-emerald-100 text-emerald-800',
  },
  pending_approval: {
    label: 'Ожидает одобрения',
    className: 'border-transparent bg-amber-100 text-amber-800',
  },
  archived: {
    label: 'Архив',
    className: 'border-input bg-background text-muted-foreground',
  },
  in_progress: {
    label: 'В работе',
    className: 'border-transparent bg-blue-100 text-blue-800',
  },
  approved: {
    label: 'Утверждён',
    className: 'border-transparent bg-emerald-100 text-emerald-800',
  },
  error: {
    label: 'Ошибка',
    className: 'border-transparent bg-red-100 text-red-800',
  },
  open: {
    label: 'Открыта',
    className: 'border-transparent bg-blue-100 text-blue-800',
  },
  closed: {
    label: 'Закрыта',
    className: 'border-transparent bg-muted text-muted-foreground',
  },
}

interface StatusBadgeProps {
  status: string
  label?: string
  className?: string
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const config = STATUS_STYLES[status] ?? {
    label: status,
    className: 'border-input bg-background text-muted-foreground',
  }
  return (
    <Badge variant="outline" className={cn(config.className, className)}>
      {label ?? config.label}
    </Badge>
  )
}
