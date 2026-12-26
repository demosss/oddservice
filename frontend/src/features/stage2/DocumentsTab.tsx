import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FolderOpen,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type {
  DocumentAnalysisRun,
  LlmStatus,
  NormativeDocument,
  NormativeGroup,
} from '@/types'

import { DocumentAnalysisProgress } from './DocumentAnalysisProgress'
import { DocumentDialog } from './DocumentDialog'
import { DOCUMENT_FILE_ACCEPT, UploadDocumentDialog } from './UploadDocumentDialog'
import { UploadDirectoryDialog } from './UploadDirectoryDialog'
import {
  ANALYSIS_STATUS_LABELS,
  formatFileSize,
  HIERARCHY_LEVEL_LABELS,
} from './stage2'

interface DocumentsTabProps {
  projectId: number
  canEdit: boolean
}

export function DocumentsTab({ projectId, canEdit }: DocumentsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [directoryUploadOpen, setDirectoryUploadOpen] = useState(false)
  const [editing, setEditing] = useState<NormativeDocument | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<NormativeDocument | null>(null)

  const documentsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'documents'],
    queryFn: () =>
      api.get<NormativeDocument[]>(`/projects/${projectId}/stage2/documents`),
    refetchInterval: (query) => {
      const items = query.state.data as NormativeDocument[] | undefined
      const active = items?.some(
        (item) =>
          item.analysis_status === 'pending' ||
          item.analysis_status === 'running' ||
          item.processing_status === 'pending' ||
          item.processing_status === 'running',
      )
      return active ? 2000 : false
    },
  })

  const llmStatusQuery = useQuery({
    queryKey: ['llm', 'status'],
    queryFn: () => api.get<LlmStatus>('/llm/status'),
  })

  const groupQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'normative-group'],
    queryFn: () =>
      api.get<NormativeGroup>(`/projects/${projectId}/stage2/normative-group`),
  })

  const documents = useMemo(() => documentsQuery.data ?? [], [documentsQuery.data])
  const cutoffDate = groupQuery.data?.cutoff_date ?? null
  const llmConfigured = llmStatusQuery.data?.configured ?? false

  const totals = useMemo(
    () =>
      documents.reduce(
        (accumulator, document) => ({
          included: accumulator.included + (document.included ? 1 : 0),
          provisions: accumulator.provisions + document.provisions_total,
          declarative: accumulator.declarative + document.provisions_declarative,
        }),
        { included: 0, provisions: 0, declarative: 0 },
      ),
    [documents],
  )

  const lateDocuments = useMemo(
    () =>
      cutoffDate
        ? documents.filter(
            (document) =>
              document.included &&
              document.effective_date !== null &&
              document.effective_date > cutoffDate,
          )
        : [],
    [cutoffDate, documents],
  )

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage2'] })
  }

  const analyzeMutation = useMutation({
    mutationFn: (documentId: number) =>
      api.post<DocumentAnalysisRun>(
        `/projects/${projectId}/stage2/documents/${documentId}/analyze`,
        {
          metadata: true,
          requirements: true,
          double_coding: true,
          statements: true,
          gaps: true,
        },
      ),
    onSuccess: () => {
      toast.success('Автоматический анализ документа запущен')
      invalidate()
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError
          ? error.message
          : 'Не удалось запустить автоматический анализ',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (documentId: number) => api.delete(`/stage2/documents/${documentId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Документ корпуса удалён')
      invalidate()
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить документ',
      )
    },
  })

  const openCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (document: NormativeDocument) => {
    setEditing(document)
    setDialogOpen(true)
  }

  const columns: DataTableColumn<NormativeDocument>[] = [
    {
      key: 'number',
      header: '№',
      render: (row) => <span className="font-mono">{row.number}</span>,
      sortValue: (row) => row.number,
    },
    {
      key: 'title',
      header: 'Наименование документа',
      render: (row) => (
        <div className="space-y-1">
          <p className="text-sm font-medium">{row.title}</p>
          {!row.included ? <Badge variant="muted">Не включён в корпус</Badge> : null}
        </div>
      ),
      sortValue: (row) => row.title,
      className: 'max-w-xs',
    },
    {
      key: 'file',
      header: 'Файл и автоматический анализ',
      render: (row) => {
        const active = row.analysis_status === 'pending' || row.analysis_status === 'running'
        const processingActive =
          row.processing_status === 'pending' || row.processing_status === 'running'
        const analyzing =
          analyzeMutation.isPending && analyzeMutation.variables === row.id
        const statusVariant: 'default' | 'destructive' | 'muted' | 'secondary' =
          row.analysis_status === 'completed'
            ? 'default'
            : row.analysis_status === 'failed'
              ? 'destructive'
              : row.analysis_status === 'not_started'
                ? 'muted'
                : 'secondary'
        return (
          <div className="max-w-sm space-y-2 text-sm">
            {row.source_file_name ? (
              <p className="break-all">
                {row.source_file_name}{' '}
                <span className="text-xs text-muted-foreground">
                  ({formatFileSize(row.source_file_size)})
                </span>
              </p>
            ) : (
              <p className="text-muted-foreground">Файл не загружен</p>
            )}
            <div className="flex flex-wrap items-center gap-1">
              <Badge variant={statusVariant}>
                {ANALYSIS_STATUS_LABELS[row.analysis_status]}
              </Badge>
              {row.analyzed_at ? (
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(row.analyzed_at)}
                </span>
              ) : null}
            </div>
            {processingActive ? <Badge variant="secondary">Обработка файла</Badge> : null}
            {active ? (
              <DocumentAnalysisProgress
                projectId={projectId}
                documentId={row.id}
                enabled={active}
              />
            ) : null}
            {row.analysis_message && !active ? (
              <p className="text-xs text-muted-foreground">{row.analysis_message}</p>
            ) : null}
            {row.processing_status === 'failed' && row.processing_message ? (
              <p className="text-xs text-destructive">{row.processing_message}</p>
            ) : null}
            {row.source_file_name && canEdit ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => analyzeMutation.mutate(row.id)}
                disabled={!llmConfigured || active || analyzing}
                title={
                  !llmConfigured
                    ? 'Настройте подключение LLM'
                    : active
                      ? 'Анализ уже выполняется'
                      : undefined
                }
              >
                {active || analyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {row.analysis_status === 'completed' || row.analysis_status === 'failed'
                  ? 'Повторить анализ'
                  : 'Анализировать'}
              </Button>
            ) : null}
          </div>
        )
      },
      sortValue: (row) => row.analysis_status,
    },
    {
      key: 'hierarchy',
      header: 'Вид и уровень иерархии (1–6)',
      render: (row) => (
        <span className="text-sm">
          {row.hierarchy_level} – {HIERARCHY_LEVEL_LABELS[row.hierarchy_level] ?? '–'}
        </span>
      ),
      sortValue: (row) => row.hierarchy_level,
      className: 'max-w-xs',
    },
    {
      key: 'publisher',
      header: 'Издатель',
      render: (row) => <span className="text-sm">{row.publisher || '–'}</span>,
      sortValue: (row) => row.publisher,
    },
    {
      key: 'edition',
      header: 'Редакция и дата вступления в силу',
      render: (row) => {
        const isLate =
          cutoffDate !== null &&
          row.effective_date !== null &&
          row.effective_date > cutoffDate
        return (
          <div className="space-y-1 text-sm">
            <p>{row.edition || '–'}</p>
            <p className="text-muted-foreground">{row.effective_date ?? 'Дата не указана'}</p>
            {isLate ? (
              <Badge variant="destructive" className="gap-1">
                <TriangleAlert className="h-3 w-3" />
                Позже даты среза
              </Badge>
            ) : null}
          </div>
        )
      },
      sortValue: (row) => row.effective_date ?? '',
    },
    {
      key: 'harmonization',
      header: 'Для гармонизации',
      render: (row) => (
        <Badge variant={row.for_harmonization ? 'default' : 'secondary'}>
          {row.for_harmonization ? 'Да' : 'Нет'}
        </Badge>
      ),
      sortValue: (row) => (row.for_harmonization ? 1 : 0),
    },
    {
      key: 'provisions',
      header: 'Положений / декларативных',
      render: (row) => (
        <span className="font-mono text-sm">
          {row.provisions_total} / {row.provisions_declarative}
        </span>
      ),
      sortValue: (row) => row.provisions_total,
    },
    {
      key: 'reason',
      header: 'Причина включения или исключения',
      render: (row) => (
        <span className="text-sm text-muted-foreground">{row.inclusion_reason || '–'}</span>
      ),
      sortValue: (row) => row.inclusion_reason,
      className: 'max-w-xs',
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <AttachFileButton
            projectId={projectId}
            documentId={row.id}
            disabled={!canEdit}
            onUploaded={invalidate}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Редактировать документ ${row.title}`}
            onClick={() => openEdit(row)}
            disabled={!canEdit}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить документ ${row.title}`}
            onClick={() => setDeleteTarget(row)}
            disabled={!canEdit}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Корпус документов (форма 2.1)</h2>
        <p className="text-sm text-muted-foreground">
          Документы-кандидаты, отобранные в корпус, с разбиением на положения и уровнем
          иерархии 1–6.
        </p>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять корпус документов могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      {llmStatusQuery.data && !llmStatusQuery.data.configured ? (
        <Alert>
          <TriangleAlert className="h-4 w-4" />
          <AlertTitle>LLM не настроена</AlertTitle>
          <AlertDescription>
            <p>
              Автоматический анализ документов с помощью LLM недоступен. Задайте параметры
              LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env и перезапустите приложение.
            </p>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2 text-sm">
        <Badge variant="secondary">Документов: {documents.length}</Badge>
        <Badge variant="secondary">Включено в корпус: {totals.included}</Badge>
        <Badge variant="secondary">Положений: {totals.provisions}</Badge>
        <Badge variant="secondary">Декларативных: {totals.declarative}</Badge>
        {cutoffDate ? <Badge variant="outline">Дата среза: {cutoffDate}</Badge> : null}
      </div>

      {lateDocuments.length > 0 ? (
        <Alert>
          <TriangleAlert className="h-4 w-4" />
          <AlertTitle>Редакция позже даты среза</AlertTitle>
          <AlertDescription>
            Дата вступления в силу {lateDocuments.length} документов позже даты среза{' '}
            {cutoffDate}. Уточните редакцию, действующую на дату среза, или причину исключения.
          </AlertDescription>
        </Alert>
      ) : null}

      {documentsQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить корпус документов</AlertTitle>
          <AlertDescription>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => documentsQuery.refetch()}
            >
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <DataTable
              pageSize={20}
              data={documents}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по корпусу документов…"
              searchValue={(row) =>
                [
                  row.number,
                  row.title,
                  row.publisher,
                  row.edition,
                  row.inclusion_reason,
                  row.effective_date ?? '',
                  row.source_file_name ?? '',
                  row.analysis_status,
                  ANALYSIS_STATUS_LABELS[row.analysis_status],
                  row.analysis_message,
                  row.processing_status,
                  row.processing_message,
                ].join(' ')
              }
              emptyTitle="Корпус документов пуст"
              emptyDescription="Добавьте документы, регулирующие элементы системы и действующие на дату среза."
              minWidthClassName="min-w-[1500px]"
              toolbar={
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setUploadOpen(true)}
                    disabled={!canEdit}
                  >
                    <Upload className="h-4 w-4" />
                    Загрузить файл
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDirectoryUploadOpen(true)}
                    disabled={!canEdit}
                  >
                    <FolderOpen className="h-4 w-4" />
                    Загрузить каталог
                  </Button>
                  <Button type="button" size="sm" onClick={openCreate} disabled={!canEdit}>
                    <Plus className="h-4 w-4" />
                    Добавить документ
                  </Button>
                </div>
              }
            />
          </CardContent>
        </Card>
      )}

      <DocumentDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setEditing(null)
        }}
        projectId={projectId}
        initial={editing}
        onSaved={invalidate}
      />

      <UploadDocumentDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        projectId={projectId}
        llmConfigured={llmConfigured}
        onUploaded={invalidate}
      />

      <UploadDirectoryDialog
        open={directoryUploadOpen}
        onOpenChange={setDirectoryUploadOpen}
        projectId={projectId}
        llmConfigured={llmConfigured}
        onUploaded={invalidate}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить документ корпуса?"
        description={
          deleteTarget
            ? `Документ № ${deleteTarget.number} «${deleteTarget.title}» будет удалён. Связь требований с ним будет снята.`
            : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
        }}
      />
    </div>
  )
}

interface AttachFileButtonProps {
  projectId: number
  documentId: number
  disabled: boolean
  onUploaded: () => void
}

function AttachFileButton({
  projectId,
  documentId,
  disabled,
  onUploaded,
}: AttachFileButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  const handleChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      await api.upload<NormativeDocument>(
        `/projects/${projectId}/stage2/documents/${documentId}/file`,
        formData,
      )
      toast.success('Файл прикреплён к документу')
      onUploaded()
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось прикрепить файл',
      )
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={DOCUMENT_FILE_ACCEPT}
        onChange={handleChange}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Прикрепить или заменить файл документа"
        title="Прикрепить или заменить файл документа"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Upload className="h-4 w-4" />
        )}
      </Button>
    </>
  )
}
