import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConditionBuilder } from '@/components/common/ConditionBuilder'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { formatCondition, type ConditionParameter } from '@/lib/conditions'
import type {
  Classification,
  ClassificationDetail,
  ConditionExpression,
  ExternalSystem,
  ExternalSystemRole,
  Stage4Function,
  TripPhase,
} from '@/types'

import { EXTERNAL_ROLE_LABELS, formatNumber } from './stage4'

interface ExternalSystemsTabProps {
  projectId: number
  canEdit: boolean
}

export function ExternalSystemsTab({ projectId, canEdit }: ExternalSystemsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ExternalSystem | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ExternalSystem | null>(null)
  const [name, setName] = useState('')
  const [functions, setFunctions] = useState<string[]>([])
  const [phases, setPhases] = useState<string[]>([])
  const [condition, setCondition] = useState<ConditionExpression | null>(null)
  const [share, setShare] = useState('')
  const [role, setRole] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  const systemsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'external-systems'],
    queryFn: () => api.get<ExternalSystem[]>(`/projects/${projectId}/stage4/external-systems`),
  })
  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'functions'],
    queryFn: () => api.get<Stage4Function[]>(`/projects/${projectId}/stage4/functions`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })
  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })

  const activeClassification = useMemo(() => {
    const items = [...(classificationsQuery.data ?? [])].sort(
      (first, second) =>
        second.updated_at.localeCompare(first.updated_at) || second.id - first.id,
    )
    return items[0] ?? null
  }, [classificationsQuery.data])

  const classificationDetailQuery = useQuery({
    queryKey: [
      'project',
      projectId,
      'stage4',
      'classification',
      activeClassification?.id,
    ],
    queryFn: () =>
      api.get<ClassificationDetail>(`/classifications/${activeClassification?.id}`),
    enabled: Boolean(activeClassification),
  })

  const systems = useMemo(() => systemsQuery.data ?? [], [systemsQuery.data])
  const functionList = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])
  const phaseList = useMemo(() => phasesQuery.data ?? [], [phasesQuery.data])
  const parameters = useMemo<ConditionParameter[]>(
    () => classificationDetailQuery.data?.parameters ?? [],
    [classificationDetailQuery.data],
  )

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
  }

  const openCreate = () => {
    setEditing(null)
    setName('')
    setFunctions([])
    setPhases([])
    setCondition(null)
    setShare('')
    setRole('')
    setNotes('')
    setErrors([])
    setDialogOpen(true)
  }

  const openEdit = (record: ExternalSystem) => {
    setEditing(record)
    setName(record.name)
    setFunctions(record.functions ?? [])
    setPhases(record.phases ?? [])
    setCondition(record.condition_expression ?? null)
    setShare(String(record.pathset_share))
    setRole(record.role)
    setNotes(record.notes)
    setErrors([])
    setDialogOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api.patch<ExternalSystem>(`/stage4/external-systems/${editing.id}`, body)
        : api.post<ExternalSystem>(`/projects/${projectId}/stage4/external-systems`, body),
    onSuccess: (saved) => {
      invalidate()
      toast.success(`Внешняя система «${saved.name}» сохранена`)
      setDialogOpen(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить внешнюю систему'
      setErrors([message])
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage4/external-systems/${id}`),
    onSuccess: () => {
      setDeleteTarget(null)
      invalidate()
      toast.success('Внешняя система удалена')
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить систему')
    },
  })

  const toggle = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value]

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim()) {
      setErrors(['Укажите наименование внешней системы'])
      return
    }
    const shareValue = share.trim() === '' ? null : Number(share.replace(',', '.'))
    if (shareValue !== null && (!Number.isFinite(shareValue) || shareValue < 0 || shareValue > 1)) {
      setErrors(['Доля наборов путей с системой должна быть числом от 0 до 1'])
      return
    }
    saveMutation.mutate({
      name: name.trim(),
      functions,
      phases,
      condition_expression: condition,
      pathset_share: shareValue,
      role,
      notes: notes.trim(),
    })
  }

  const columns: DataTableColumn<ExternalSystem>[] = [
    {
      key: 'name',
      header: 'Система',
      render: (row) => <span className="font-medium">{row.name}</span>,
      sortValue: (row) => row.name,
    },
    {
      key: 'functions',
      header: 'Функции',
      render: (row) =>
        row.functions.length ? (
          <div className="flex flex-wrap gap-1">
            {row.functions.map((code) => (
              <Badge key={code} variant="secondary" className="font-mono">
                {code}
              </Badge>
            ))}
          </div>
        ) : (
          '–'
        ),
      sortValue: (row) => row.functions.join(','),
    },
    {
      key: 'phases',
      header: 'Фазы',
      render: (row) =>
        row.phases.length ? (
          <div className="flex flex-wrap gap-1">
            {row.phases.map((code) => (
              <Badge key={code} variant="secondary" className="font-mono">
                {code}
              </Badge>
            ))}
          </div>
        ) : (
          '–'
        ),
      sortValue: (row) => row.phases.join(','),
    },
    {
      key: 'condition',
      header: 'Условие ПУЭ',
      render: (row) =>
        row.condition_expression ? formatCondition(row.condition_expression, parameters) : '–',
      sortValue: (row) => (row.condition_expression ? String(row.condition_expression.type) : ''),
    },
    {
      key: 'share',
      header: 'Доля наборов путей с системой',
      render: (row) => formatNumber(row.pathset_share, 2),
      sortValue: (row) => row.pathset_share,
    },
    {
      key: 'role',
      header: 'Роль',
      render: (row) => (
        <span title={row.role_meaning}>
          <Badge variant={row.role === 'boundary' ? 'default' : 'outline'}>
            {row.role_label}
          </Badge>
        </span>
      ),
      sortValue: (row) => row.role_label,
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
            size="sm"
            onClick={() => openEdit(row)}
            aria-label={`Изменить внешнюю систему ${row.name}`}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDeleteTarget(row)}
            aria-label={`Удалить внешнюю систему ${row.name}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Внешние системы ПУЭ</h2>
        <p className="text-sm text-muted-foreground">
          Форма 4.9. Система, входящая во все наборы путей функции, становится границей ОЭП.
          Входящая только в часть наборов – источником события деградации.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Реестр внешних систем (форма 4.9)</CardTitle>
          <CardDescription>
            Укажите функции, фазы, формальное условие ПУЭ и роль системы. Доля наборов путей
            рассчитывается по внешним элементам с тем же наименованием, если поле доли пусто.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={systems}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по внешним системам…"
            searchValue={(row) =>
              [row.name, row.functions.join(' '), row.phases.join(' '), row.role_label].join(' ')
            }
            emptyTitle="Внешние системы не описаны"
            emptyDescription="Добавьте системы, элементы которых входят в наборы путей или связаны со структурой управления."
            minWidthClassName="min-w-[1000px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Добавить систему
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Редактирование системы «${editing.name}»` : 'Новая внешняя система'}
            </DialogTitle>
            <DialogDescription>
              Форма 4.9. Если роль не выбрана, она определяется по доле наборов путей: 1 –
              граница ОЭП, меньше 1 – событие деградации.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
            {errors.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>
                  <ul className="list-inside list-disc space-y-0.5">
                    {errors.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            <FormField label="Система" htmlFor="external-name" required>
              <Input
                id="external-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="СУДС, ГНСС, шлюз и диспетчер"
              />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="text-sm font-medium">Функции</p>
                {functionList.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Функции не заданы.</p>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {functionList.map((fn) => (
                      <label key={fn.code} className="inline-flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-input"
                          checked={functions.includes(fn.code)}
                          onChange={() => setFunctions((previous) => toggle(previous, fn.code))}
                        />
                        {fn.code} – {fn.name}
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">Фазы</p>
                {phaseList.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Фазы не заданы.</p>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {phaseList.map((phase) => (
                      <label key={phase.code} className="inline-flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-input"
                          checked={phases.includes(phase.code)}
                          onChange={() => setPhases((previous) => toggle(previous, phase.code))}
                        />
                        {phase.code} – {phase.name}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <FormField label="Формальное условие ПУЭ" htmlFor="external-condition">
              <ConditionBuilder
                value={condition}
                onChange={setCondition}
                parameters={parameters}
              />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Доля наборов путей с системой"
                htmlFor="external-share"
                hint="От 0 до 1. Пусто – рассчитать по внешним элементам."
              >
                <Input
                  id="external-share"
                  value={share}
                  onChange={(event) => setShare(event.target.value)}
                  placeholder="Например, 1"
                />
              </FormField>
              <FormField label="Роль" htmlFor="external-role">
                <Select
                  id="external-role"
                  value={role}
                  onChange={(event) => setRole(event.target.value as ExternalSystemRole | '')}
                >
                  <option value="">Определить автоматически</option>
                  <option value="boundary">{EXTERNAL_ROLE_LABELS.boundary}</option>
                  <option value="degradation_event">
                    {EXTERNAL_ROLE_LABELS.degradation_event}
                  </option>
                </Select>
              </FormField>
            </div>
            <FormField label="Примечания" htmlFor="external-notes">
              <Textarea
                id="external-notes"
                rows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saveMutation.isPending}
              >
                Отмена
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Сохранить систему
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить внешнюю систему?"
        description={
          deleteTarget ? `Внешняя система «${deleteTarget.name}» будет удалена.` : ''
        }
        confirmLabel="Удалить систему"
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
