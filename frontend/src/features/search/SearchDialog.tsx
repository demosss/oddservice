import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Search } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { SearchResult } from '@/types'

const SEARCH_TYPE_LABELS: Record<string, string> = {
  parameter: 'Параметры',
  normative_requirement: 'Нормативные требования',
  normative_statement: 'Нормативные утверждения',
  phase: 'Фазы',
  function: 'Функции',
  route_section: 'Участки маршрута',
  boundary_pair: 'Пары границ',
  boundary_attribute: 'Атрибуты границ',
  degradation_event: 'События деградации',
  fallback_state: 'Резервные состояния',
  spec_statement: 'Утверждения спецификации',
  argument_node: 'Вершины аргумента',
}

interface SearchDialogProps {
  projectId: number
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function SearchDialog({ projectId, open, onOpenChange }: SearchDialogProps) {
  const navigate = useNavigate()
  const [input, setInput] = useState('')
  const [debounced, setDebounced] = useState('')

  useEffect(() => {
    if (!open) {
      setInput('')
      setDebounced('')
      return
    }
  }, [open])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(input.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [input])

  const queryText = debounced
  const searchQuery = useQuery({
    queryKey: ['project', projectId, 'search', queryText],
    queryFn: () =>
      api.get<SearchResult[]>(
        `/projects/${projectId}/search?q=${encodeURIComponent(queryText)}&limit=10`,
      ),
    enabled: open && queryText.length >= 2,
    retry: false,
  })

  const groups = useMemo(() => {
    const grouped = new Map<string, SearchResult[]>()
    for (const item of searchQuery.data ?? []) {
      const list = grouped.get(item.entity_type) ?? []
      list.push(item)
      grouped.set(item.entity_type, list)
    }
    return Array.from(grouped.entries())
  }, [searchQuery.data])

  const handleSelect = (result: SearchResult) => {
    onOpenChange(false)
    navigate(result.route)
  }

  const tooShort = input.trim().length > 0 && input.trim().length < 2
  const loading = queryText.length >= 2 && searchQuery.isFetching

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Глобальный поиск</DialogTitle>
          <DialogDescription>
            Поиск по параметрам, требованиям, фазам, функциям, границам, событиям, спецификации и
            аргументу проекта.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Введите не менее 2 символов…"
            aria-label="Строка поиска"
            className="pl-9"
          />
          {loading ? (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : null}
        </div>

        {tooShort ? (
          <p className="text-sm text-muted-foreground">Введите не менее 2 символов.</p>
        ) : null}

        {searchQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось выполнить поиск</AlertTitle>
            <AlertDescription>
              {searchQuery.error instanceof ApiError
                ? searchQuery.error.message
                : 'Проверьте соединение с сервером и повторите попытку.'}
            </AlertDescription>
          </Alert>
        ) : null}

        {queryText.length >= 2 && !loading && !searchQuery.isError && groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ничего не найдено.</p>
        ) : null}

        {groups.length > 0 ? (
          <div className="space-y-4">
            {groups.map(([entityType, items]) => (
              <div key={entityType} className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {SEARCH_TYPE_LABELS[entityType] ?? entityType}
                </p>
                <ul className="space-y-1">
                  {items.map((item) => (
                    <li key={`${item.entity_type}-${item.id}`}>
                      <button
                        type="button"
                        onClick={() => handleSelect(item)}
                        className={cn(
                          'flex w-full items-start gap-3 rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent',
                        )}
                      >
                        <Badge variant="secondary" className="mt-0.5 shrink-0 font-mono text-[10px]">
                          {item.code || '–'}
                        </Badge>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{item.title}</span>
                          {item.subtitle ? (
                            <span className="block truncate text-xs text-muted-foreground">
                              {item.subtitle}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
