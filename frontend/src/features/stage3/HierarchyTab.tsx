import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { term } from '@/lib/terms'
import type {
  HierarchyLevel,
  PhaseHierarchyNode,
  PhaseKind,
  PlanningLevel,
} from '@/types'

import {
  HIERARCHY_LEVEL_LABELS,
  HIERARCHY_LEVEL_OPTIONS,
  INTERVAL_UNIT_LABELS,
  PHASE_KIND_LABELS,
  PHASE_KIND_OPTIONS,
  PLANNING_LEVEL_LABELS,
  PLANNING_LEVEL_OPTIONS,
} from './stage3'

interface HierarchyTabProps {
  projectId: number
  canEdit: boolean
  terms: Record<string, string>
}

interface NodeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: PhaseHierarchyNode | null
  nodes: PhaseHierarchyNode[]
}

function NodeDialog({ open, onOpenChange, projectId, initial, nodes }: NodeDialogProps) {
  const queryClient = useQueryClient()
  const [level, setLevel] = useState<HierarchyLevel>('phase')
  const [parentId, setParentId] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [intervalStart, setIntervalStart] = useState('')
  const [intervalEnd, setIntervalEnd] = useState('')
  const [intervalUnit, setIntervalUnit] = useState('')
  const [tasks, setTasks] = useState('')
  const [phaseKind, setPhaseKind] = useState<PhaseKind>('regular')
  const [planningLevel, setPlanningLevel] = useState<PlanningLevel>('operational')
  const [managedConstraints, setManagedConstraints] = useState('')
  const [unmanagedConstraints, setUnmanagedConstraints] = useState('')
  const [sortOrder, setSortOrder] = useState('0')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setLevel(initial.level)
      setParentId(initial.parent_id ? String(initial.parent_id) : '')
      setCode(initial.code)
      setName(initial.name)
      setIntervalStart(initial.interval_start === null ? '' : String(initial.interval_start))
      setIntervalEnd(initial.interval_end === null ? '' : String(initial.interval_end))
      setIntervalUnit(initial.interval_unit ?? '')
      setTasks(initial.tasks)
      setPhaseKind(initial.phase_kind)
      setPlanningLevel(initial.planning_level)
      setManagedConstraints(initial.managed_constraints)
      setUnmanagedConstraints(initial.unmanaged_constraints)
      setSortOrder(String(initial.sort_order))
    } else {
      setLevel('phase')
      setParentId('')
      setCode('')
      setName('')
      setIntervalStart('')
      setIntervalEnd('')
      setIntervalUnit('time')
      setTasks('')
      setPhaseKind('regular')
      setPlanningLevel('operational')
      setManagedConstraints('')
      setUnmanagedConstraints('')
      setSortOrder('0')
    }
  }, [open, initial])

  const parentOptions = nodes.filter((node) => {
    if (initial && node.id === initial.id) return false
    if (level === 'phase') return node.level === 'trip_stage' || node.level === 'stage'
    return true
  })

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<PhaseHierarchyNode>(`/stage3/hierarchy/${initial.id}`, body)
        : api.post<PhaseHierarchyNode>(`/projects/${projectId}/stage3/hierarchy`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? `Элемент ${saved.code} обновлён` : `Элемент ${saved.code} добавлен`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить элемент иерархии'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim()) {
      setErrors(['Укажите наименование элемента иерархии'])
      return
    }
    saveMutation.mutate({
      code: code.trim() || null,
      level,
      parent_id: parentId ? Number(parentId) : null,
      name: name.trim(),
      interval_start: intervalStart.trim() === '' ? null : Number(intervalStart),
      interval_end: intervalEnd.trim() === '' ? null : Number(intervalEnd),
      interval_unit: intervalUnit || null,
      tasks: tasks.trim(),
      phase_kind: phaseKind,
      planning_level: planningLevel,
      managed_constraints: managedConstraints.trim(),
      unmanaged_constraints: unmanagedConstraints.trim(),
      sort_order: Number(sortOrder) || 0,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование элемента ${initial.code}` : 'Новый элемент иерархии'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.3. Стадия эксплуатации → этап рейса → фаза рейса. Потомки покрывают интервал
            родителя без пропусков и наложений.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>Проверьте форму</AlertTitle>
              <AlertDescription>
                <ul className="list-inside list-disc space-y-0.5">
                  {errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Уровень" htmlFor="hier-level" required>
              <Select
                id="hier-level"
                value={level}
                onChange={(event) => setLevel(event.target.value as HierarchyLevel)}
              >
                {HIERARCHY_LEVEL_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {HIERARCHY_LEVEL_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              label="Родитель"
              htmlFor="hier-parent"
              required={level === 'phase'}
              hint={level === 'phase' ? 'Родитель фазы – этап рейса или стадия.' : undefined}
            >
              <Select
                id="hier-parent"
                value={parentId}
                onChange={(event) => setParentId(event.target.value)}
              >
                <option value="">– нет –</option>
                {parentOptions.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.code} {node.name} ({HIERARCHY_LEVEL_LABELS[node.level]})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Код" htmlFor="hier-code" hint="Оставьте пустым для автоматической генерации.">
              <Input
                id="hier-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="И-01"
              />
            </FormField>
            <FormField label="Наименование" htmlFor="hier-name" required>
              <Input
                id="hier-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 md:grid-cols-4">
            <FormField label="Начало интервала" htmlFor="hier-start">
              <Input
                id="hier-start"
                type="number"
                step="any"
                value={intervalStart}
                onChange={(event) => setIntervalStart(event.target.value)}
              />
            </FormField>
            <FormField label="Конец интервала" htmlFor="hier-end">
              <Input
                id="hier-end"
                type="number"
                step="any"
                value={intervalEnd}
                onChange={(event) => setIntervalEnd(event.target.value)}
              />
            </FormField>
            <FormField label="Единица интервала" htmlFor="hier-unit">
              <Select
                id="hier-unit"
                value={intervalUnit}
                onChange={(event) => setIntervalUnit(event.target.value)}
              >
                <option value="">– не задана –</option>
                <option value="time">{INTERVAL_UNIT_LABELS.time}</option>
                <option value="distance">{INTERVAL_UNIT_LABELS.distance}</option>
              </Select>
            </FormField>
            <FormField label="Порядок сортировки" htmlFor="hier-order">
              <Input
                id="hier-order"
                type="number"
                min={0}
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)}
              />
            </FormField>
          </div>

          <FormField label="Состав задач" htmlFor="hier-tasks">
            <Textarea
              id="hier-tasks"
              rows={2}
              value={tasks}
              onChange={(event) => setTasks(event.target.value)}
            />
          </FormField>

          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Вид фазы" htmlFor="hier-kind">
              <Select
                id="hier-kind"
                value={phaseKind}
                onChange={(event) => setPhaseKind(event.target.value as PhaseKind)}
              >
                {PHASE_KIND_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {PHASE_KIND_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Уровень планирования" htmlFor="hier-planning">
              <Select
                id="hier-planning"
                value={planningLevel}
                onChange={(event) => setPlanningLevel(event.target.value as PlanningLevel)}
              >
                {PLANNING_LEVEL_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {PLANNING_LEVEL_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Управляемые ограничения" htmlFor="hier-managed">
              <Textarea
                id="hier-managed"
                rows={2}
                value={managedConstraints}
                onChange={(event) => setManagedConstraints(event.target.value)}
                placeholder="Загрузка, отправление, скорость"
              />
            </FormField>
            <FormField label="Неуправляемые ограничения" htmlFor="hier-unmanaged">
              <Textarea
                id="hier-unmanaged"
                rows={2}
                value={unmanagedConstraints}
                onChange={(event) => setUnmanagedConstraints(event.target.value)}
                placeholder="Погода, уровень, другие участники"
              />
            </FormField>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saveMutation.isPending}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить элемент
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface TreeNodeProps {
  node: PhaseHierarchyNode
  childrenByParent: Map<number | null, PhaseHierarchyNode[]>
  depth: number
  canEdit: boolean
  terms: Record<string, string>
  onEdit: (node: PhaseHierarchyNode) => void
  onDelete: (node: PhaseHierarchyNode) => void
}

function TreeNode({
  node,
  childrenByParent,
  depth,
  canEdit,
  terms,
  onEdit,
  onDelete,
}: TreeNodeProps) {
  const children = childrenByParent.get(node.id) ?? []
  const interval =
    node.interval_start !== null && node.interval_end !== null
      ? `${node.interval_start} – ${node.interval_end} ${node.interval_unit === 'distance' ? '(координата)' : '(время)'}`
      : '–'
  return (
    <li className="space-y-2">
      <div
        className="rounded-md border p-3"
        style={{ marginLeft: depth === 0 ? 0 : 16 }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{node.code}</span>
              <span className="text-sm font-medium">{node.name}</span>
              <Badge variant="secondary">{node.level_label}</Badge>
              {node.level === 'phase' ? (
                <Badge variant={node.phase_kind === 'regular' ? 'muted' : 'outline'}>
                  {node.phase_kind_label}
                </Badge>
              ) : null}
              <Badge variant="outline">{node.planning_level_label}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">Интервал: {interval}</p>
            {node.tasks ? <p className="text-sm">{node.tasks}</p> : null}
            {node.managed_constraints || node.unmanaged_constraints ? (
              <div className="grid gap-1 text-xs text-muted-foreground md:grid-cols-2">
                <p>Управляемые: {node.managed_constraints || '–'}</p>
                <p>Неуправляемые: {node.unmanaged_constraints || '–'}</p>
              </div>
            ) : null}
            {node.level === 'phase' ? (
              <p className="text-xs text-muted-foreground">
                {term(terms, 'phase')}: {node.name}
              </p>
            ) : null}
          </div>
          {canEdit ? (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Редактировать ${node.code}`}
                onClick={() => onEdit(node)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Удалить ${node.code}`}
                onClick={() => onDelete(node)}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ) : null}
        </div>
      </div>
      {children.length > 0 ? (
        <ul className="space-y-2">
          {children.map((child) => (
            <TreeNode
              key={child.id}
              node={child}
              childrenByParent={childrenByParent}
              depth={depth + 1}
              canEdit={canEdit}
              terms={terms}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

export function HierarchyTab({ projectId, canEdit, terms }: HierarchyTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<PhaseHierarchyNode | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<PhaseHierarchyNode | null>(null)

  const hierarchyQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'hierarchy'],
    queryFn: () =>
      api.get<PhaseHierarchyNode[]>(`/projects/${projectId}/stage3/hierarchy`),
  })

  const nodes = hierarchyQuery.data ?? []
  const idSet = new Set(nodes.map((node) => node.id))
  const childrenByParent = new Map<number | null, PhaseHierarchyNode[]>()
  for (const node of nodes) {
    const key = node.parent_id !== null && idSet.has(node.parent_id) ? node.parent_id : null
    const list = childrenByParent.get(key) ?? []
    list.push(node)
    childrenByParent.set(key, list)
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
  }
  const roots = childrenByParent.get(null) ?? []

  const deleteMutation = useMutation({
    mutationFn: (nodeId: number) => api.delete(`/stage3/hierarchy/${nodeId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Элемент иерархии удалён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить элемент иерархии',
      )
    },
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Иерархия стадий, этапов и фаз (форма 3.3)</h2>
          <p className="text-sm text-muted-foreground">
            Обязательно включите вспомогательные и нештатные фазы: они нужны для резервных
            состояний этапа 7. Интервалы потомков должны покрывать интервал родителя.
          </p>
        </div>
        {canEdit ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditing(null)
              setDialogOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Добавить элемент
          </Button>
        ) : null}
      </div>

      {roots.length === 0 ? (
        <Alert>
          <AlertTitle>Иерархия не заполнена</AlertTitle>
          <AlertDescription>
            Добавьте стадию эксплуатации, этап рейса и фазы. Внутри перехода фазы привязываются к
            маршруту.
          </AlertDescription>
        </Alert>
      ) : (
        <ul className="space-y-2">
          {roots.map((node) => (
            <TreeNode
              key={node.id}
              node={node}
              childrenByParent={childrenByParent}
              depth={0}
              canEdit={canEdit}
              terms={terms}
              onEdit={(item) => {
                setEditing(item)
                setDialogOpen(true)
              }}
              onDelete={(item) => setDeleteTarget(item)}
            />
          ))}
        </ul>
      )}

      <NodeDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        initial={editing}
        nodes={nodes}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить элемент иерархии?"
        description={
          deleteTarget
            ? `Элемент ${deleteTarget.code} «${deleteTarget.name}» будет удалён. Его потомки останутся без родителя.`
            : ''
        }
        confirmLabel="Удалить элемент"
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await deleteMutation.mutateAsync(deleteTarget.id)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
