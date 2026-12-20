import { useState } from 'react'
import { ChevronDown, ChevronRight, ListTree, Plus, Star } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/layout/EmptyState'
import {
  buildParameterTree,
  DATA_TYPE_SHORT_LABELS,
  LEVEL_LABELS,
  originLabel,
  type ParameterNode,
} from '@/lib/classification'
import { cn } from '@/lib/utils'
import type { Parameter } from '@/types'

interface ClassificationTreeProps {
  parameters: Parameter[]
  canEdit: boolean
  onOpen: (parameter: Parameter) => void
  onAddParameter: (parent: Parameter) => void
  onAddLayer: () => void
  onEnrich?: () => void
}

export function ClassificationTree({
  parameters,
  canEdit,
  onOpen,
  onAddParameter,
  onAddLayer,
  onEnrich,
}: ClassificationTreeProps) {
  const tree = buildParameterTree(parameters)
  const [expanded, setExpanded] = useState<Set<number>>(
    () => new Set(parameters.map((item) => item.id)),
  )

  const toggle = (id: number) => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const renderNode = (node: ParameterNode, depth: number) => {
    const { parameter } = node
    const hasChildren = node.children.length > 0
    const isExpanded = expanded.has(parameter.id)
    const origin = originLabel(parameter.origin_stage)

    return (
      <li key={parameter.id}>
        <div
          className={cn(
            'group flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/60',
            parameter.level === 0 && 'bg-muted/50 font-medium',
          )}
          style={{ paddingLeft: `${depth * 20 + 8}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggle(parameter.id)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-background"
              aria-label={
                isExpanded
                  ? `Свернуть ${parameter.code}`
                  : `Развернуть ${parameter.code}`
              }
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          ) : (
            <span className="h-6 w-6 shrink-0" />
          )}

          <button
            type="button"
            onClick={() => onOpen(parameter)}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
          >
            <span className="font-mono text-xs text-primary">{parameter.code}</span>
            <span className="truncate text-sm">{parameter.name}</span>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
              {LEVEL_LABELS[parameter.level] ?? parameter.level}
            </span>
            {parameter.data_type !== 'layer' ? (
              <span className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                {DATA_TYPE_SHORT_LABELS[parameter.data_type] ?? parameter.data_type}
              </span>
            ) : null}
            {parameter.is_significant ? (
              <Star
                className="h-3.5 w-3.5 fill-amber-400 text-amber-500"
                aria-label="Значимый параметр"
              />
            ) : null}
            {origin ? (
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-secondary-foreground">
                {origin}
              </span>
            ) : null}
          </button>

          {canEdit && parameter.level < 2 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              onClick={() => onAddParameter(parameter)}
              aria-label={`Добавить параметр в ${parameter.code}`}
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить
            </Button>
          ) : null}
        </div>

        {hasChildren && isExpanded ? (
          <ul>{node.children.map((child) => renderNode(child, depth + 1))}</ul>
        ) : null}
      </li>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:space-y-0">
        <div>
          <CardTitle className="text-base">Дерево параметров</CardTitle>
          <CardDescription>
            Слои, параметры УД 1 и уточнения УД 2. Нажмите на параметр, чтобы открыть редактор.
          </CardDescription>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            {onEnrich ? (
              <Button type="button" size="sm" variant="outline" onClick={onEnrich}>
                <Plus className="h-4 w-4" />
                Добавить параметр в классификацию
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={onAddLayer}>
              <Plus className="h-4 w-4" />
              Добавить слой
            </Button>
          </div>
        ) : null}
      </CardHeader>
      <CardContent>
        {tree.length === 0 ? (
          <EmptyState
            icon={ListTree}
            title="Параметры отсутствуют"
            description="Добавьте слой или параметр, чтобы начать наполнение классификации."
            action={
              canEdit ? (
                <Button type="button" onClick={onAddLayer}>
                  <Plus className="h-4 w-4" />
                  Добавить слой
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="space-y-0.5">{tree.map((node) => renderNode(node, 0))}</ul>
        )}
      </CardContent>
    </Card>
  )
}
