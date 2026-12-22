import { Pencil, Trash2 } from 'lucide-react'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { OperationExposure } from '@/types'

import { buildExposureRow, formatNumber, formatPercent, sumExposureShares } from './stage3'

interface ExposureTableProps {
  records: OperationExposure[]
  canEdit?: boolean
  onEdit?: (record: OperationExposure) => void
  onDelete?: (record: OperationExposure) => void
}

export function ExposureTable({
  records,
  canEdit = false,
  onEdit,
  onDelete,
}: ExposureTableProps) {
  const sums = sumExposureShares(records)

  const columns: DataTableColumn<OperationExposure>[] = [
    {
      key: 'phase',
      header: 'Фаза',
      render: (row) => <span className="font-mono text-xs">{row.phase_code}</span>,
      sortValue: (row) => row.phase_code,
    },
    {
      key: 'path',
      header: 'Доля пути',
      render: (row) => formatPercent(row.path_share),
      sortValue: (row) => row.path_share,
    },
    {
      key: 'time',
      header: 'Доля времени',
      render: (row) => formatPercent(row.time_share),
      sortValue: (row) => row.time_share,
    },
    {
      key: 'condition',
      header: 'Условие или сочетание условий',
      render: (row) => row.condition_text || '–',
      sortValue: (row) => row.condition_text,
    },
    {
      key: 'repeatability',
      header: 'Повторяемость',
      render: (row) => formatNumber(row.repeatability, 4),
      sortValue: (row) => row.repeatability,
    },
    {
      key: 'exposure',
      header: 'Экспозиция ситуации',
      render: (row) => {
        const values = buildExposureRow(row)
        return (
          <div className="space-y-0.5">
            <p className="font-medium">{formatNumber(values.exposure, 4)}</p>
            <p className="text-xs text-muted-foreground">{formatPercent(values.exposure, 2)}</p>
          </div>
        )
      },
      sortValue: (row) => buildExposureRow(row).exposure,
    },
    {
      key: 'source',
      header: 'Источник и период наблюдений',
      render: (row) => (
        <div className="space-y-0.5">
          <p className="text-sm">{row.source_period || '–'}</p>
          {row.joint_series ? (
            <p className="text-xs text-muted-foreground">Совместные ряды</p>
          ) : null}
        </div>
      ),
      sortValue: (row) => row.source_period,
    },
    {
      key: 'uncertainty',
      header: 'Неопределённость и допущения',
      render: (row) => row.uncertainty || row.notes || '–',
      sortValue: (row) => row.uncertainty,
    },
  ]

  if (canEdit && (onEdit || onDelete)) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          {onEdit ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Редактировать запись ${row.phase_code}`}
              onClick={() => onEdit(row)}
            >
              <Pencil className="h-4 w-4" />
            </Button>
          ) : null}
          {onDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Удалить запись ${row.phase_code}`}
              onClick={() => onDelete(row)}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          ) : null}
        </div>
      ),
    })
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border px-3 py-2 text-sm">
          <span className="text-muted-foreground">Сумма долей пути: </span>
          <span className={sums.pathOk ? 'font-medium text-emerald-700' : 'font-medium text-destructive'}>
            {formatNumber(sums.pathShareSum, 3)}
          </span>
        </div>
        <div className="rounded-md border px-3 py-2 text-sm">
          <span className="text-muted-foreground">Сумма долей времени: </span>
          <span className={sums.timeOk ? 'font-medium text-emerald-700' : 'font-medium text-destructive'}>
            {formatNumber(sums.timeShareSum, 3)}
          </span>
        </div>
      </div>

      {sums.warnings.length > 0 ? (
        <Alert variant="destructive">
          <AlertDescription>
            <ul className="list-inside list-disc space-y-0.5">
              {sums.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <DataTable
        data={records}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Поиск по экспозиции…"
        searchValue={(row) =>
          [row.phase_code, row.condition_text, row.source_period, row.uncertainty].join(' ')
        }
        emptyTitle="Записи экспозиции не заданы"
        emptyDescription="Добавьте оценку экспозиции условий по фазам (форма 3.11)."
        minWidthClassName="min-w-[1100px]"
      />
    </div>
  )
}
