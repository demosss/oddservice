import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Pencil, Plus, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type {
  Stage10ArgumentChecks,
  Stage10ArgumentNode,
  Stage10Confidence,
} from '@/types'

import {
  AGGREGATION_LABELS,
  AGGREGATION_OPTIONS,
  EVIDENCE_CLASS_LABELS,
  EVIDENCE_CLASS_OPTIONS,
  NODE_TYPE_LABELS,
  NODE_TYPE_OPTIONS,
  formatJson,
  formatNumber,
  nodeTypeClass,
  parseList,
} from './stage10'

export interface ArgumentTreeProps {
  nodes: Stage10ArgumentNode[]
  confidences: Record<string, number>
}

export function ArgumentTree({ nodes, confidences }: ArgumentTreeProps) {
  const ordered = useMemo(
    () => [...nodes].sort((a, b) => a.level - b.level || a.code.localeCompare(b.code, 'ru')),
    [nodes],
  )
  if (!ordered.length) {
    return (
      <p className="text-sm text-muted-foreground">
        Вершины аргумента не заданы. Начните с главной цели G0 и стратегии S0.
      </p>
    )
  }
  return (
    <ul className="space-y-2" data-testid="argument-tree">
      {ordered.map((node) => {
        const confidence = confidences[node.code] ?? node.confidence
        return (
          <li
            key={node.id}
            data-testid={`argument-node-${node.code}`}
            className="rounded-lg border px-3 py-2"
            style={{ marginLeft: `${Math.min(node.level, 8) * 20}px` }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono">
                {node.code}
              </Badge>
              <Badge className={nodeTypeClass(node.node_type)}>
                {node.node_type_label || NODE_TYPE_LABELS[node.node_type] || node.node_type}
              </Badge>
              {node.evidence_class ? (
                <Badge variant="muted">
                  {node.evidence_class} · {node.evidence_class_label || EVIDENCE_CLASS_LABELS[node.evidence_class]}
                </Badge>
              ) : null}
              <span className="ml-auto text-xs text-muted-foreground" data-testid={`confidence-${node.code}`}>
                c = {formatNumber(confidence, 3)}
              </span>
            </div>
            {node.statement ? <p className="mt-1.5 text-sm">{node.statement}</p> : null}
            {node.supported_by.length ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Подкрепляется: <span className="font-mono">{node.supported_by.join(', ')}</span>
              </p>
            ) : null}
            {node.in_context_of.length ? (
              <p className="text-xs text-muted-foreground">
                В контексте: <span className="font-mono">{node.in_context_of.join(', ')}</span>
              </p>
            ) : null}
            {node.aggregation && node.aggregation !== 'none' ? (
              <p className="text-xs text-muted-foreground">
                Агрегирование: {node.aggregation_label || AGGREGATION_LABELS[node.aggregation]}
              </p>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

interface NodeFormState {
  code: string
  node_type: string
  statement: string
  level: string
  supported_by: string
  in_context_of: string
  aggregation: string
  confidence: string
  confidence_justification: string
  evidence_class: string
  evidence_ref: string
  notes: string
}

function formFromNode(node: Stage10ArgumentNode | null): NodeFormState {
  return {
    code: node?.code ?? '',
    node_type: node?.node_type ?? 'goal',
    statement: node?.statement ?? '',
    level: String(node?.level ?? 0),
    supported_by: (node?.supported_by ?? []).join(', '),
    in_context_of: (node?.in_context_of ?? []).join(', '),
    aggregation: node?.aggregation ?? 'independent',
    confidence: node?.confidence !== null && node?.confidence !== undefined ? String(node.confidence) : '',
    confidence_justification: node?.confidence_justification ?? '',
    evidence_class: node?.evidence_class ?? '',
    evidence_ref: formatJson(node?.evidence_ref),
    notes: node?.notes ?? '',
  }
}

interface ArgumentTabProps {
  projectId: number
  canEdit: boolean
}

export function ArgumentTab({ projectId, canEdit }: ArgumentTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage10ArgumentNode | null>(null)
  const [deleting, setDeleting] = useState<Stage10ArgumentNode | null>(null)
  const [form, setForm] = useState<NodeFormState>(() => formFromNode(null))
  const [error, setError] = useState<string | null>(null)

  const nodesQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'argument-nodes'],
    queryFn: () => api.get<Stage10ArgumentNode[]>(`/projects/${projectId}/stage10/argument-nodes`),
  })
  const checksQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'argument-checks'],
    queryFn: () => api.get<Stage10ArgumentChecks>(`/projects/${projectId}/stage10/argument/checks`),
  })
  const confidenceQuery = useQuery({
    queryKey: ['project', projectId, 'stage10', 'argument-confidence'],
    queryFn: () => api.get<Stage10Confidence>(`/projects/${projectId}/stage10/argument/confidence`),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage10'] })
  }

  const openCreate = () => {
    setEditing(null)
    setForm(formFromNode(null))
    setError(null)
    setDialogOpen(true)
  }

  const openEdit = (node: Stage10ArgumentNode) => {
    setEditing(node)
    setForm(formFromNode(node))
    setError(null)
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      let evidenceRef: unknown = null
      if (form.evidence_ref.trim()) {
        try {
          evidenceRef = JSON.parse(form.evidence_ref)
        } catch {
          evidenceRef = form.evidence_ref.trim()
        }
      }
      const payload = {
        code: form.code.trim(),
        node_type: form.node_type,
        statement: form.statement.trim(),
        level: Number(form.level || 0),
        supported_by: parseList(form.supported_by),
        in_context_of: parseList(form.in_context_of),
        aggregation: form.aggregation,
        confidence: form.confidence.trim() === '' ? null : Number(form.confidence),
        confidence_justification: form.confidence_justification.trim(),
        evidence_class: form.evidence_class || null,
        evidence_ref: evidenceRef,
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage10ArgumentNode>(
          `/projects/${projectId}/stage10/argument-nodes/${editing.id}`,
          payload,
        )
      }
      return api.post<Stage10ArgumentNode>(`/projects/${projectId}/stage10/argument-nodes`, payload)
    },
    onSuccess: () => {
      invalidate()
      setDialogOpen(false)
      toast.success(editing ? 'Вершина аргумента обновлена' : 'Вершина аргумента добавлена')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить вершину'
      setError(message)
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (node: Stage10ArgumentNode) =>
      api.delete(`/projects/${projectId}/stage10/argument-nodes/${node.id}`),
    onSuccess: () => {
      invalidate()
      setDeleting(null)
      toast.success('Вершина аргумента удалена')
    },
    onError: (cause) => {
      setDeleting(null)
      toast.error(cause instanceof ApiError ? cause.message : 'Не удалось удалить вершину')
    },
  })

  const update = <K extends keyof NodeFormState>(key: K, value: NodeFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  if (nodesQuery.isLoading) return <Skeleton className="h-64 w-full" />
  if (nodesQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить аргумент безопасности</AlertTitle>
        <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
      </Alert>
    )
  }

  const nodes = nodesQuery.data ?? []
  const checks = checksQuery.data
  const confidence = confidenceQuery.data

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">Структура аргумента (форма 10.1)</CardTitle>
            <CardDescription>
              Главная цель G0, стратегия S0, цели G1–G3, контексты, допущения и свидетельства. Уровень задаёт глубину
              дерева, связи подкрепления ведут на больший уровень.
            </CardDescription>
          </div>
          {canEdit ? (
            <Button onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" />
              Добавить вершину
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <ArgumentTree nodes={nodes} confidences={confidence?.confidences ?? {}} />
          {nodes.length ? (
            <div className="flex flex-wrap gap-2">
              {nodes.map((node) => (
                <div key={node.id} className="flex items-center gap-1 rounded-md border px-2 py-1">
                  <span className="font-mono text-xs">{node.code}</span>
                  {canEdit ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Редактировать вершину ${node.code}`}
                        onClick={() => openEdit(node)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Удалить вершину ${node.code}`}
                        onClick={() => setDeleting(node)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Проверки правил Г1–Г5</CardTitle>
          <CardDescription>Г1 – ацикличность и уровни. Г2 – подкрепление целей. Г3 – подцели стратегий. Г4 – листья-свидетельства. Г5 – связи «в контексте».</CardDescription>
        </CardHeader>
        <CardContent>
          {checks ? (
            checks.passed ? (
              <p className="flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                Нарушений правил Г1–Г5 нет.
              </p>
            ) : (
              <ul className="space-y-2">
                {checks.violations.map((violation, index) => (
                  <li
                    key={`${violation.code}-${violation.rule}-${index}`}
                    className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm"
                  >
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                    <div>
                      <span className="font-medium">{violation.rule}</span>. {violation.message}
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <Skeleton className="h-10 w-full" />
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Редактирование вершины' : 'Новая вершина аргумента'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Код" htmlFor="arg-code" required>
              <Input id="arg-code" value={form.code} onChange={(event) => update('code', event.target.value)} />
            </FormField>
            <FormField label="Тип вершины" htmlFor="arg-type" required>
              <Select
                id="arg-type"
                value={form.node_type}
                onChange={(event) => update('node_type', event.target.value)}
              >
                {NODE_TYPE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {NODE_TYPE_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Формулировка" htmlFor="arg-statement" className="sm:col-span-2">
              <Textarea
                id="arg-statement"
                rows={2}
                value={form.statement}
                onChange={(event) => update('statement', event.target.value)}
              />
            </FormField>
            <FormField label="Уровень" htmlFor="arg-level" required>
              <Input
                id="arg-level"
                type="number"
                min={0}
                value={form.level}
                onChange={(event) => update('level', event.target.value)}
              />
            </FormField>
            <FormField label="Агрегирование" htmlFor="arg-aggregation">
              <Select
                id="arg-aggregation"
                value={form.aggregation}
                onChange={(event) => update('aggregation', event.target.value)}
              >
                {AGGREGATION_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {AGGREGATION_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Подкрепляется вершинами" htmlFor="arg-supported" hint="Коды через запятую">
              <Input
                id="arg-supported"
                value={form.supported_by}
                onChange={(event) => update('supported_by', event.target.value)}
              />
            </FormField>
            <FormField label="В контексте вершин" htmlFor="arg-context" hint="Только контексты и допущения">
              <Input
                id="arg-context"
                value={form.in_context_of}
                onChange={(event) => update('in_context_of', event.target.value)}
              />
            </FormField>
            <FormField label="Уверенность c" htmlFor="arg-confidence" hint="Число от 0 до 1 для свидетельства">
              <Input
                id="arg-confidence"
                type="number"
                step="0.01"
                min={0}
                max={1}
                value={form.confidence}
                onChange={(event) => update('confidence', event.target.value)}
              />
            </FormField>
            <FormField label="Класс свидетельства" htmlFor="arg-class">
              <Select
                id="arg-class"
                value={form.evidence_class}
                onChange={(event) => update('evidence_class', event.target.value)}
              >
                <option value="">Не задан</option>
                {EVIDENCE_CLASS_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option} – {EVIDENCE_CLASS_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Обоснование уверенности" htmlFor="arg-justification" className="sm:col-span-2">
              <Textarea
                id="arg-justification"
                rows={2}
                value={form.confidence_justification}
                onChange={(event) => update('confidence_justification', event.target.value)}
              />
            </FormField>
            <FormField label="Ссылка на свидетельство (JSON)" htmlFor="arg-ref" className="sm:col-span-2">
              <Textarea
                id="arg-ref"
                rows={2}
                value={form.evidence_ref}
                onChange={(event) => update('evidence_ref', event.target.value)}
                placeholder='{"code": "СВ-01"}'
              />
            </FormField>
            <FormField label="Примечания" htmlFor="arg-notes" className="sm:col-span-2">
              <Textarea
                id="arg-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => update('notes', event.target.value)}
              />
            </FormField>
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending || !form.code.trim()}
            >
              {saveMutation.isPending ? 'Сохранение…' : 'Сохранить'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        title="Удалить вершину?"
        description={deleting ? `Вершина ${deleting.code} будет удалена из аргумента безопасности.` : ''}
        confirmLabel="Удалить"
        onConfirm={async () => {
          if (deleting) await deleteMutation.mutateAsync(deleting)
        }}
      />
    </div>
  )
}
