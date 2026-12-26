import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type {
  Stage8ApprovalRemark,
  Stage8ApprovalRemarkInput,
  Stage8Specification,
} from '@/types'

import {
  REMARK_TYPE_LABELS,
  REMARK_TYPE_OPTIONS,
  VIEW_SIDE_LABELS,
  VIEW_SIDE_OPTIONS,
  VIEW_TYPE_LABELS,
  VIEW_TYPE_OPTIONS,
} from './stage8'

interface ApprovalTabProps {
  projectId: number
  canContribute: boolean
}

interface RemarkFormState {
  side: string
  view: string
  remark: string
  remark_type: string
  action: string
  return_step: string
}

const EMPTY_FORM: RemarkFormState = {
  side: 'regulator',
  view: '',
  remark: '',
  remark_type: 'form',
  action: '',
  return_step: '',
}

interface RemarkDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  specId: number
  onSaved: () => void
}

function RemarkDialog({ open, onOpenChange, projectId, specId, onSaved }: RemarkDialogProps) {
  const [form, setForm] = useState<RemarkFormState>(EMPTY_FORM)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setForm(EMPTY_FORM)
      setError(null)
    }
  }, [open])

  const update = <K extends keyof RemarkFormState>(key: K, value: RemarkFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload: Stage8ApprovalRemarkInput = {
        side: form.side,
        view: form.view,
        remark: form.remark.trim(),
        remark_type: form.remark_type,
        action: form.action.trim(),
        return_step: form.return_step.trim(),
      }
      return api.post<Stage8ApprovalRemark>(
        `/projects/${projectId}/stage8/specification/${specId}/approval-remarks`,
        payload,
      )
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success('Замечание добавлено')
    },
    onError: (cause) => {
      const message = cause instanceof ApiError ? cause.message : 'Не удалось добавить замечание'
      setError(message)
      toast.error(message)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Новое замечание согласования</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Сторона" htmlFor="remark-side" required>
            <Select
              id="remark-side"
              value={form.side}
              onChange={(event) => update('side', event.target.value)}
            >
              {VIEW_SIDE_OPTIONS.map((side) => (
                <option key={side} value={side}>
                  {VIEW_SIDE_LABELS[side]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Представление" htmlFor="remark-view">
            <Select
              id="remark-view"
              value={form.view}
              onChange={(event) => update('view', event.target.value)}
            >
              <option value="">– не указано –</option>
              {VIEW_TYPE_OPTIONS.map((view) => (
                <option key={view} value={view}>
                  {VIEW_TYPE_LABELS[view]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Вид замечания" htmlFor="remark-type" required>
            <Select
              id="remark-type"
              value={form.remark_type}
              onChange={(event) => update('remark_type', event.target.value)}
            >
              {REMARK_TYPE_OPTIONS.map((type) => (
                <option key={type} value={type}>
                  {REMARK_TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Решение или ссылка на шаг" htmlFor="remark-return-step">
            <Input
              id="remark-return-step"
              value={form.return_step}
              onChange={(event) => update('return_step', event.target.value)}
              placeholder="8.6 / 8.2 / 5–7"
            />
          </FormField>
          <FormField label="Замечание" htmlFor="remark-text" className="sm:col-span-2" required>
            <Textarea
              id="remark-text"
              value={form.remark}
              onChange={(event) => update('remark', event.target.value)}
              rows={3}
            />
          </FormField>
          <FormField label="Решение" htmlFor="remark-action" className="sm:col-span-2">
            <Textarea
              id="remark-action"
              value={form.action}
              onChange={(event) => update('action', event.target.value)}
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
          <Button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending || !form.remark.trim()}
          >
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Добавить замечание
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ApprovalTab({ projectId, canContribute }: ApprovalTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)

  const specQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'specification'],
    queryFn: () => api.get<Stage8Specification | null>(`/projects/${projectId}/stage8/specification`),
  })
  const specification = specQuery.data ?? null
  const specId = specification?.id

  const remarksQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'approval-remarks', specId],
    queryFn: () =>
      api.get<Stage8ApprovalRemark[]>(
        `/projects/${projectId}/stage8/specification/${specId}/approval-remarks`,
      ),
    enabled: Boolean(specId),
  })
  const remarks = useMemo(() => remarksQuery.data ?? [], [remarksQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
  }

  const closeMutation = useMutation({
    mutationFn: (id: number) =>
      api.patch<Stage8ApprovalRemark>(`/projects/${projectId}/stage8/approval-remarks/${id}`, {
        status: 'closed',
        action: 'Замечание снято',
      }),
    onSuccess: () => {
      invalidate()
      toast.success('Замечание снято')
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось снять замечание')
    },
  })

  const columns: DataTableColumn<Stage8ApprovalRemark>[] = [
    {
      key: 'side',
      header: 'Сторона',
      render: (row) => row.side_label || VIEW_SIDE_LABELS[row.side] || row.side,
      sortValue: (row) => row.side,
    },
    {
      key: 'view',
      header: 'Представление',
      render: (row) =>
        row.view_label || (row.view ? VIEW_TYPE_LABELS[row.view as keyof typeof VIEW_TYPE_LABELS] : '–') || '–',
      sortValue: (row) => row.view,
    },
    { key: 'remark', header: 'Замечание', render: (row) => <span className="text-xs">{row.remark}</span> },
    {
      key: 'remark_type',
      header: 'Вид',
      render: (row) => row.remark_type_label || REMARK_TYPE_LABELS[row.remark_type] || row.remark_type,
      sortValue: (row) => row.remark_type,
    },
    { key: 'action', header: 'Решение', render: (row) => row.action || '–' },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => (
        <Badge variant={row.status === 'closed' ? 'secondary' : 'destructive'}>
          {row.status_label || row.status}
        </Badge>
      ),
      sortValue: (row) => row.status,
    },
    {
      key: 'closed_at',
      header: 'Дата снятия',
      render: (row) => formatDateTime(row.closed_at) || '–',
      sortValue: (row) => row.closed_at,
    },
  ]
  if (canContribute) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) =>
        row.status === 'closed' ? (
          <span className="text-xs text-muted-foreground">–</span>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => closeMutation.mutate(row.id)}
            disabled={closeMutation.isPending}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Снять замечание
          </Button>
        ),
    })
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Согласование представлений (шаг 8.9, форма 8.8)</CardTitle>
            <CardDescription>
              Замечания сторон Р2.5 к представлениям: по форме устраняются шаблонами на шаге 8.6,
              по содержанию – в спецификации или на этапах 5–7. После снятия замечаний результаты
              утверждаются версией 1.0.0.
            </CardDescription>
          </div>
          {canContribute && specification ? (
            <Button type="button" onClick={() => setDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              Добавить замечание
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {specQuery.isLoading || remarksQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : !specification ? (
          <Alert>
            <AlertTitle>Спецификация не создана</AlertTitle>
            <AlertDescription>
              Замечания согласования привязаны к представлениям текущей спецификации.
            </AlertDescription>
          </Alert>
        ) : (
          <DataTable
            data={remarks}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по замечаниям…"
            searchValue={(row) => [row.side_label, row.view_label, row.remark, row.action].join(' ')}
            emptyTitle="Замечаний согласования нет"
            emptyDescription="Все представления приняты сторонами или согласование ещё не начато."
            minWidthClassName="min-w-[1000px]"
          />
        )}
      </CardContent>

      {specification ? (
        <RemarkDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          projectId={projectId}
          specId={specification.id}
          onSaved={invalidate}
        />
      ) : null}
    </Card>
  )
}
