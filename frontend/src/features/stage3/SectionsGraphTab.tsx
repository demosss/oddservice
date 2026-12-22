import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { term } from '@/lib/terms'
import type {
  NodeKind,
  RouteGraphEdge,
  RouteGraphNode,
  RouteSection,
  SectionCheckResult,
  TransportProfile,
} from '@/types'

import {
  NODE_KIND_LABELS,
  NODE_KIND_OPTIONS,
  formatCellValue,
  formatNumber,
  parseJsonObject,
  toJsonText,
} from './stage3'

interface SectionsGraphTabProps {
  projectId: number
  canEdit: boolean
  terms: Record<string, string>
  profile: TransportProfile | null
}

type SubTab = 'sections' | 'nodes' | 'edges'

function DialogErrors({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null
  return (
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
  )
}

interface SectionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: RouteSection | null
}

function SectionDialog({ open, onOpenChange, projectId, initial }: SectionDialogProps) {
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const [order, setOrder] = useState('0')
  const [firstCell, setFirstCell] = useState('1')
  const [lastCell, setLastCell] = useState('1')
  const [length, setLength] = useState('1000')
  const [designFactor, setDesignFactor] = useState('основной')
  const [mandatoryBoundary, setMandatoryBoundary] = useState(false)
  const [notes, setNotes] = useState('')
  const [attributesText, setAttributesText] = useState('{}')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setCode(initial.code)
      setOrder(String(initial.section_order))
      setFirstCell(String(initial.first_cell))
      setLastCell(String(initial.last_cell))
      setLength(String(initial.length))
      setDesignFactor(initial.design_factor)
      setMandatoryBoundary(initial.mandatory_boundary_points)
      setNotes(initial.notes)
      setAttributesText(toJsonText(initial.attributes))
    } else {
      setCode('')
      setOrder('0')
      setFirstCell('1')
      setLastCell('1')
      setLength('1000')
      setDesignFactor('основной')
      setMandatoryBoundary(false)
      setNotes('')
      setAttributesText('{\n  "depth": {"tolerance": 5},\n  "type": "фарватер"\n}')
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<RouteSection>(`/stage3/sections/${initial.id}`, body)
        : api.post<RouteSection>(`/projects/${projectId}/stage3/sections`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? `Участок ${saved.code} обновлён` : `Участок ${saved.code} добавлен`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить участок'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const attributes = parseJsonObject(attributesText)
    if (attributes === null) {
      setErrors(['Атрибуты участка должны быть корректным JSON-объектом'])
      return
    }
    saveMutation.mutate({
      code: code.trim() || null,
      section_order: Number(order) || 0,
      first_cell: Number(firstCell) || 0,
      last_cell: Number(lastCell) || 0,
      length: Number(length) || 0,
      attributes,
      mandatory_boundary_points: mandatoryBoundary,
      design_factor: designFactor.trim() || 'основной',
      notes: notes.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование участка ${initial.code}` : 'Новый однородный участок'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.5. Участок однороден, если размах каждого числового параметра не больше
            допуска, категориальные параметры постоянны, длина не меньше l_min и внутри нет
            обязательных точек.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <DialogErrors errors={errors} />
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Код" htmlFor="section-code" hint="Пусто – автоматически УЧ-01.">
              <Input id="section-code" value={code} onChange={(event) => setCode(event.target.value)} />
            </FormField>
            <FormField label="Порядок" htmlFor="section-order">
              <Input
                id="section-order"
                type="number"
                min={0}
                value={order}
                onChange={(event) => setOrder(event.target.value)}
              />
            </FormField>
            <FormField label="Расчётный фактор" htmlFor="section-factor">
              <Input
                id="section-factor"
                value={designFactor}
                onChange={(event) => setDesignFactor(event.target.value)}
              />
            </FormField>
            <FormField label="Первая ячейка" htmlFor="section-first" required>
              <Input
                id="section-first"
                type="number"
                min={1}
                value={firstCell}
                onChange={(event) => setFirstCell(event.target.value)}
              />
            </FormField>
            <FormField label="Последняя ячейка" htmlFor="section-last" required>
              <Input
                id="section-last"
                type="number"
                min={1}
                value={lastCell}
                onChange={(event) => setLastCell(event.target.value)}
              />
            </FormField>
            <FormField label="Длина" htmlFor="section-length" required>
              <Input
                id="section-length"
                type="number"
                step="any"
                value={length}
                onChange={(event) => setLength(event.target.value)}
              />
            </FormField>
          </div>

          <FormField
            label="Атрибуты участка (JSON)"
            htmlFor="section-attributes"
            hint={'Допуски и безразмерные признаки: {"depth": {"tolerance": 5}, "type": "фарватер", "width_rel": {"value": 1.5}}.'}
          >
            <Textarea
              id="section-attributes"
              rows={6}
              className="font-mono text-xs"
              value={attributesText}
              onChange={(event) => setAttributesText(event.target.value)}
            />
          </FormField>

          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={mandatoryBoundary}
              onChange={(event) => setMandatoryBoundary(event.target.checked)}
            />
            Обязательные точки на границах участка
          </label>

          <FormField label="Примечания" htmlFor="section-notes">
            <Textarea
              id="section-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saveMutation.isPending}>
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить участок
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface NodeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: RouteGraphNode | null
  nodeTypes: string[]
}

function NodeDialog({ open, onOpenChange, projectId, initial, nodeTypes }: NodeDialogProps) {
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const [kind, setKind] = useState<NodeKind>('place')
  const [nodeType, setNodeType] = useState('')
  const [name, setName] = useState('')
  const [attributesText, setAttributesText] = useState('{}')
  const [obstacleBasis, setObstacleBasis] = useState('')
  const [source, setSource] = useState('')
  const [sourceDate, setSourceDate] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setCode(initial.code)
      setKind(initial.kind)
      setNodeType(initial.node_type)
      setName(initial.name)
      setAttributesText(toJsonText(initial.attributes))
      setObstacleBasis(initial.obstacle_basis)
      setSource(initial.source)
      setSourceDate(initial.source_date ?? '')
    } else {
      setCode('')
      setKind('place')
      setNodeType(nodeTypes[0] ?? '')
      setName('')
      setAttributesText('{}')
      setObstacleBasis('')
      setSource('')
      setSourceDate('')
    }
  }, [open, initial, nodeTypes])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<RouteGraphNode>(`/stage3/route-nodes/${initial.id}`, body)
        : api.post<RouteGraphNode>(`/projects/${projectId}/stage3/route-nodes`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? `Узел ${saved.code} обновлён` : `Узел ${saved.code} добавлен`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить узел'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const attributes = parseJsonObject(attributesText)
    if (attributes === null) {
      setErrors(['Атрибуты узла должны быть корректным JSON-объектом'])
      return
    }
    saveMutation.mutate({
      code: code.trim() || null,
      kind,
      node_type: nodeType.trim(),
      name: name.trim(),
      attributes,
      obstacle_basis: obstacleBasis.trim(),
      source: source.trim(),
      source_date: sourceDate || null,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование узла ${initial.code}` : 'Новый узел графа'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.6. Объект, который хотя бы при одном расчётном факторе ограничивает
            движение или требует внешней службы, является узлом-препятствием.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <DialogErrors errors={errors} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Код" htmlFor="node-code" hint="Пусто – автоматически УЗ-01.">
              <Input id="node-code" value={code} onChange={(event) => setCode(event.target.value)} />
            </FormField>
            <FormField label="Вид узла" htmlFor="node-kind" required>
              <Select id="node-kind" value={kind} onChange={(event) => setKind(event.target.value as NodeKind)}>
                {NODE_KIND_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {NODE_KIND_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Тип узла" htmlFor="node-type" required>
              <Input
                id="node-type"
                list="node-type-options"
                value={nodeType}
                onChange={(event) => setNodeType(event.target.value)}
              />
            </FormField>
            <FormField label="Наименование" htmlFor="node-name" required>
              <Input id="node-name" value={name} onChange={(event) => setName(event.target.value)} />
            </FormField>
          </div>
          <datalist id="node-type-options">
            {nodeTypes.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>

          <FormField
            label="Атрибуты при расчётных значениях фактора (JSON)"
            htmlFor="node-attributes"
            hint={'Например, {"C1.depth": 10} или {"C1.depth": {"основной": 10, "высокий": 14}}.'}
          >
            <Textarea
              id="node-attributes"
              rows={4}
              className="font-mono text-xs"
              value={attributesText}
              onChange={(event) => setAttributesText(event.target.value)}
            />
          </FormField>

          <FormField
            label="Основание для узла-препятствия"
            htmlFor="node-basis"
            required={kind === 'obstacle'}
          >
            <Textarea
              id="node-basis"
              rows={2}
              value={obstacleBasis}
              onChange={(event) => setObstacleBasis(event.target.value)}
              placeholder="При каком расчётном факторе объект ограничивает движение"
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Источник" htmlFor="node-source">
              <Input id="node-source" value={source} onChange={(event) => setSource(event.target.value)} />
            </FormField>
            <FormField label="Дата источника" htmlFor="node-source-date">
              <Input
                id="node-source-date"
                type="date"
                value={sourceDate}
                onChange={(event) => setSourceDate(event.target.value)}
              />
            </FormField>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saveMutation.isPending}>
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить узел
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface EdgeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: RouteGraphEdge | null
  nodes: RouteGraphNode[]
  sections: RouteSection[]
  sectionTypes: string[]
}

function EdgeDialog({
  open,
  onOpenChange,
  projectId,
  initial,
  nodes,
  sections,
  sectionTypes,
}: EdgeDialogProps) {
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const [fromNodeId, setFromNodeId] = useState('')
  const [toNodeId, setToNodeId] = useState('')
  const [sectionId, setSectionId] = useState('')
  const [edgeType, setEdgeType] = useState('')
  const [designFactor, setDesignFactor] = useState('основной')
  const [length, setLength] = useState('')
  const [attributesText, setAttributesText] = useState('{}')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setCode(initial.code)
      setFromNodeId(String(initial.from_node_id))
      setToNodeId(String(initial.to_node_id))
      setSectionId(initial.section_id ? String(initial.section_id) : '')
      setEdgeType(initial.edge_type)
      setDesignFactor(initial.design_factor)
      setLength(initial.length === null ? '' : String(initial.length))
      setAttributesText(toJsonText(initial.attributes))
    } else {
      setCode('')
      setFromNodeId(nodes[0] ? String(nodes[0].id) : '')
      setToNodeId(nodes[1] ? String(nodes[1].id) : nodes[0] ? String(nodes[0].id) : '')
      setSectionId('')
      setEdgeType(sectionTypes[0] ?? '')
      setDesignFactor('основной')
      setLength('')
      setAttributesText('{}')
    }
  }, [open, initial, nodes, sectionTypes])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<RouteGraphEdge>(`/stage3/route-edges/${initial.id}`, body)
        : api.post<RouteGraphEdge>(`/projects/${projectId}/stage3/route-edges`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? `Ребро ${saved.code} обновлено` : `Ребро ${saved.code} добавлено`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить ребро'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const attributes = parseJsonObject(attributesText)
    if (attributes === null) {
      setErrors(['Атрибуты ребра должны быть корректным JSON-объектом'])
      return
    }
    if (!fromNodeId || !toNodeId) {
      setErrors(['Укажите начальный и конечный узлы'])
      return
    }
    saveMutation.mutate({
      code: code.trim() || null,
      from_node_id: Number(fromNodeId),
      to_node_id: Number(toNodeId),
      section_id: sectionId ? Number(sectionId) : null,
      edge_type: edgeType.trim(),
      design_factor: designFactor.trim() || 'основной',
      length: length.trim() === '' ? null : Number(length),
      attributes,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование ребра ${initial.code}` : 'Новое ребро графа'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.6. Ребро соединяет узлы участком пути и задаёт тип участка и его параметры при
            каждом расчётном факторе.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <DialogErrors errors={errors} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Код" htmlFor="edge-code" hint="Пусто – автоматически РБ-01.">
              <Input id="edge-code" value={code} onChange={(event) => setCode(event.target.value)} />
            </FormField>
            <FormField label="Начальный узел (от)" htmlFor="edge-from" required>
              <Select id="edge-from" value={fromNodeId} onChange={(event) => setFromNodeId(event.target.value)}>
                <option value="">– выберите –</option>
                {nodes.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.code} {node.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Конечный узел (к)" htmlFor="edge-to" required>
              <Select id="edge-to" value={toNodeId} onChange={(event) => setToNodeId(event.target.value)}>
                <option value="">– выберите –</option>
                {nodes.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.code} {node.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Участок" htmlFor="edge-section" hint="Необязательно; связывает ребро с участком формы 3.5.">
              <Select id="edge-section" value={sectionId} onChange={(event) => setSectionId(event.target.value)}>
                <option value="">– не указан –</option>
                {sections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.code} (ячейки {section.first_cell}–{section.last_cell})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Тип участка" htmlFor="edge-type" required>
              <Input
                id="edge-type"
                list="edge-type-options"
                value={edgeType}
                onChange={(event) => setEdgeType(event.target.value)}
              />
            </FormField>
            <FormField label="Расчётный фактор" htmlFor="edge-factor">
              <Input
                id="edge-factor"
                value={designFactor}
                onChange={(event) => setDesignFactor(event.target.value)}
              />
            </FormField>
            <FormField label="Длина" htmlFor="edge-length">
              <Input
                id="edge-length"
                type="number"
                step="any"
                value={length}
                onChange={(event) => setLength(event.target.value)}
              />
            </FormField>
          </div>
          <datalist id="edge-type-options">
            {sectionTypes.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>

          <FormField
            label="Атрибуты при расчётных значениях фактора (JSON)"
            htmlFor="edge-attributes"
          >
            <Textarea
              id="edge-attributes"
              rows={4}
              className="font-mono text-xs"
              value={attributesText}
              onChange={(event) => setAttributesText(event.target.value)}
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saveMutation.isPending}>
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить ребро
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function SectionsGraphTab({
  projectId,
  canEdit,
  terms,
  profile,
}: SectionsGraphTabProps) {
  const queryClient = useQueryClient()
  const [subTab, setSubTab] = useState<SubTab>('sections')
  const [checkResult, setCheckResult] = useState<SectionCheckResult | null>(null)
  const [sectionDialogOpen, setSectionDialogOpen] = useState(false)
  const [editingSection, setEditingSection] = useState<RouteSection | null>(null)
  const [deleteSection, setDeleteSection] = useState<RouteSection | null>(null)
  const [nodeDialogOpen, setNodeDialogOpen] = useState(false)
  const [editingNode, setEditingNode] = useState<RouteGraphNode | null>(null)
  const [deleteNode, setDeleteNode] = useState<RouteGraphNode | null>(null)
  const [edgeDialogOpen, setEdgeDialogOpen] = useState(false)
  const [editingEdge, setEditingEdge] = useState<RouteGraphEdge | null>(null)
  const [deleteEdge, setDeleteEdge] = useState<RouteGraphEdge | null>(null)

  const sectionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'sections'],
    queryFn: () => api.get<RouteSection[]>(`/projects/${projectId}/stage3/sections`),
  })
  const nodesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'route-nodes'],
    queryFn: () => api.get<RouteGraphNode[]>(`/projects/${projectId}/stage3/route-nodes`),
  })
  const edgesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'route-edges'],
    queryFn: () => api.get<RouteGraphEdge[]>(`/projects/${projectId}/stage3/route-edges`),
  })

  const sections = useMemo(() => sectionsQuery.data ?? [], [sectionsQuery.data])
  const nodes = useMemo(() => nodesQuery.data ?? [], [nodesQuery.data])
  const edges = useMemo(() => edgesQuery.data ?? [], [edgesQuery.data])
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])
  const sectionById = useMemo(
    () => new Map(sections.map((section) => [section.id, section])),
    [sections],
  )
  const protocolByCode = useMemo(() => {
    const map = new Map<string, SectionCheckResult['sections'][number]>()
    for (const item of checkResult?.sections ?? []) map.set(item.code, item)
    return map
  }, [checkResult])

  const checkMutation = useMutation({
    mutationFn: () =>
      api.post<SectionCheckResult>(`/projects/${projectId}/stage3/sections/check`),
    onSuccess: (result) => {
      setCheckResult(result)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      if (result.homogeneous_all && result.k_ok && result.coverage_ok) {
        toast.success(`Проверка пройдена: K = ${result.k} ≤ K_max = ${result.k_max}`)
      } else {
        toast.warning('Проверка выявила замечания. Смотрите протокол формы 3.5')
      }
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось проверить однородность',
      )
    },
  })

  const deleteSectionMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage3/sections/${id}`),
    onSuccess: () => {
      setDeleteSection(null)
      toast.success('Участок удалён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
    },
    onError: (error) => {
      setDeleteSection(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить участок')
    },
  })
  const deleteNodeMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage3/route-nodes/${id}`),
    onSuccess: () => {
      setDeleteNode(null)
      toast.success('Узел удалён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
    },
    onError: (error) => {
      setDeleteNode(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить узел')
    },
  })
  const deleteEdgeMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage3/route-edges/${id}`),
    onSuccess: () => {
      setDeleteEdge(null)
      toast.success('Ребро удалено')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
    },
    onError: (error) => {
      setDeleteEdge(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить ребро')
    },
  })

  const nodeTypes = profile?.config.node_templates ?? []
  const sectionTypes = profile?.config.section_templates ?? []

  const sectionColumns: DataTableColumn<RouteSection>[] = [
    {
      key: 'code',
      header: 'Участок',
      render: (row) => (
        <div className="space-y-0.5">
          <p className="font-mono text-xs">{row.code}</p>
          <p className="text-xs text-muted-foreground">Порядок: {row.section_order}</p>
        </div>
      ),
      sortValue: (row) => row.code,
    },
    {
      key: 'cells',
      header: 'Первая и последняя ячейки',
      render: (row) => `${row.first_cell} – ${row.last_cell}`,
      sortValue: (row) => row.first_cell,
    },
    {
      key: 'length',
      header: 'Длина',
      render: (row) => formatNumber(row.length, 1),
      sortValue: (row) => row.length,
    },
    {
      key: 'ratios',
      header: 'Отношение «размах / допуск» по атрибутам',
      render: (row) => {
        const protocol = protocolByCode.get(row.code)
        if (protocol) {
          const entries = [
            ...Object.entries(protocol.ratios).map(([code, ratio]) => `${code}: ${ratio ?? '–'}`),
            ...Object.entries(protocol.categorical).map(([code, constant]) =>
              `${code}: ${constant ? 'постоянен' : 'изменяется'}`,
            ),
          ]
          return <span className="text-xs">{entries.length > 0 ? entries.join('; ') : '–'}</span>
        }
        const attrEntries = Object.entries(row.attributes)
          .filter(([, value]) => value && typeof value === 'object' && 'tolerance' in value)
          .map(([code, value]) => `${code}: допуск ${String((value as Record<string, unknown>).tolerance)}`)
        return <span className="text-xs">{attrEntries.length > 0 ? attrEntries.join('; ') : '–'}</span>
      },
    },
    {
      key: 'mandatory',
      header: 'Обязательные точки на границах',
      render: (row) => (row.mandatory_boundary_points ? 'Да' : 'Нет'),
      sortValue: (row) => (row.mandatory_boundary_points ? 1 : 0),
    },
    {
      key: 'factor',
      header: 'Расчётное значение фактора',
      render: (row) => (
        <div className="space-y-0.5">
          <p className="text-sm">{row.design_factor}</p>
          {Object.keys(row.attributes).length > 0 ? (
            <p className="text-xs text-muted-foreground">
              {Object.entries(row.attributes)
                .map(([code, value]) => `${code}: ${formatCellValue(value)}`)
                .join('; ')}
            </p>
          ) : null}
        </div>
      ),
      sortValue: (row) => row.design_factor,
    },
    {
      key: 'homogeneous',
      header: 'Вывод',
      render: (row) =>
        row.homogeneous ? (
          <Badge>Однороден</Badge>
        ) : (
          <Badge variant="destructive">Не подтверждён</Badge>
        ),
      sortValue: (row) => (row.homogeneous ? 1 : 0),
    },
  ]

  if (canEdit) {
    sectionColumns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Редактировать участок ${row.code}`}
            onClick={() => {
              setEditingSection(row)
              setSectionDialogOpen(true)
            }}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить участок ${row.code}`}
            onClick={() => setDeleteSection(row)}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    })
  }

  const nodeColumns: DataTableColumn<RouteGraphNode>[] = [
    {
      key: 'code',
      header: 'Код',
      render: (row) => <span className="font-mono text-xs">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'kind',
      header: 'Вид',
      render: (row) => <Badge variant={row.kind === 'obstacle' ? 'destructive' : 'secondary'}>{row.kind_label}</Badge>,
      sortValue: (row) => row.kind,
    },
    {
      key: 'type',
      header: 'Тип',
      render: (row) => row.node_type,
      sortValue: (row) => row.node_type,
    },
    {
      key: 'name',
      header: 'Наименование',
      render: (row) => row.name,
      sortValue: (row) => row.name,
    },
    {
      key: 'attributes',
      header: 'Атрибуты при расчётных значениях фактора',
      render: (row) => (
        <span className="text-xs">
          {Object.keys(row.attributes).length > 0 ? formatCellValue(row.attributes) : '–'}
        </span>
      ),
    },
    {
      key: 'basis',
      header: 'Основание для узла-препятствия',
      render: (row) => row.obstacle_basis || '–',
      sortValue: (row) => row.obstacle_basis,
    },
    {
      key: 'source',
      header: 'Источник и дата',
      render: (row) => (
        <div className="space-y-0.5 text-xs">
          <p>{row.source || '–'}</p>
          <p className="text-muted-foreground">{row.source_date || '–'}</p>
        </div>
      ),
    },
  ]
  if (canEdit) {
    nodeColumns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Редактировать узел ${row.code}`}
            onClick={() => {
              setEditingNode(row)
              setNodeDialogOpen(true)
            }}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить узел ${row.code}`}
            onClick={() => setDeleteNode(row)}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    })
  }

  const edgeColumns: DataTableColumn<RouteGraphEdge>[] = [
    {
      key: 'code',
      header: 'Код',
      render: (row) => <span className="font-mono text-xs">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'fromto',
      header: 'Связь «от → к»',
      render: (row) => {
        const from = nodeById.get(row.from_node_id)
        const to = nodeById.get(row.to_node_id)
        return (
          <span className="text-sm">
            {from ? `${from.code} ${from.name}` : row.from_node_id} →{' '}
            {to ? `${to.code} ${to.name}` : row.to_node_id}
          </span>
        )
      },
      sortValue: (row) => `${row.from_node_id}-${row.to_node_id}`,
    },
    {
      key: 'type',
      header: 'Тип',
      render: (row) => row.edge_type,
      sortValue: (row) => row.edge_type,
    },
    {
      key: 'section',
      header: 'Участок',
      render: (row) => {
        const section = row.section_id ? sectionById.get(row.section_id) : undefined
        return section ? section.code : '–'
      },
      sortValue: (row) => row.section_id ?? 0,
    },
    {
      key: 'factor',
      header: 'Расчётный фактор',
      render: (row) => row.design_factor,
      sortValue: (row) => row.design_factor,
    },
    {
      key: 'length',
      header: 'Длина',
      render: (row) => (row.length === null ? '–' : formatNumber(row.length, 1)),
      sortValue: (row) => row.length ?? 0,
    },
    {
      key: 'attributes',
      header: 'Атрибуты при расчётных значениях фактора',
      render: (row) => (
        <span className="text-xs">
          {Object.keys(row.attributes).length > 0 ? formatCellValue(row.attributes) : '–'}
        </span>
      ),
    },
  ]
  if (canEdit) {
    edgeColumns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Редактировать ребро ${row.code}`}
            onClick={() => {
              setEditingEdge(row)
              setEdgeDialogOpen(true)
            }}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить ребро ${row.code}`}
            onClick={() => setDeleteEdge(row)}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    })
  }

  if (sectionsQuery.isLoading || nodesQuery.isLoading || edgesQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Участки и граф"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {(
          [
            ['sections', `Однородные участки (форма 3.5)`],
            ['nodes', 'Узлы графа (форма 3.6)'],
            ['edges', 'Рёбра графа (форма 3.6)'],
          ] as [SubTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subTab === key}
            onClick={() => setSubTab(key)}
            className={
              subTab === key
                ? 'rounded-md bg-background px-3 py-2 text-sm font-medium shadow-sm'
                : 'rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground'
            }
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'sections' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">
                Разбиение {term(terms, 'route')} на однородные участки (форма 3.5)
              </h2>
              <p className="text-sm text-muted-foreground">
                Проверка 3.5а: покрытие {term(terms, 'route')} без разрывов и наложений,
                однородность и K ≤ K_max.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canEdit ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => checkMutation.mutate()}
                  disabled={checkMutation.isPending || sections.length === 0}
                >
                  {checkMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  Проверить однородность
                </Button>
              ) : null}
              {canEdit ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditingSection(null)
                    setSectionDialogOpen(true)
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Добавить участок
                </Button>
              ) : null}
            </div>
          </div>

          {checkResult ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Протокол проверки 3.5а</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge variant={checkResult.k_ok ? 'default' : 'destructive'}>
                    K = {checkResult.k} {checkResult.k_ok ? '≤' : '>'} K_max = {checkResult.k_max}
                  </Badge>
                  <Badge variant={checkResult.homogeneous_all ? 'default' : 'destructive'}>
                    {checkResult.homogeneous_all ? 'Все участки однородны' : 'Есть неоднородные участки'}
                  </Badge>
                  <Badge variant={checkResult.coverage_ok ? 'default' : 'destructive'}>
                    {checkResult.coverage_ok ? 'Покрытие без разрывов' : 'Покрытие нарушено'}
                  </Badge>
                </div>
                {checkResult.sections
                  .filter((item) => !item.homogeneous)
                  .map((item) => (
                    <Alert key={item.code} variant="destructive">
                      <AlertTitle>{item.code}</AlertTitle>
                      <AlertDescription>
                        <ul className="list-inside list-disc space-y-0.5">
                          {item.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  ))}
                {checkResult.coverage.map((item) => (
                  <div key={item.factor} className="rounded-md border px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">Фактор: {item.factor}</span>
                      <Badge variant={item.ok ? 'default' : 'destructive'}>
                        {item.ok ? 'Покрыт' : 'Есть замечания'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Покрыто ячеек: {item.covered_cells.length} из {item.cell_numbers.length}.
                      {item.uncovered_cells.length > 0
                        ? ` Не покрыты: ${item.uncovered_cells.join(', ')}.`
                        : ''}
                      {item.overlap_cells.length > 0
                        ? ` Перекрытия: ${item.overlap_cells.join(', ')}.`
                        : ''}
                      {item.extra_cells.length > 0
                        ? ` Лишние ячейки: ${item.extra_cells.join(', ')}.`
                        : ''}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          <DataTable
            data={sections}
            columns={sectionColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по участкам…"
            searchValue={(row) => `${row.code} ${row.design_factor} ${row.notes}`}
            emptyTitle="Однородные участки не заданы"
            emptyDescription="Добавьте участки, затем нажмите «Проверить однородность»."
            minWidthClassName="min-w-[1200px]"
          />
        </div>
      ) : null}

      {subTab === 'nodes' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Узлы графа {term(terms, 'route')} (форма 3.6)</h2>
              <p className="text-sm text-muted-foreground">
                Узлы-места, узлы-препятствия и путевые точки. Правило узлов проверяется на всём
                наборе расчётных факторов.
              </p>
            </div>
            {canEdit ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingNode(null)
                  setNodeDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Добавить узел
              </Button>
            ) : null}
          </div>
          <DataTable
            data={nodes}
            columns={nodeColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по узлам…"
            searchValue={(row) => `${row.code} ${row.node_type} ${row.name} ${row.obstacle_basis}`}
            emptyTitle="Узлы графа не заданы"
            emptyDescription="Добавьте узлы-места, узлы-препятствия и путевые точки."
            minWidthClassName="min-w-[1100px]"
          />
        </div>
      ) : null}

      {subTab === 'edges' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Рёбра графа {term(terms, 'route')} (форма 3.6)</h2>
              <p className="text-sm text-muted-foreground">
                Участки-рёбра соединяют узлы и задают тип {term(terms, 'route_section')} и его
                параметры.
              </p>
            </div>
            {canEdit ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingEdge(null)
                  setEdgeDialogOpen(true)
                }}
                disabled={nodes.length === 0}
              >
                <Plus className="h-4 w-4" />
                Добавить ребро
              </Button>
            ) : null}
          </div>
          {nodes.length === 0 ? (
            <Alert>
              <AlertTitle>Сначала добавьте узлы</AlertTitle>
              <AlertDescription>
                Ребро соединяет два узла. Добавьте узлы на вкладке «Узлы графа».
              </AlertDescription>
            </Alert>
          ) : (
            <DataTable
              data={edges}
              columns={edgeColumns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по рёбрам…"
              searchValue={(row) => `${row.code} ${row.edge_type} ${row.design_factor}`}
              emptyTitle="Рёбра графа не заданы"
              emptyDescription="Соедините узлы участками пути."
              minWidthClassName="min-w-[1000px]"
            />
          )}
        </div>
      ) : null}

      <SectionDialog
        open={sectionDialogOpen}
        onOpenChange={setSectionDialogOpen}
        projectId={projectId}
        initial={editingSection}
      />
      <NodeDialog
        open={nodeDialogOpen}
        onOpenChange={setNodeDialogOpen}
        projectId={projectId}
        initial={editingNode}
        nodeTypes={nodeTypes}
      />
      <EdgeDialog
        open={edgeDialogOpen}
        onOpenChange={setEdgeDialogOpen}
        projectId={projectId}
        initial={editingEdge}
        nodes={nodes}
        sections={sections}
        sectionTypes={sectionTypes}
      />

      <ConfirmDialog
        open={deleteSection !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteSection(null)
        }}
        title="Удалить участок?"
        description={deleteSection ? `Участок ${deleteSection.code} будет удалён.` : ''}
        confirmLabel="Удалить участок"
        onConfirm={async () => {
          if (!deleteSection) return
          try {
            await deleteSectionMutation.mutateAsync(deleteSection.id)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
      <ConfirmDialog
        open={deleteNode !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteNode(null)
        }}
        title="Удалить узел графа?"
        description={
          deleteNode
            ? `Узел ${deleteNode.code} «${deleteNode.name}» и связанные с ним рёбра будут удалены.`
            : ''
        }
        confirmLabel="Удалить узел"
        onConfirm={async () => {
          if (!deleteNode) return
          try {
            await deleteNodeMutation.mutateAsync(deleteNode.id)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
      <ConfirmDialog
        open={deleteEdge !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteEdge(null)
        }}
        title="Удалить ребро графа?"
        description={deleteEdge ? `Ребро ${deleteEdge.code} будет удалено.` : ''}
        confirmLabel="Удалить ребро"
        onConfirm={async () => {
          if (!deleteEdge) return
          try {
            await deleteEdgeMutation.mutateAsync(deleteEdge.id)
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </div>
  )
}
