import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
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
  Stage9Group,
  Stage9Level,
  Stage9ProtocolStats,
  Stage9Result,
  Stage9TestProtocol,
} from '@/types'

import {
  GROUP_LABELS,
  GROUP_OPTIONS,
  LEVEL_LABELS,
  LEVEL_OPTIONS,
  RESULT_LABELS,
  RESULT_OPTIONS,
  formatPercent,
} from './stage9'

interface ProtocolsTabProps {
  projectId: number
  canEdit: boolean
}

interface ProtocolFormState {
  scenario: string
  level: Stage9Level
  zone: Stage9Group
  success_criterion: string
  result: Stage9Result
  failure_factor: string
  quality_metrics: string
  system_version: string
  spec_version: string
  statement_code: string
  boundary_ref: string
  notes: string
}

function formFromProtocol(protocol: Stage9TestProtocol | null): ProtocolFormState {
  return {
    scenario: protocol?.scenario ?? '',
    level: protocol?.level ?? 'digital_twin',
    zone: protocol?.zone ?? 'inside',
    success_criterion: protocol?.success_criterion ?? '',
    result: protocol?.result ?? 'passed',
    failure_factor: protocol?.failure_factor ?? '',
    quality_metrics:
      protocol && Object.keys(protocol.quality_metrics ?? {}).length > 0
        ? JSON.stringify(protocol.quality_metrics, null, 2)
        : '',
    system_version: protocol?.system_version ?? '',
    spec_version: protocol?.spec_version ?? '',
    statement_code: protocol?.statement_code ?? '',
    boundary_ref: protocol?.boundary_ref ?? '',
    notes: protocol?.notes ?? '',
  }
}

interface ProtocolDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  editing: Stage9TestProtocol | null
  onSaved: () => void
}

