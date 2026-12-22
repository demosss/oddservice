import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calculator, CheckCircle2, Loader2, Pencil, Plus, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import type { ChannelAdmissibility, ControlLink, Stage4LinkKind, TripPhase } from '@/types'

import {
  LINK_KIND_LABELS,
  LINK_KIND_OPTIONS,
  formatNumber,
  formatOptionalNumber,
  parseOptionalNumber,
} from './stage4'

interface ControlStructureTabProps {
  projectId: number
  canEdit: boolean
  thresholds: {
    l_max_nu_sec: number
    l_max_ku_sec: number
    b_min_mbps: number
    eta_min: number
  } | null
}

interface LinkDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: ControlLink | null
}

function LinkDialog({ open, onOpenChange, projectId, initial }: LinkDialogProps) {
  const queryClient = useQueryClient()
  const [kind, setKind] = useState<Stage4LinkKind>('control')
  const [fromAgent, setFromAgent] = useState('')
  const [toAgent, setToAgent] = useState('')
  const [content, setContent] = useState('')
  const [channel, setChannel] = useState('')
  const [l95, setL95] = useState('')
  const [bandwidth, setBandwidth] = useState('')
  const [eta, setEta] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    setKind(initial?.kind ?? 'control')
    setFromAgent(initial?.from_agent ?? '')
    setToAgent(initial?.to_agent ?? '')
    setContent(initial?.content ?? '')
    setChannel(initial?.channel ?? '')
    setL95(initial?.l95_sec === null || initial?.l95_sec === undefined ? '' : String(initial.l95_sec))
    setBandwidth(
      initial?.bandwidth_mbps === null || initial?.bandwidth_mbps === undefined
        ? ''
        : String(initial.bandwidth_mbps),
    )
    setEta(
      initial?.availability_eta === null || initial?.availability_eta === undefined
        ? ''
        : String(initial.availability_eta),
    )
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<ControlLink>(`/stage4/control-links/${initial.id}`, body)
        : api.post<ControlLink>(`/projects/${projectId}/stage4/control-links`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
      toast.success(`Связь № ${saved.number} сохранена`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить связь'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!fromAgent.trim() || !toAgent.trim()) {
      setErrors(['Укажите источник и получателя связи'])
      return
    }
    saveMutation.mutate({
      kind,
      from_agent: fromAgent.trim(),
      to_agent: toAgent.trim(),
      content: content.trim(),
      channel: channel.trim(),
      l95_sec: parseOptionalNumber(l95),
      bandwidth_mbps: parseOptionalNumber(bandwidth),
      availability_eta: parseOptionalNumber(eta),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование связи № ${initial.number}` : 'Новая связь структуры управления'}
          </DialogTitle>
          <DialogDescription>
            Форма 4.4. Агенты, управляющие воздействия, обратные и организационные связи с
            характеристиками канала.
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
            <FormField label="Вид связи" htmlFor="link-kind">
              <Select
                id="link-kind"
                value={kind}
                onChange={(event) => setKind(event.target.value as Stage4LinkKind)}
              >
                {LINK_KIND_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {LINK_KIND_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="От" htmlFor="link-from" required>
              <Input
                id="link-from"
                value={fromAgent}
                onChange={(event) => setFromAgent(event.target.value)}
                placeholder="R, L, A или роль"
              />
            </FormField>
            <FormField label="К" htmlFor="link-to" required>
              <Input
                id="link-to"
                value={toAgent}
                onChange={(event) => setToAgent(event.target.value)}
                placeholder="A, L, R или роль"
              />
            </FormField>
          </div>
          <FormField label="Содержание" htmlFor="link-content">
            <Textarea
              id="link-content"
              rows={2}
              value={content}
              onChange={(event) => setContent(event.target.value)}
            />
          </FormField>
          <FormField label="Канал" htmlFor="link-channel">
            <Input
              id="link-channel"
              value={channel}
              onChange={(event) => setChannel(event.target.value)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="l₉₅, с" htmlFor="link-l95">
              <Input
                id="link-l95"
                type="number"
                step="any"
                min={0}
                value={l95}
                onChange={(event) => setL95(event.target.value)}
              />
            </FormField>
            <FormField label="b, Мбит/с" htmlFor="link-bandwidth">
              <Input
                id="link-bandwidth"
                type="number"
                step="any"
                min={0}
                value={bandwidth}
                onChange={(event) => setBandwidth(event.target.value)}
              />
            </FormField>
            <FormField label="η" htmlFor="link-eta">
              <Input
                id="link-eta"
                type="number"
                step="any"
                min={0}
                max={1}
                value={eta}
                onChange={(event) => setEta(event.target.value)}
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
              Сохранить связь
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface AdmissibilityDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial: ChannelAdmissibility | null
  phases: TripPhase[]
}

function AdmissibilityDialog({
  open,
  onOpenChange,
  projectId,
  initial,
  phases,
}: AdmissibilityDialogProps) {
  const queryClient = useQueryClient()
  const [phaseCode, setPhaseCode] = useState('')
  const [channel, setChannel] = useState('')
  const [l95, setL95] = useState('')
  const [bandwidth, setBandwidth] = useState('')
  const [eta, setEta] = useState('')
  const [backupChannel, setBackupChannel] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    setPhaseCode(initial?.phase_code ?? phases[0]?.code ?? '')
    setChannel(initial?.channel ?? '')
    setL95(initial?.l95_sec === null || initial?.l95_sec === undefined ? '' : String(initial.l95_sec))
    setBandwidth(
      initial?.bandwidth_mbps === null || initial?.bandwidth_mbps === undefined
        ? ''
        : String(initial.bandwidth_mbps),
    )
    setEta(
      initial?.availability_eta === null || initial?.availability_eta === undefined
        ? ''
        : String(initial.availability_eta),
    )
    setBackupChannel(initial?.backup_channel ?? '')
    setNotes(initial?.notes ?? '')
  }, [open, initial, phases])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<ChannelAdmissibility>(`/stage4/channel-admissibility/${initial.id}`, body)
        : api.post<ChannelAdmissibility>(
            `/projects/${projectId}/stage4/channel-admissibility`,
            body,
          ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
      toast.success('Допустимость канала сохранена')
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить допустимость канала'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!phaseCode) {
      setErrors(['Выберите фазу'])
      return
    }
    if (!channel.trim()) {
      setErrors(['Укажите канал связи'])
      return
    }
    saveMutation.mutate({
      phase_code: phaseCode,
      channel: channel.trim(),
      l95_sec: parseOptionalNumber(l95),
      bandwidth_mbps: parseOptionalNumber(bandwidth),
      availability_eta: parseOptionalNumber(eta),
      backup_channel: backupChannel.trim(),
      notes: notes.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial
              ? `Редактирование канала ${initial.channel}`
              : 'Новый канал: допустимость режимов'}
          </DialogTitle>
          <DialogDescription>
            Форма 4.5. Метрики канала на фазе и допустимость НУ и КУ из удалённого центра.
            Флаги рассчитываются на сервере по порогам проекта.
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
            <FormField label="Фаза (участок)" htmlFor="admissibility-phase" required>
              <Select
                id="admissibility-phase"
                value={phaseCode}
                onChange={(event) => setPhaseCode(event.target.value)}
              >
                <option value="">Выберите фазу</option>
                {phases.map((phase) => (
                  <option key={phase.code} value={phase.code}>
                    {phase.code} – {phase.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Канал" htmlFor="admissibility-channel" required>
              <Input
                id="admissibility-channel"
                value={channel}
                onChange={(event) => setChannel(event.target.value)}
              />
            </FormField>
            <FormField label="l₉₅, с" htmlFor="admissibility-l95">
              <Input
                id="admissibility-l95"
                type="number"
                step="any"
                min={0}
                value={l95}
                onChange={(event) => setL95(event.target.value)}
              />
            </FormField>
            <FormField label="b, Мбит/с" htmlFor="admissibility-bandwidth">
              <Input
                id="admissibility-bandwidth"
                type="number"
                step="any"
                min={0}
                value={bandwidth}
                onChange={(event) => setBandwidth(event.target.value)}
              />
            </FormField>
            <FormField label="η" htmlFor="admissibility-eta">
              <Input
                id="admissibility-eta"
                type="number"
                step="any"
                min={0}
                max={1}
                value={eta}
                onChange={(event) => setEta(event.target.value)}
              />
            </FormField>
            <FormField label="Резервный канал" htmlFor="admissibility-backup">
              <Input
                id="admissibility-backup"
                value={backupChannel}
                onChange={(event) => setBackupChannel(event.target.value)}
              />
            </FormField>
          </div>
          <FormField label="Примечания" htmlFor="admissibility-notes">
            <Textarea
              id="admissibility-notes"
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
              Сохранить канал
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function FlagBadge({ allowed }: { allowed: boolean }) {
  return allowed ? (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
      Допустим
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
      <XCircle className="h-4 w-4" aria-hidden="true" />
      Недопустим
    </span>
  )
}

export function ControlStructureTab({ projectId, canEdit, thresholds }: ControlStructureTabProps) {
  const queryClient = useQueryClient()
  const [linkDialogOpen, setLinkDialogOpen] = useState(false)
  const [editingLink, setEditingLink] = useState<ControlLink | null>(null)
  const [deleteLink, setDeleteLink] = useState<ControlLink | null>(null)
  const [admissibilityDialogOpen, setAdmissibilityDialogOpen] = useState(false)
  const [editingAdmissibility, setEditingAdmissibility] = useState<ChannelAdmissibility | null>(null)
  const [deleteAdmissibility, setDeleteAdmissibility] = useState<ChannelAdmissibility | null>(null)

  const linksQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'control-links'],
    queryFn: () => api.get<ControlLink[]>(`/projects/${projectId}/stage4/control-links`),
  })
  const admissibilityQuery = useQuery({
    queryKey: ['project', projectId, 'stage4', 'channel-admissibility'],
    queryFn: () =>
      api.get<ChannelAdmissibility[]>(`/projects/${projectId}/stage4/channel-admissibility`),
  })
  const phasesQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'phases'],
    queryFn: () => api.get<TripPhase[]>(`/projects/${projectId}/stage3/phases`),
  })

  const computeMutation = useMutation({
    mutationFn: () =>
      api.post<ChannelAdmissibility[]>(
        `/projects/${projectId}/stage4/channel-admissibility/compute`,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
      toast.success('Допустимость каналов пересчитана')
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось пересчитать допустимость',
      )
    },
  })
  const deleteLinkMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage4/control-links/${id}`),
    onSuccess: () => {
      setDeleteLink(null)
      toast.success('Связь удалена')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
    },
    onError: (error) => {
      setDeleteLink(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить связь')
    },
  })
  const deleteAdmissibilityMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stage4/channel-admissibility/${id}`),
    onSuccess: () => {
      setDeleteAdmissibility(null)
      toast.success('Запись допустимости удалена')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
    },
    onError: (error) => {
      setDeleteAdmissibility(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить запись')
    },
  })

  const links = linksQuery.data ?? []
  const records = admissibilityQuery.data ?? []
  const phases = phasesQuery.data ?? []

  const linkColumns: DataTableColumn<ControlLink>[] = [
    { key: 'number', header: '№ связи', render: (row) => row.number, sortValue: (row) => row.number },
    {
      key: 'kind',
      header: 'Вид',
      render: (row) => row.kind_label,
      sortValue: (row) => row.kind_label,
    },
    { key: 'from', header: 'От', render: (row) => row.from_agent },
    { key: 'to', header: 'К', render: (row) => row.to_agent },
    { key: 'content', header: 'Содержание', render: (row) => row.content || '–' },
    { key: 'channel', header: 'Канал', render: (row) => row.channel || '–' },
    { key: 'l95', header: 'l₉₅, с', render: (row) => formatOptionalNumber(row.l95_sec) },
    { key: 'b', header: 'b, Мбит/с', render: (row) => formatOptionalNumber(row.bandwidth_mbps) },
    { key: 'eta', header: 'η', render: (row) => formatOptionalNumber(row.availability_eta) },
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
              aria-label={`Редактировать связь ${row.number}`}
              onClick={() => {
                setEditingLink(row)
                setLinkDialogOpen(true)
              }}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Удалить связь ${row.number}`}
              onClick={() => setDeleteLink(row)}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        ) : null,
    },
  ]

  const admissibilityColumns: DataTableColumn<ChannelAdmissibility>[] = [
    { key: 'phase', header: 'Фаза (участок)', render: (row) => row.phase_code, sortValue: (row) => row.phase_code },
    { key: 'channel', header: 'Канал', render: (row) => row.channel, sortValue: (row) => row.channel },
    { key: 'l95', header: 'l₉₅, с', render: (row) => formatOptionalNumber(row.l95_sec) },
    { key: 'b', header: 'b, Мбит/с', render: (row) => formatOptionalNumber(row.bandwidth_mbps) },
    { key: 'eta', header: 'η', render: (row) => formatOptionalNumber(row.availability_eta) },
    {
      key: 'nu',
      header: 'НУ из центра допустим',
      render: (row) => <FlagBadge allowed={row.nu_from_center_allowed} />,
      sortValue: (row) => (row.nu_from_center_allowed ? 1 : 0),
    },
    {
      key: 'ku',
      header: 'КУ с надзором центра допустим',
      render: (row) => <FlagBadge allowed={row.ku_with_center_supervision_allowed} />,
      sortValue: (row) => (row.ku_with_center_supervision_allowed ? 1 : 0),
    },
    { key: 'backup', header: 'Резервный канал', render: (row) => row.backup_channel || '–' },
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
              aria-label={`Редактировать канал ${row.phase_code} ${row.channel}`}
              onClick={() => {
                setEditingAdmissibility(row)
                setAdmissibilityDialogOpen(true)
              }}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Удалить канал ${row.phase_code} ${row.channel}`}
              onClick={() => setDeleteAdmissibility(row)}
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
        <h3 className="text-base font-semibold">Форма 4.4. Связи структуры управления</h3>
        {linksQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить связи</AlertTitle>
            <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
          </Alert>
        ) : (
          <DataTable
            data={links}
            columns={linkColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по связям"
            emptyTitle="Связи не заданы"
            emptyDescription="Добавьте управляющие воздействия, обратные и организационные связи."
            minWidthClassName="min-w-[1000px]"
            toolbar={
              canEdit ? (
                <Button
                  type="button"
                  onClick={() => {
                    setEditingLink(null)
                    setLinkDialogOpen(true)
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Добавить связь
                </Button>
              ) : null
            }
          />
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">
            Форма 4.5. Допустимость режимов по каналу на фазах
          </h3>
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => computeMutation.mutate()}
                disabled={computeMutation.isPending}
              >
                {computeMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Calculator className="h-4 w-4" />
                )}
                Пересчитать допустимость
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setEditingAdmissibility(null)
                  setAdmissibilityDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Добавить канал
              </Button>
            </div>
          ) : null}
        </div>
        {thresholds ? (
          <p className="text-xs text-muted-foreground">
            Пороги проекта: l_max НУ = {formatNumber(thresholds.l_max_nu_sec, 2)} с, l_max КУ ={' '}
            {formatNumber(thresholds.l_max_ku_sec, 2)} с, b_min = {formatNumber(thresholds.b_min_mbps, 2)}{' '}
            Мбит/с, η_min = {formatNumber(thresholds.eta_min, 2)}.
          </p>
        ) : null}
        {admissibilityQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить допустимость каналов</AlertTitle>
            <AlertDescription>Проверьте соединение с сервером и повторите попытку.</AlertDescription>
          </Alert>
        ) : (
          <DataTable
            data={records}
            columns={admissibilityColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по каналам"
            emptyTitle="Каналы не заданы"
            emptyDescription="Добавьте каналы и нажмите «Пересчитать допустимость»."
            minWidthClassName="min-w-[1100px]"
          />
        )}
      </section>

      <LinkDialog
        open={linkDialogOpen}
        onOpenChange={setLinkDialogOpen}
        projectId={projectId}
        initial={editingLink}
      />
      <AdmissibilityDialog
        open={admissibilityDialogOpen}
        onOpenChange={setAdmissibilityDialogOpen}
        projectId={projectId}
        initial={editingAdmissibility}
        phases={phases}
      />
      <ConfirmDialog
        open={deleteLink !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteLink(null)
        }}
        title="Удалить связь?"
        description={deleteLink ? `Связь № ${deleteLink.number} будет удалена.` : ''}
        confirmLabel="Удалить"
        onConfirm={() => {
          if (deleteLink) deleteLinkMutation.mutate(deleteLink.id)
        }}
      />
      <ConfirmDialog
        open={deleteAdmissibility !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteAdmissibility(null)
        }}
        title="Удалить запись допустимости?"
        description={
          deleteAdmissibility
            ? `Канал «${deleteAdmissibility.channel}» на фазе ${deleteAdmissibility.phase_code} будет удалён.`
            : ''
        }
        confirmLabel="Удалить"
        onConfirm={() => {
          if (deleteAdmissibility) deleteAdmissibilityMutation.mutate(deleteAdmissibility.id)
        }}
      />
    </div>
  )
}
