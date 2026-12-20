import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export type SortDirection = 'asc' | 'desc'

export interface DataTableColumn<T> {
  key: string
  header: string
  render: (row: T) => ReactNode
  sortValue?: (row: T) => string | number | null | undefined
  className?: string
  headerClassName?: string
}

export interface DataTableProps<T> {
  data: T[]
  columns: DataTableColumn<T>[]
  getRowKey: (row: T) => string | number
  searchPlaceholder?: string
  searchValue?: (row: T) => string
  onRowClick?: (row: T) => void
  emptyTitle?: string
  emptyDescription?: string
  toolbar?: ReactNode
  initialSort?: { key: string; direction: SortDirection }
  minWidthClassName?: string
}

function compareValues(a: string | number | null | undefined, b: string | number | null | undefined): number {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1
  if (b === null || b === undefined) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), 'ru', { numeric: true })
}

export function DataTable<T>({
  data,
  columns,
  getRowKey,
  searchPlaceholder = 'Поиск…',
  searchValue,
  onRowClick,
  emptyTitle = 'Нет данных',
  emptyDescription,
  toolbar,
  initialSort,
  minWidthClassName = 'min-w-[900px]',
}: DataTableProps<T>) {
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<string | null>(initialSort?.key ?? null)
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    initialSort?.direction ?? 'asc',
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return data
    return data.filter((row) => {
      const haystack = searchValue
        ? searchValue(row)
        : columns
            .map((column) => {
              if (column.sortValue) return String(column.sortValue(row) ?? '')
              return ''
            })
            .join(' ')
      return haystack.toLowerCase().includes(query)
    })
  }, [columns, data, search, searchValue])

  const sorted = useMemo(() => {
    if (!sortKey) return filtered
    const column = columns.find((item) => item.key === sortKey)
    if (!column?.sortValue) return filtered
    const valueGetter = column.sortValue
    const copy = [...filtered]
    copy.sort((a, b) => {
      const result = compareValues(valueGetter(a), valueGetter(b))
      return sortDirection === 'asc' ? result : -result
    })
    return copy
  }, [columns, filtered, sortDirection, sortKey])

  const handleSort = (column: DataTableColumn<T>) => {
    if (!column.sortValue) return
    if (sortKey === column.key) {
      setSortDirection((previous) => (previous === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(column.key)
      setSortDirection('asc')
    }
  }

  const isFiltered = search.trim().length > 0

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label="Поиск по таблице"
            className="pl-9"
          />
        </div>
        {toolbar ? <div className="flex flex-wrap items-center gap-2">{toolbar}</div> : null}
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className={cn('w-full text-sm', minWidthClassName)}>
          <thead>
            <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              {columns.map((column) => {
                const sortable = Boolean(column.sortValue)
                const active = sortKey === column.key
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn('px-3 py-2 font-medium', column.headerClassName)}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => handleSort(column)}
                        className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground"
                      >
                        {column.header}
                        {active ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-10 text-center">
                  {isFiltered ? (
                    <>
                      <p className="text-sm font-medium">Ничего не найдено</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Измените запрос поиска или сбросьте фильтры.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-medium">{emptyTitle}</p>
                      {emptyDescription ? (
                        <p className="mt-1 text-xs text-muted-foreground">{emptyDescription}</p>
                      ) : null}
                    </>
                  )}
                </td>
              </tr>
            ) : (
              sorted.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className={cn(
                    'border-b last:border-0',
                    onRowClick ? 'cursor-pointer hover:bg-accent/50' : undefined,
                  )}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((column) => (
                    <td key={column.key} className={cn('px-3 py-2 align-top', column.className)}>
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