export function ProtocolDialog({ open, onOpenChange, projectId, editing, onSaved }: ProtocolDialogProps) {
  const [form, setForm] = useState<ProtocolFormState>(() => formFromProtocol(editing))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setForm(formFromProtocol(editing))
      setError(null)
    }
  }, [open, editing])

  const update = <K extends keyof ProtocolFormState>(key: K, value: ProtocolFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      let metrics: Record<string, unknown> = {}
      const raw = form.quality_metrics.trim()
      if (raw) {
        try {
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            metrics = parsed as Record<string, unknown>
          } else {
            throw new Error('not object')
          }
        } catch {
          throw new ApiError(422, 'Показатели качества должны быть JSON-объектом')
        }
      }
      const payload = {
        scenario: form.scenario.trim(),
        level: form.level,
        zone: form.zone,
        success_criterion: form.success_criterion.trim(),
        result: form.result,
        failure_factor: form.failure_factor.trim(),
        quality_metrics: metrics,
        system_version: form.system_version.trim(),
        spec_version: form.spec_version.trim(),
        statement_code: form.statement_code.trim() || null,
        boundary_ref: form.boundary_ref.trim() || null,
        notes: form.notes.trim(),
      }
      if (editing) {
        return api.patch<Stage9TestProtocol>(`/projects/${projectId}/stage9/protocols/${editing.id}`, payload)
      }
      return api.post<Stage9TestProtocol>(`/projects/${projectId}/stage9/protocols`, payload)
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success('Протокол испытаний сохранён')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось сохранить протокол'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Изменение протокола испытаний' : 'Новый протокол испытаний'}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Сценарий" htmlFor="protocol-scenario" className="sm:col-span-2" required>
            <Input
              id="protocol-scenario"
              value={form.scenario}
              onChange={(event) => update('scenario', event.target.value)}
            />
          </FormField>
          <FormField label="Ступень" htmlFor="protocol-level" required>
            <Select
              id="protocol-level"
              value={form.level}
              onChange={(event) => update('level', event.target.value as Stage9Level)}
            >
              {LEVEL_OPTIONS.map((level) => (
                <option key={level} value={level}>
                  {LEVEL_LABELS[level]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Зона" htmlFor="protocol-zone" required>
            <Select
              id="protocol-zone"
              value={form.zone}
              onChange={(event) => update('zone', event.target.value as Stage9Group)}
            >
              {GROUP_OPTIONS.map((zone) => (
                <option key={zone} value={zone}>
                  {GROUP_LABELS[zone]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Критерий успешности" htmlFor="protocol-criterion" className="sm:col-span-2">
            <Textarea
              id="protocol-criterion"
              value={form.success_criterion}
              onChange={(event) => update('success_criterion', event.target.value)}
              rows={2}
            />
          </FormField>
          <FormField label="Результат" htmlFor="protocol-result" required>
            <Select
              id="protocol-result"
              value={form.result}
              onChange={(event) => update('result', event.target.value as Stage9Result)}
            >
              {RESULT_OPTIONS.map((result) => (
                <option key={result} value={result}>
                  {RESULT_LABELS[result]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Определяющий фактор отказа" htmlFor="protocol-failure" hint="Обязателен при результате «не пройдено»">
            <Input
              id="protocol-failure"
              value={form.failure_factor}
              onChange={(event) => update('failure_factor', event.target.value)}
            />
          </FormField>
          <FormField
            label="Показатели качества управления"
            htmlFor="protocol-metrics"
            className="sm:col-span-2"
            hint={'JSON-объект, например {"time_to_request_sec": 12.5}'}
          >
            <Textarea
              id="protocol-metrics"
              value={form.quality_metrics}
              onChange={(event) => update('quality_metrics', event.target.value)}
              rows={3}
              className="font-mono text-xs"
            />
          </FormField>
          <FormField label="Версия системы" htmlFor="protocol-system-version">
            <Input
              id="protocol-system-version"
              value={form.system_version}
              onChange={(event) => update('system_version', event.target.value)}
            />
          </FormField>
          <FormField label="Версия спецификации" htmlFor="protocol-spec-version">
            <Input
              id="protocol-spec-version"
              value={form.spec_version}
              onChange={(event) => update('spec_version', event.target.value)}
            />
          </FormField>
          <FormField label="Код утверждения" htmlFor="protocol-statement">
            <Input
              id="protocol-statement"
              value={form.statement_code}
              onChange={(event) => update('statement_code', event.target.value)}
              placeholder="УТ-001"
            />
          </FormField>
          <FormField label="Ссылка на границу" htmlFor="protocol-boundary">
            <Input
              id="protocol-boundary"
              value={form.boundary_ref}
              onChange={(event) => update('boundary_ref', event.target.value)}
              placeholder="П-001"
            />
          </FormField>
          <FormField label="Примечание" htmlFor="protocol-notes" className="sm:col-span-2">
            <Textarea
              id="protocol-notes"
              value={form.notes}
              onChange={(event) => update('notes', event.target.value)}
              rows={2}
            />
          </FormField>
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Ошибка сохранения</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button type="button" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Сохранить протокол
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ProtocolsTab({ projectId, canEdit }: ProtocolsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Stage9TestProtocol | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Stage9TestProtocol | null>(null)

  const protocolsQuery = useQuery({
    queryKey: ['project', projectId, 'stage9', 'protocols'],
    queryFn: () => api.get<Stage9TestProtocol[]>(`/projects/${projectId}/stage9/protocols`),
  })
  const statsQuery = useQuery({
    queryKey: ['project', projectId, 'stage9', 'protocols', 'stats'],
    queryFn: () => api.get<Stage9ProtocolStats>(`/projects/${projectId}/stage9/protocols/stats`),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage9'] })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${projectId}/stage9/protocols/${id}`),
    onSuccess: () => {
      invalidate()
      toast.success('Протокол удалён')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить протокол')
    },
  })

  const rows = useMemo(() => protocolsQuery.data ?? [], [protocolsQuery.data])
  const stats = statsQuery.data

  const columns: DataTableColumn<Stage9TestProtocol>[] = [
    { key: 'scenario', header: 'Сценарий', render: (row) => row.scenario, sortValue: (row) => row.scenario },
    { key: 'level', header: 'Ступень', render: (row) => row.level_label || LEVEL_LABELS[row.level] || row.level },
    {
      key: 'zone',
      header: 'Зона',
      render: (row) => <Badge variant="outline">{row.zone_label || GROUP_LABELS[row.zone] || row.zone}</Badge>,
      sortValue: (row) => row.zone,
    },
    { key: 'criterion', header: 'Критерий успешности', render: (row) => <span className="text-xs">{row.success_criterion || '–'}</span> },
    {
      key: 'result',
      header: 'Результат',
      render: (row) => (
        <Badge
          variant="outline"
          className={
            row.result === 'passed'
              ? 'border-transparent bg-emerald-100 text-emerald-800'
              : row.result === 'partial'
                ? 'border-transparent bg-amber-100 text-amber-800'
                : 'border-transparent bg-red-100 text-red-800'
          }
        >
          {row.result_label || RESULT_LABELS[row.result] || row.result}
        </Badge>
      ),
      sortValue: (row) => row.result,
    },
    { key: 'failure', header: 'Определяющий фактор отказа', render: (row) => row.failure_factor || '–' },
    {
      key: 'metrics',
      header: 'Показатели качества управления',
      render: (row) => (
        <span className="font-mono text-xs">
          {Object.keys(row.quality_metrics ?? {}).length > 0 ? JSON.stringify(row.quality_metrics) : '–'}
        </span>
      ),
    },
    {
      key: 'versions',
      header: 'Версия системы и спецификации',
      render: (row) => (
        <span className="font-mono text-xs">
          {row.system_version || '–'} / {row.spec_version || '–'}
        </span>
      ),
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(row)
              setDialogOpen(true)
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
            Изменить
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setDeleteTarget(row)}>
            <Trash2 className="h-3.5 w-3.5" />
            Удалить
          </Button>
        </div>
      ),
    })
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border px-4 py-3">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Протоколов</p>
          <p className="text-2xl font-semibold" data-testid="protocols-total">
            {stats?.total ?? 0}
          </p>
        </div>
        <div className="rounded-lg border px-4 py-3">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Доля успешных</p>
          <p className="text-2xl font-semibold" data-testid="protocols-success-rate">
            {formatPercent(stats?.success_rate ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border px-4 py-3">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Пройдено / частично / не пройдено</p>
          <p className="text-2xl font-semibold">
            {stats?.passed ?? 0} / {stats?.partial ?? 0} / {stats?.failed ?? 0}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Протоколы испытаний (шаг 9.4, форма 9.4)</CardTitle>
              <CardDescription>
                Внутри ОЭП и ООА функция работает без ложных запросов, в буфере запрос выдаётся с запасом не менее
                МВР + Δ, снаружи предписанная реакция выполняется в пределах КСР. Для каждого неуспешного сценария
                фиксируется определяющий фактор отказа.
              </CardDescription>
            </div>
            {canEdit ? (
              <Button
                type="button"
                onClick={() => {
                  setEditing(null)
                  setDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Добавить протокол
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {protocolsQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <DataTable
              data={rows}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по протоколам…"
              searchValue={(row) => [row.scenario, row.failure_factor, row.statement_code ?? ''].join(' ')}
              emptyTitle="Протоколы испытаний не заданы"
              emptyDescription="Добавьте протокол по каждому проверенному сценарию."
              minWidthClassName="min-w-[1300px]"
            />
          )}
        </CardContent>
      </Card>

      <ProtocolDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        editing={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Удалить протокол испытаний?"
        description={deleteTarget ? `Протокол сценария «${deleteTarget.scenario}» будет удалён.` : undefined}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}
