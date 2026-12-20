import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import {
  ASSIGNMENT_METHOD_SHORT_LABELS,
  DATA_TYPE_SHORT_LABELS,
  formatValueDomain,
  LEVEL_LABELS,
} from '@/lib/classification'
import type { Parameter } from '@/types'

interface ClassificationTableProps {
  parameters: Parameter[]
  onOpen: (parameter: Parameter) => void
  canEdit?: boolean
  onEnrich?: () => void
}

export function ClassificationTable({
  parameters,
  onOpen,
  canEdit = false,
  onEnrich,
}: ClassificationTableProps) {
  const [layerFilter, setLayerFilter] = useState('')
  const [levelFilter, setLevelFilter] = useState('')

  const layers = useMemo(
    () =>
      Array.from(new Set(parameters.map((item) => item.layer_code).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'ru', { numeric: true }),
      ),
    [parameters],
  )

  const codeById = useMemo(
    () => new Map(parameters.map((item) => [item.id, item.code])),
    [parameters],
  )

  const filtered = useMemo(
    () =>
      parameters.filter((item) => {
        if (layerFilter && item.layer_code !== layerFilter) return false
        if (levelFilter !== '' && item.level !== Number(levelFilter)) return false
        return true
      }),
    [layerFilter, levelFilter, parameters],
  )

  const columns: DataTableColumn<Parameter>[] = [
    {
      key: 'code',
      header: 'Идентификатор',
      render: (row) => <span className="font-mono text-xs text-primary">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'layer_code',
      header: 'Слой',
      render: (row) => row.layer_code || '–',
      sortValue: (row) => row.layer_code,
    },
    {
      key: 'level',
      header: 'УД',
      render: (row) => LEVEL_LABELS[row.level] ?? row.level,
      sortValue: (row) => row.level,
    },
    {
      key: 'parent',
      header: 'Родитель',
      render: (row) => (
        <span className="font-mono text-xs text-muted-foreground">
          {row.parent_id !== null ? (codeById.get(row.parent_id) ?? '–') : '–'}
        </span>
      ),
      sortValue: (row) => (row.parent_id !== null ? (codeById.get(row.parent_id) ?? '') : ''),
    },
    {
      key: 'name',
      header: 'Название',
      render: (row) => row.name,
      sortValue: (row) => row.name,
    },
    {
      key: 'data_type',
      header: 'Тип',
      render: (row) => DATA_TYPE_SHORT_LABELS[row.data_type] ?? row.data_type,
      sortValue: (row) => row.data_type,
    },
    {
      key: 'unit',
      header: 'Ед.',
      render: (row) => row.unit ?? '–',
      sortValue: (row) => row.unit ?? '',
    },
    {
      key: 'value_domain',
      header: 'Область значений',
      render: (row) => <span className="text-xs">{formatValueDomain(row)}</span>,
      sortValue: (row) => formatValueDomain(row),
    },
    {
      key: 'assignment_method',
      header: 'Способ задания',
      render: (row) => ASSIGNMENT_METHOD_SHORT_LABELS[row.assignment_method] ?? row.assignment_method,
      sortValue: (row) => row.assignment_method,
    },
    {
      key: 'typical_functions',
      header: 'Типовые функции',
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.typical_functions || '–'}</span>
      ),
      sortValue: (row) => row.typical_functions ?? '',
    },
  ]

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:space-y-0">
        <div>
          <CardTitle className="text-base">Таблица параметров (форма 1.1)</CardTitle>
          <CardDescription>
            Полный перечень параметров классификации с поиском и фильтрами по слою и уровню
            детализации.
          </CardDescription>
        </div>
        {canEdit && onEnrich ? (
          <Button type="button" size="sm" variant="outline" onClick={onEnrich}>
            <Plus className="h-4 w-4" />
            Добавить параметр в классификацию
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        <DataTable
          data={filtered}
          columns={columns}
          getRowKey={(row) => row.id}
          onRowClick={onOpen}
          searchPlaceholder="Поиск по идентификатору, названию, функциям…"
          searchValue={(row) =>
            [
              row.code,
              row.name,
              row.layer_code,
              row.unit ?? '',
              row.typical_functions ?? '',
              formatValueDomain(row),
            ].join(' ')
          }
          emptyTitle="Параметры не найдены"
          emptyDescription="Измените фильтры или добавьте параметры в классификацию."
          toolbar={
            <>
              <Select
                value={layerFilter}
                onChange={(event) => setLayerFilter(event.target.value)}
                aria-label="Фильтр по слою"
                className="w-40"
              >
                <option value="">Все слои</option>
                {layers.map((layer) => (
                  <option key={layer} value={layer}>
                    {layer}
                  </option>
                ))}
              </Select>
              <Select
                value={levelFilter}
                onChange={(event) => setLevelFilter(event.target.value)}
                aria-label="Фильтр по уровню"
                className="w-36"
              >
                <option value="">Все уровни</option>
                <option value="0">Слой</option>
                <option value="1">УД 1</option>
                <option value="2">УД 2</option>
              </Select>
            </>
          }
        />
      </CardContent>
    </Card>
  )
}
