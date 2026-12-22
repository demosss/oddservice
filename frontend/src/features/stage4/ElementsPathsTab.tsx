import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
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
import type {
  PathSet,
  PathSetCheckResult,
  Stage4Agent,
  Stage4Function,
  SystemElement,
} from '@/types'

import { AGENT_LABELS, AGENT_OPTIONS } from './stage4'
import { PathSetCheckPanel } from './PathSetCheckPanel'

interface ElementsPathsTabProps {
  projectId: number
  canEdit: boolean
}

interface ElementDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: SystemElement | null
}

function ElementDialog({ open, onOpenChange, projectId, initial }: ElementDialogProps) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [kind, setKind] = useState('')
  const [isExternal, setIsExternal] = useState(false)
  const [powerSource, setPowerSource] = useState('')
  const [commChannel, setCommChannel] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    setName(initial?.name ?? '')
    setKind(initial?.kind ?? '')
    setIsExternal(initial?.is_external ?? false)
    setPowerSource(initial?.power_source ?? '')
    setCommChannel(initial?.comm_channel ?? '')
    setNotes(initial?.notes ?? '')
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<SystemElement>(`/stage4/elements/${initial.id}`, body)
        : api.post<SystemElement>(`/projects/${projectId}/stage4/elements`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
      toast.success(initial ? `Элемент ${saved.code} обновлён` : `Элемент ${saved.code} добавлен`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить элемент'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim() || !kind.trim()) {
      setErrors(['Укажите наименование и вид элемента'])
      return
    }
    saveMutation.mutate({
      name: name.trim(),
      kind: kind.trim(),
      is_external: isExternal,
      power_source: powerSource.trim(),
      comm_channel: commChannel.trim(),
      notes: notes.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование элемента ${initial.code}` : 'Новый элемент системы'}
          </DialogTitle>
          <DialogDescription>
            Форма 4.2. Элементы всех видов: аппаратура, каналы, источники питания, внешние службы.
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
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Наименование элемента" htmlFor="element-name" required>
              <Input id="element-name" value={name} onChange={(event) => setName(event.target.value)} />
            </FormField>
            <FormField label="Вид" htmlFor="element-kind" required>
              <Input
                id="element-kind"
                value={kind}
                onChange={(event) => setKind(event.target.value)}
                placeholder="аппаратура, канал связи, источник питания"
              />
            </FormField>
            <FormField label="Источник питания" htmlFor="element-power">
              <Input
                id="element-power"
                value={powerSource}
                onChange={(event) => setPowerSource(event.target.value)}
              />
            </FormField>
            <FormField label="Канал связи" htmlFor="element-channel">
              <Input
                id="element-channel"
                value={commChannel}
                onChange={(event) => setCommChannel(event.target.value)}
              />
            </FormField>
          </div>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={isExternal}
              onChange={(event) => setIsExternal(event.target.checked)}
            />
            Внешний элемент (внешняя система или служба)
          </label>
          <FormField label="Примечание" htmlFor="element-notes">
            <Textarea
              id="element-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </FormField>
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

interface PathSetDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: PathSet | null
  functions: Stage4Function[]
  elements: SystemElement[]
  pathSets: PathSet[]
}

function PathSetDialog({
  open,
  onOpenChange,
  projectId,
  initial,
  functions,
  elements,
  pathSets,
}: PathSetDialogProps) {
  const queryClient = useQueryClient()
  const [functionCode, setFunctionCode] = useState('')
  const [agent, setAgent] = useState<Stage4Agent>('A')
  const [setNumber, setSetNumber] = useState('')
  const [selectedElements, setSelectedElements] = useState<string[]>([])
  const [redundancy, setRedundancy] = useState('1')
  const [stabilityMethod, setStabilityMethod] = useState('')
  const [designerRequirement, setDesignerRequirement] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    setFunctionCode(initial?.function_code ?? functions[0]?.code ?? '')
    setAgent(initial?.agent ?? 'A')
    setSetNumber(initial ? String(initial.set_number) : '')
    setSelectedElements(initial?.elements ?? [])
    setRedundancy(String(initial?.redundancy ?? 1))
    setStabilityMethod(initial?.stability_method ?? '')
    setDesignerRequirement(initial?.designer_requirement ?? '')
    setNotes(initial?.notes ?? '')
  }, [open, initial, functions])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<PathSet>(`/stage4/path-sets/${initial.id}`, body)
        : api.post<PathSet>(`/projects/${projectId}/stage4/path-sets`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
      toast.success('Набор путей сохранён')
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить набор путей'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!functionCode) {
      setErrors(['Выберите функцию'])
      return
    }
    if (selectedElements.length === 0) {
      setErrors(['Выберите хотя бы один элемент набора'])
      return
    }
    const numberValue = setNumber.trim() ? Number(setNumber) : null
    saveMutation.mutate({
      function_code: functionCode,
      agent,
      set_number: numberValue,
      elements: selectedElements,
      redundancy: Number(redundancy) || 1,
      stability_method: stabilityMethod.trim(),
      designer_requirement: designerRequirement.trim(),
      notes: notes.trim(),
    })
  }

  const toggleElement = (code: string) =>
    setSelectedElements((previous) =>
      previous.includes(code) ? previous.filter((item) => item !== code) : [...previous, code],
    )

  const otherSets = pathSets.filter(
    (item) =>
      item.function_code === functionCode &&
      item.agent === agent &&
      item.id !== initial?.id,
  )
  const previewElements = [
    ...otherSets.map((item) => item.elements),
    selectedElements,
  ]
  const previewIntersection =
    previewElements.length >= 2
      ? previewElements[0].filter((code) => previewElements.every((list) => list.includes(code)))
      : []
  const displayedCommon = previewIntersection.join(', ')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial
              ? `Редактирование набора путей функции ${initial.function_code}`
              : 'Новый набор путей'}
          </DialogTitle>
          <DialogDescription>
            Форма 4.3. Наборы путей – минимальные наборы элементов, каждый из которых обеспечивает
            выполнение функции. ЕТО вычисляется как пересечение элементов наборов функции и агента.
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
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Функция" htmlFor="path-set-function" required>
              <Select
                id="path-set-function"
                value={functionCode}
                onChange={(event) => setFunctionCode(event.target.value)}
              >
                <option value="">Выберите функцию</option>
                {functions.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.code} – {item.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Агент" htmlFor="path-set-agent" required>
              <Select
                id="path-set-agent"
                value={agent}
                onChange={(event) => setAgent(event.target.value as Stage4Agent)}
              >
                {AGENT_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option} – {AGENT_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="№ набора" htmlFor="path-set-number" hint="Пусто – следующий номер">
              <Input
                id="path-set-number"
                type="number"
                min={1}
                value={setNumber}
                onChange={(event) => setSetNumber(event.target.value)}
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Элементы набора</p>
            {elements.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Сначала добавьте элементы системы на этой вкладке.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {elements.map((element) => (
                  <label
                    key={element.code}
                    className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-input"
                      checked={selectedElements.includes(element.code)}
                      onChange={() => toggleElement(element.code)}
                    />
                    <span className="font-mono text-xs">{element.code}</span>
                    {element.name}
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="ЕТО (общий элемент)" htmlFor="path-set-common">
              <Input
                id="path-set-common"
                value={displayedCommon}
                readOnly
                placeholder="Общих элементов нет"
              />
            </FormField>
            <FormField label="Кратность r" htmlFor="path-set-redundancy" required>
              <Input
                id="path-set-redundancy"
                type="number"
                min={1}
                value={redundancy}
                onChange={(event) => setRedundancy(event.target.value)}
              />
            </FormField>
            <FormField label="Способ обеспечения устойчивости" htmlFor="path-set-stability">
              <Input
                id="path-set-stability"
                value={stabilityMethod}
                onChange={(event) => setStabilityMethod(event.target.value)}
                placeholder="Техническая, организационная или функциональная компенсация"
              />
            </FormField>
          </div>

          <FormField label="Требование проектанту" htmlFor="path-set-requirement">
            <Textarea
              id="path-set-requirement"
              rows={2}
              value={designerRequirement}
              onChange={(event) => setDesignerRequirement(event.target.value)}
            />
          </FormField>
          <FormField label="Примечания" htmlFor="path-set-notes">
            <Textarea
              id="path-set-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </FormField>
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
              Сохранить набор
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ElementsPathsTab({ projectId, canEdit }: ElementsPathsTabProps) {
  const queryClient = useQueryClient()
  const [elementDialogOpen, setElementDialogOpen] = useState(false)
  const [editingElement, setEditingElement] = useState<SystemElement | null>(null)
  const [deleteElement, setDeleteElement] = useState<SystemElement | null>(null)
  const [pathDialogOpen, setPathDialogOpen] = useState(false)
  const [editingPath, setEditingPath] = useState<PathSet | null>(null)
  const [deletePath, setDeletePath] = useState<PathSet | null>(null)

  const elementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'elements'],
    queryFn: () => api.get<SystemElement[]>(`/projects/${projectId}/stage4/elements`),
  })
  const pathSetsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'path-sets'],
    queryFn: () => api.get<PathSet[]>(`/projects/${projectId}/stage4/path-sets`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })
  const checkQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'path-sets', 'check'],
    queryFn: () => api.get<PathSetCheckResult>(`/projects/${projectId}/stage4/path-sets/check`),
  })

  const deleteElementMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage4/elements/${id}`),
    onSuccess: () => {
      setDeleteElement(null)
      toast.success('Элемент удалён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
    },
    onError: (error) => {
      setDeleteElement(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить элемент')
    },
  })
  const deletePathMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage4/path-sets/${id}`),
    onSuccess: () => {
      setDeletePath(null)
      toast.success('Набор путей удалён')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
    },
    onError: (error) => {
      setDeletePath(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить набор путей')
    },
  })

  const elements = elementsQuery.data ?? []
  const pathSets = pathSetsQuery.data ?? []
  const functions = functionsQuery.data ?? []

  const elementColumns: DataTableColumn<SystemElement>[] = [
    {
      key: 'code',
      header: 'Код',
      render: (row) => <span className="font-mono text-xs">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'name',
      header: 'Элемент',
      render: (row) => <span className="text-sm font-medium">{row.name}</span>,
      sortValue: (row) => row.name,
    },
    { key: 'kind', header: 'Вид', render: (row) => row.kind, sortValue: (row) => row.kind },
    {
      key: 'external',
      header: 'Внешний',
      render: (row) =>
        row.is_external ? <Badge variant="secondary">Да</Badge> : <Badge variant="muted">Нет</Badge>,
      sortValue: (row) => (row.is_external ? 1 : 0),
    },
    { key: 'power', header: 'Источник питания', render: (row) => row.power_source || '–' },
    { key: 'channel', header: 'Канал связи', render: (row) => row.comm_channel || '–' },
    { key: 'notes', header: 'Примечание', render: (row) => row.notes || '–' },
    {
      key: 'actions',
      header: '',
      render: (row) =>
        canEdit ? (
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Редактировать элемент ${row.code}`}
              onClick={() => {
                setEditingElement(row)
                setElementDialogOpen(true)
              }}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Удалить элемент ${row.code}`}
              onClick={() => setDeleteElement(row)}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        ) : null,
    },
  ]

  const pathColumns: DataTableColumn<PathSet>[] = [
    { key: 'function', header: 'Функция', render: (row) => row.function_code, sortValue: (row) => row.function_code },
    {
      key: 'agent',
      header: 'Агент',
      render: (row) => `${row.agent} – ${row.agent_label}`,
      sortValue: (row) => row.agent,
    },
    { key: 'set', header: '№ набора', render: (row) => row.set_number, sortValue: (row) => row.set_number },
    {
      key: 'elements',
      header: 'Элементы набора',
      render: (row) => row.elements.join(', '),
    },
    {
      key: 'common',
      header: 'ЕТО',
      render: (row) => row.common_element || '–',
    },
    {
      key: 'redundancy',
      header: 'Кратность r',
      render: (row) => row.redundancy,
      sortValue: (row) => row.redundancy,
    },
    { key: 'stability', header: 'Способ обеспечения устойчивости', render: (row) => row.stability_method || '–' },
    { key: 'requirement', header: 'Требование проектанту', render: (row) => row.designer_requirement || '–' },
    {
      key: 'actions',
      header: '',
      render: (row) =>
        canEdit ? (
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Редактировать набор ${row.function_code} ${row.agent} ${row.set_number}`}
              onClick={() => {
                setEditingPath(row)
                setPathDialogOpen(true)
              }}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Удалить набор ${row.function_code} ${row.agent} ${row.set_number}`}
              onClick={() => setDeletePath(row)}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        ) : null,
    },
  ]

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-base font-semibold">Форма 4.2. Элементы системы</h3>
        {elementsQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить элементы</AlertTitle>
            <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
          </Alert>
        ) : (
          <DataTable
            data={elements}
            columns={elementColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по элементам"
            emptyTitle="Элементы не заданы"
            emptyDescription="Добавьте элементы системы формы 4.2."
            minWidthClassName="min-w-[1000px]"
            toolbar={
              canEdit ? (
                <Button
                  type="button"
                  onClick={() => {
                    setEditingElement(null)
                    setElementDialogOpen(true)
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Добавить элемент
                </Button>
              ) : null
            }
          />
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">Форма 4.3. Наборы путей, ЕТО и кратность r</h3>
        {pathSetsQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить наборы путей</AlertTitle>
            <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
          </Alert>
        ) : (
          <DataTable
            data={pathSets}
            columns={pathColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по наборам путей"
            emptyTitle="Наборы путей не заданы"
            emptyDescription="Добавьте минимальные наборы элементов для функций."
            minWidthClassName="min-w-[1200px]"
            toolbar={
              canEdit ? (
                <Button
                  type="button"
                  onClick={() => {
                    setEditingPath(null)
                    setPathDialogOpen(true)
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Добавить набор
                </Button>
              ) : null
            }
          />
        )}
      </section>

      <PathSetCheckPanel result={checkQuery.data ?? null} loading={checkQuery.isLoading} />

      <ElementDialog
        open={elementDialogOpen}
        onOpenChange={setElementDialogOpen}
        projectId={projectId}
        initial={editingElement}
      />
      <PathSetDialog
        open={pathDialogOpen}
        onOpenChange={setPathDialogOpen}
        projectId={projectId}
        initial={editingPath}
        functions={functions}
        elements={elements}
        pathSets={pathSets}
      />
      <ConfirmDialog
        open={deleteElement !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteElement(null)
        }}
        title="Удалить элемент?"
        description={
          deleteElement
            ? `Элемент ${deleteElement.code} «${deleteElement.name}» будет удалён из наборов путей.`
            : ''
        }
        confirmLabel="Удалить"
        onConfirm={() => {
          if (deleteElement) deleteElementMutation.mutate(deleteElement.id)
        }}
      />
      <ConfirmDialog
        open={deletePath !== null}
        onOpenChange={(open) => {
          if (!open) setDeletePath(null)
        }}
        title="Удалить набор путей?"
        description={
          deletePath
            ? `Набор № ${deletePath.set_number} функции ${deletePath.function_code} для агента ${deletePath.agent} будет удалён.`
            : ''
        }
        confirmLabel="Удалить"
        onConfirm={() => {
          if (deletePath) deletePathMutation.mutate(deletePath.id)
        }}
      />
    </div>
  )
}
