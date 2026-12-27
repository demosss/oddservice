import { useMemo } from 'react'
import { Pencil, Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

import type { WorkflowFunction, WorkflowSystem } from './types'

interface SystemTreeProps {
  systems: WorkflowSystem[]
  functions: WorkflowFunction[]
  canEdit: boolean
  onEditSystem: (system: WorkflowSystem) => void
  onDeleteSystem: (system: WorkflowSystem) => void
  onEditFunction: (func: WorkflowFunction) => void
  onDeleteFunction: (func: WorkflowFunction) => void
}

const KIND_LABELS: Record<string, string> = {
  system: 'Система',
  subsystem: 'Подсистема',
  external: 'Внешняя система',
}

function FunctionItem({
  func,
  canEdit,
  onEdit,
  onDelete,
}: {
  func: WorkflowFunction
  canEdit: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="rounded-md border bg-background p-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="font-mono text-xs text-muted-foreground">{func.code}</p>
            <h4 className="text-sm font-medium">{func.name}</h4>
            {func.tasks ? <p className="mt-1 text-xs text-muted-foreground">{func.tasks}</p> : null}
          </div>
          <div className="flex flex-wrap gap-1">
            {func.phase_codes.map((code) => <Badge key={code} variant="secondary">{code}</Badge>)}
            {func.parameter_codes.map((code) => <Badge key={code} variant="outline">{code}</Badge>)}
          </div>
        </div>
        {canEdit ? (
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="icon" aria-label={`Редактировать функцию ${func.name}`} onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={`Удалить функцию ${func.name}`} onClick={onDelete}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function SystemNode({
  system,
  childrenByParent,
  functionsBySystem,
  canEdit,
  onEditSystem,
  onDeleteSystem,
  onEditFunction,
  onDeleteFunction,
}: {
  system: WorkflowSystem
  childrenByParent: Map<number, WorkflowSystem[]>
  functionsBySystem: Map<number, WorkflowFunction[]>
} & SystemTreeProps) {
  const children = childrenByParent.get(system.id) ?? []
  const functions = functionsBySystem.get(system.id) ?? []
  return (
    <div className="space-y-3" data-testid={`system-node-${system.id}`}>
      <Card className={system.parent_id ? 'border-l-2 border-l-primary/30' : undefined}>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <CardDescription>{system.code}</CardDescription>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">{system.name}</CardTitle>
                <Badge variant="secondary">{KIND_LABELS[system.kind] ?? system.kind}</Badge>
              </div>
            </div>
            {canEdit ? (
              <div className="flex shrink-0 gap-1">
                <Button variant="ghost" size="icon" aria-label={`Редактировать систему ${system.name}`} onClick={() => onEditSystem(system)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Удалить систему ${system.name}`} onClick={() => onDeleteSystem(system)}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ) : null}
          </div>
          {system.notes ? <p className="text-sm text-muted-foreground">{system.notes}</p> : null}
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Функции: {functions.length}
            </p>
            <div className="space-y-2">
              {functions.map((func) => (
                <FunctionItem
                  key={func.id}
                  func={func}
                  canEdit={canEdit}
                  onEdit={() => onEditFunction(func)}
                  onDelete={() => onDeleteFunction(func)}
                />
              ))}
              {functions.length === 0 ? <p className="text-sm text-muted-foreground">Функции не добавлены.</p> : null}
            </div>
          </div>
          {children.length > 0 ? (
            <div className="space-y-3 border-l pl-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Подсистемы: {children.length}
              </p>
              {children.map((child) => (
                <SystemNode
                  key={child.id}
                  system={child}
                  systems={[]}
                  functions={[]}
                  childrenByParent={childrenByParent}
                  functionsBySystem={functionsBySystem}
                  canEdit={canEdit}
                  onEditSystem={onEditSystem}
                  onDeleteSystem={onDeleteSystem}
                  onEditFunction={onEditFunction}
                  onDeleteFunction={onDeleteFunction}
                />
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}

export function WorkflowSystemTree(props: SystemTreeProps) {
  const { systems, functions } = props
  const systemIds = useMemo(() => new Set(systems.map((system) => system.id)), [systems])
  const roots = useMemo(
    () => systems.filter((system) => system.parent_id === null || !systemIds.has(system.parent_id)),
    [systems, systemIds],
  )
  const childrenByParent = useMemo(() => {
    const result = new Map<number, WorkflowSystem[]>()
    for (const system of systems) {
      if (system.parent_id === null || !systemIds.has(system.parent_id)) continue
      const children = result.get(system.parent_id) ?? []
      children.push(system)
      result.set(system.parent_id, children)
    }
    return result
  }, [systems, systemIds])
  const functionsBySystem = useMemo(() => {
    const result = new Map<number, WorkflowFunction[]>()
    for (const func of functions) {
      if (func.system_id === null) continue
      const items = result.get(func.system_id) ?? []
      items.push(func)
      result.set(func.system_id, items)
    }
    return result
  }, [functions])
  const orphanFunctions = functions.filter((func) => func.system_id === null || !systemIds.has(func.system_id))

  return (
    <div className="space-y-4">
      {roots.map((system) => (
        <SystemNode
          key={system.id}
          system={system}
          {...props}
          childrenByParent={childrenByParent}
          functionsBySystem={functionsBySystem}
        />
      ))}
      {orphanFunctions.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Функции без системы</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {orphanFunctions.map((func) => (
              <FunctionItem
                key={func.id}
                func={func}
                canEdit={props.canEdit}
                onEdit={() => props.onEditFunction(func)}
                onDelete={() => props.onDeleteFunction(func)}
              />
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
