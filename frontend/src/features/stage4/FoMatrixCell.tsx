import { AlertTriangle, Pencil } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { FoCell, Stage4Agent } from '@/types'

import { AGENT_LABELS, AGENT_OPTIONS, FUNCTION_MODE_OPTIONS, VIOLATION_LABELS } from './stage4'

interface FoMatrixCellProps {
  cell: FoCell | null
  functionCode: string
  phaseCode: string
  canEdit: boolean
  onChangeAgent?: (agent: string) => void
  onChangeMode?: (mode: string) => void
  onOpenDetails?: () => void
}

export function FoMatrixCell({
  cell,
  functionCode,
  phaseCode,
  canEdit,
  onChangeAgent,
  onChangeMode,
  onOpenDetails,
}: FoMatrixCellProps) {
  if (!cell) {
    return (
      <div
        className="flex min-w-[190px] flex-col gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 p-2"
        data-testid={`fo-cell-${functionCode}-${phaseCode}`}
      >
        <div className="flex items-center gap-1.5 text-xs font-medium text-destructive">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Нет клетки
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge variant="destructive" title={VIOLATION_LABELS['Ф1']}>
            Ф1
          </Badge>
        </div>
        <p className="text-xs text-destructive">
          {VIOLATION_LABELS['Ф1']}. Создайте недостающую клетку.
        </p>
      </div>
    )
  }

  const hasViolation = (cell.codes ?? []).length > 0
  const codes = cell.codes?.length ? cell.codes : cell.violation_code ? [cell.violation_code] : []

  return (
    <div
      className={cn(
        'flex min-w-[190px] flex-col gap-1.5 rounded-md border p-2',
        hasViolation ? 'border-destructive/50 bg-destructive/5' : 'border-border bg-background',
        cell.is_stale ? 'opacity-60' : '',
      )}
      data-testid={`fo-cell-${functionCode}-${phaseCode}`}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex flex-wrap gap-1">
          {codes.map((code) => (
            <Badge
              key={code}
              variant="destructive"
              title={VIOLATION_LABELS[code] ?? code}
              aria-label={`Нарушение ${code}`}
            >
              {code}
            </Badge>
          ))}
          {cell.is_stale ? <Badge variant="muted">Устарела</Badge> : null}
        </div>
        {canEdit && onOpenDetails ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            onClick={onOpenDetails}
            aria-label={`Изменить поля клетки ${functionCode} на фазе ${phaseCode}`}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>

      <div className="grid gap-1.5">
        <Select
          aria-label={`Агент функции ${functionCode} на фазе ${phaseCode}`}
          value={cell.agent}
          disabled={!canEdit}
          onChange={(event) => onChangeAgent?.(event.target.value)}
        >
          <option value="">– не выбран –</option>
          {AGENT_OPTIONS.map((agent) => (
            <option key={agent} value={agent}>
              {agent} – {AGENT_LABELS[agent as Stage4Agent]}
            </option>
          ))}
        </Select>
        <Select
          aria-label={`Режим функции ${functionCode} на фазе ${phaseCode}`}
          value={cell.mode}
          disabled={!canEdit}
          onChange={(event) => onChangeMode?.(event.target.value)}
        >
          <option value="">– не выбран –</option>
          {FUNCTION_MODE_OPTIONS.map((mode) => (
            <option key={mode} value={mode}>
              {mode}
            </option>
          ))}
        </Select>
      </div>

      <dl className="space-y-0.5 text-xs text-muted-foreground">
        {cell.lnrn ? (
          <div className="flex gap-1">
            <dt>LnRn:</dt>
            <dd className="font-mono text-foreground">{cell.lnrn}</dd>
          </div>
        ) : null}
        {cell.da ? (
          <div className="flex gap-1">
            <dt>DA:</dt>
            <dd className="font-mono text-foreground">{cell.da}</dd>
          </div>
        ) : null}
        {cell.max_norm_mode ? (
          <div className="flex gap-1">
            <dt>Норма:</dt>
            <dd className="text-foreground">{cell.max_norm_mode}</dd>
          </div>
        ) : null}
        {cell.backup_agent ? (
          <div className="flex gap-1">
            <dt>Резерв:</dt>
            <dd className="text-foreground">{cell.backup_agent}</dd>
          </div>
        ) : null}
        {cell.correction ? (
          <div className="text-foreground">Исправление: {cell.correction}</div>
        ) : null}
      </dl>

      {hasViolation ? (
        <ul className="space-y-0.5 text-xs text-destructive">
          {(cell.messages ?? []).map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
