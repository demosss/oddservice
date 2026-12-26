import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react'

import { Button } from '@/components/ui/button'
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
  pageSize?: number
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
  pageSize,
}: DataTableProps<T>) {
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<string | null>(initialSort?.key ?? null)
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    initialSort?.direction ?? 'asc',
  )
  const [page, setPage] = useState(1)
  const [rowsPerPage, setRowsPerPage] = useState(() => Math.max(1, pageSize ?? 20))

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

  const pageCount = Math.max(1, Math.ceil(sorted.length / rowsPerPage))
  const currentPage = Math.min(page, pageCount)
  const pageStart = sorted.length ? (currentPage - 1) * rowsPerPage + 1 : 0
  const pageEnd = Math.min(currentPage * rowsPerPage, sorted.length)
  const visibleRows = pageSize
    ? sorted.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage)
    : sorted

  const handleSort = (column: DataTableColumn<T>) => {
    if (!column.sortValue) return
    setPage(1)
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
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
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
              visibleRows.map((row) => (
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

      {pageSize && sorted.length > 0 ? (
        <nav
          aria-label="Пагинация таблицы"
          className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-muted-foreground">
            Показано {pageStart}–{pageEnd} из {sorted.length}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-muted-foreground">
              Строк на странице
              <select
                aria-label="Строк на странице"
                value={rowsPerPage}
                onChange={(event) => {
                  setRowsPerPage(Number(event.target.value))
                  setPage(1)
                }}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
              >
                {[10, 20, 50, 100].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                Назад
              </Button>
              <span className="whitespace-nowrap text-muted-foreground">
                Страница {currentPage} из {pageCount}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                Вперёд
              </Button>
            </div>
          </div>
        </nav>
      ) : null}
    </div>
  )
}
