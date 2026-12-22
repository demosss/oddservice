import { useEffect, useRef, useState, type FormEvent } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { OperationStage, StageFunction, TransportProfile } from '@/types'

import { stageRequiresPue } from './stage3'

interface OperationStagesTabProps {
  projectId: number
  canEdit: boolean
  profile: TransportProfile | null
}

interface FunctionRow extends StageFunction {
  key: number
}

interface StageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: OperationStage | null
  agentOptions: string[]
}

function StageDialog({
  open,
  onOpenChange,
  projectId,
  initial,
  agentOptions,
}: StageDialogProps) {
  const queryClient = useQueryClient()
  const counter = useRef(0)
  const [name, setName] = useState('')
  const [stageOrder, setStageOrder] = useState('0')
  const [notes, setNotes] = useState('')
  const [rows, setRows] = useState<FunctionRow[]>([])
  const [errors, setErrors] = useState<string[]>([])

  const newRow = (partial: Partial<StageFunction> = {}): FunctionRow => {
    counter.current += 1
    return {
      key: counter.current,
      function: '',
      agent: 'автоматика',
      oe_required: true,
      feature: '',
      ...partial,
    }
  }

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setName(initial.name)
      setStageOrder(String(initial.stage_order))
      setNotes(initial.notes)
      setRows(initial.functions.map((item) => newRow(item)))
    } else {
      setName('')
      setStageOrder('0')
      setNotes('')
      setRows([newRow()])
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<OperationStage>(`/stage3/operation-stages/${initial.id}`, body)
        : api.post<OperationStage>(`/projects/${projectId}/stage3/operation-stages`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success(initial ? `Стадия ${saved.code} обновлена` : `Стадия ${saved.code} добавлена`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить стадию эксплуатации'
      setErrors([message])
      toast.error(message)
    },
  })

  const updateRow = (key: number, patch: Partial<FunctionRow>) => {
    setRows((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim()) {
      setErrors(['Укажите наименование стадии эксплуатации'])
      return
    }
    const functions = rows
      .filter((row) => row.function.trim())
      .map((row) => ({
        function: row.function.trim(),
        agent: row.agent.trim(),
        oe_required: row.oe_required,
        feature: row.feature.trim(),
      }))
    saveMutation.mutate({
      name: name.trim(),
      stage_order: Number(stageOrder) || 0,
      notes: notes.trim(),
      functions,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование стадии ${initial.code}` : 'Новая стадия эксплуатации'}
          </DialogTitle>
          <DialogDescription>
            Форма 3.2. ПУЭ требуются на стадии, где активна хотя бы одна автоматическая функция,
            включая охрану и контроль при отстое.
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
            <FormField label="Наименование стадии" htmlFor="stage-name" required className="sm:col-span-2">
              <Input
                id="stage-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Эксплуатация"
              />
            </FormField>
            <FormField label="Порядок" htmlFor="stage-order">
              <Input
                id="stage-order"
                type="number"
                min={0}
                value={stageOrder}
                onChange={(event) => setStageOrder(event.target.value)}
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Функции стадии и агенты</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRows((previous) => [...previous, newRow()])}
              >
                <Plus className="h-4 w-4" />
                Добавить функцию
              </Button>
            </div>
            {rows.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                Функции не добавлены. Нажмите «Добавить функцию».
              </p>
            ) : (
              <div className="space-y-2">
                {rows.map((row, index) => (
                  <div key={row.key} className="grid gap-2 rounded-md border p-3 md:grid-cols-12">
                    <Input
                      className="md:col-span-4"
                      aria-label={`Функция ${index + 1}`}
                      placeholder="Наименование функции"
                      value={row.function}
                      onChange={(event) => updateRow(row.key, { function: event.target.value })}
                    />
                    <Input
                      className="md:col-span-3"
                      aria-label={`Агент функции ${index + 1}`}
                      placeholder="Агент: автоматика или человек"
                      list="stage-agent-options"
                      value={row.agent}
                      onChange={(event) => updateRow(row.key, { agent: event.target.value })}
                    />
                    <Input
                      className="md:col-span-4"
                      aria-label={`Особенность ПУЭ функции ${index + 1}`}
                      placeholder="Особенность ПУЭ стадии"
                      value={row.feature}
                      onChange={(event) => updateRow(row.key, { feature: event.target.value })}
                    />
                    <div className="flex items-center justify-between gap-1 md:col-span-1">
                      <label className="inline-flex items-center gap-1 text-xs">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-input"
                          checked={row.oe_required}
                          onChange={(event) =>
                            updateRow(row.key, { oe_required: event.target.checked })
                          }
                        />
                        ПУЭ
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Удалить функцию ${index + 1}`}
                        onClick={() =>
                          setRows((previous) => previous.filter((item) => item.key !== row.key))
                        }
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <datalist id="stage-agent-options">
              {agentOptions.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </div>

          <FormField label="Примечания" htmlFor="stage-notes">
            <Textarea
              id="stage-notes"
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
              Сохранить стадию
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function OperationStagesTab({ projectId, canEdit, profile }: OperationStagesTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<OperationStage | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OperationStage | null>(null)

  const stagesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'operation-stages'],
    queryFn: () =>
      api.get<OperationStage[]>(`/projects/${projectId}/stage3/operation-stages`),
  })

  const agentOptions = (profile?.config.agent_templates ?? []).map((item) => item.name)

  const deleteMutation = useMutation({
    mutationFn: (stageId: number) => api.delete(`/stage3/operation-stages/${stageId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Стадия эксплуатации удалена')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить стадию',
      )
    },
  })

  const stages = stagesQuery.data ?? []
  const columns: DataTableColumn<OperationStage>[] = [
    {
      key: 'stage',
      header: 'Стадия эксплуатации',
      render: (row) => (
        <div className="space-y-0.5">
          <p className="font-mono text-xs text-muted-foreground">{row.code}</p>
          <p className="text-sm font-medium">{row.name}</p>
        </div>
      ),
      sortValue: (row) => row.stage_order,
    },
    {
      key: 'functions',
      header: 'Активные функции',
      render: (row) =>
        row.functions.length > 0 ? (
          <ul className="list-inside list-disc space-y-0.5 text-sm">
            {row.functions.map((item, index) => (
              <li key={`${row.id}-${index}`}>{item.function}</li>
            ))}
          </ul>
        ) : (
          <span className="text-muted-foreground">–</span>
        ),
      sortValue: (row) => row.functions.map((item) => item.function).join(', '),
    },
    {
      key: 'agents',
      header: 'Агент каждой функции',
      render: (row) => (
        <ul className="space-y-0.5 text-sm">
          {row.functions.map((item, index) => (
            <li key={`${row.id}-agent-${index}`}>
              {item.agent || '–'}
              {item.feature ? (
                <span className="block text-xs text-muted-foreground">{item.feature}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ),
      sortValue: (row) => row.functions.map((item) => item.agent).join(', '),
    },
    {
      key: 'pue',
      header: 'ПУЭ требуются',
      render: (row) =>
        stageRequiresPue(row) ? (
          <Badge>Да</Badge>
        ) : (
          <Badge variant="muted">Нет</Badge>
        ),
      sortValue: (row) => (stageRequiresPue(row) ? 'Да' : 'Нет'),
    },
    {
      key: 'feature',
      header: 'Особенность ПУЭ стадии',
      render: (row) => row.notes || '–',
      sortValue: (row) => row.notes,
    },
  ]

  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Редактировать стадию ${row.name}`}
            onClick={() => {
              setEditing(row)
              setDialogOpen(true)
            }}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить стадию ${row.name}`}
            onClick={() => setDeleteTarget(row)}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    })
  }

  return (
    <div className="space-y-4">
      <Alert>
        <AlertTitle>Необходимость ПУЭ на стадии</AlertTitle>
        <AlertDescription>
          ПУЭ требуются на стадии, если там активна хотя бы одна автоматическая функция, включая
          охрану и контроль при отстое. Если всё выполняет человек, ПУЭ не нужны.
        </AlertDescription>
      </Alert>

      <DataTable
        data={stages}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Поиск по стадиям…"
        searchValue={(row) =>
          [row.code, row.name, row.notes, ...row.functions.map((item) => `${item.function} ${item.agent}`)].join(' ')
        }
        emptyTitle="Стадии эксплуатации не заданы"
        emptyDescription="Добавьте стадии: ввод в эксплуатацию, эксплуатация, отстой, обслуживание, модернизация."
        toolbar={
          canEdit ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditing(null)
                setDialogOpen(true)
              }}
            >
              <Plus className="h-4 w-4" />
              Добавить стадию
            </Button>
          ) : null
        }
      />

      <StageDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        initial={editing}
        agentOptions={agentOptions}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить стадию эксплуатации?"
        description={
          deleteTarget
            ? `Стадия ${deleteTarget.code} «${deleteTarget.name}» будет удалена.`
            : ''
        }
        confirmLabel="Удалить стадию"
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
