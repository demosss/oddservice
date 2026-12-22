import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Badge } from '@/components/ui/badge'
import type { CoverageElement, CoverageStatus } from '@/types'

const STATUS_VARIANTS: Record<CoverageStatus, 'default' | 'destructive' | 'secondary'> = {
  covered: 'default',
  not_covered: 'destructive',
  ambiguous: 'secondary',
}

const KIND_LABELS: Record<'node' | 'edge', string> = {
  node: 'Узел',
  edge: 'Ребро',
}

interface CoverageTableProps {
  elements: CoverageElement[]
}

export function CoverageTable({ elements }: CoverageTableProps) {
  const columns: DataTableColumn<CoverageElement>[] = [
    {
      key: 'element',
      header: 'Элемент графа',
      render: (row) => (
        <div className="space-y-0.5">
          <p className="font-mono text-xs text-muted-foreground">{row.element_code}</p>
          <p className="text-sm font-medium">{row.name || row.element_code}</p>
        </div>
      ),
      sortValue: (row) => row.element_code,
    },
    {
      key: 'type',
      header: 'Тип',
      render: (row) => (
        <div className="space-y-0.5">
          <p className="text-sm">{KIND_LABELS[row.element_kind]}</p>
          <p className="text-xs text-muted-foreground">{row.type_value || '–'}</p>
        </div>
      ),
      sortValue: (row) => row.type_value,
    },
    {
      key: 'phases',
      header: 'Фазы, в параметры которых попадает элемент',
      render: (row) =>
        row.phases.length > 0 ? (
          <span className="font-mono text-xs">{row.phases.join(', ')}</span>
        ) : (
          <span className="text-muted-foreground">–</span>
        ),
      sortValue: (row) => row.phases.join(', '),
    },
    {
      key: 'phases_count',
      header: 'Число фаз',
      render: (row) => row.phases_count,
      sortValue: (row) => row.phases_count,
    },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => (
        <Badge variant={STATUS_VARIANTS[row.status]}>{row.status_label}</Badge>
      ),
      sortValue: (row) => row.status_label,
    },
    {
      key: 'decision',
      header: 'Решение',
      render: (row) => row.decision_label,
      sortValue: (row) => row.decision_label,
    },
  ]

  return (
    <DataTable
      data={elements}
      columns={columns}
      getRowKey={(row) => `${row.element_kind}-${row.element_id}`}
      searchPlaceholder="Поиск по элементам графа…"
      searchValue={(row) =>
        [row.element_code, row.name, row.type_value, row.status_label, row.decision_label]
          .join(' ')
      }
      emptyTitle="Элементы графа не заданы"
      emptyDescription="Добавьте узлы и рёбра на вкладке «Участки и граф»."
    />
  )
}
