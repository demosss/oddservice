import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Download,
  History,
  ListTree,
  Plus,
  Send,
  Table2,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { StatusBadge } from '@/components/common/StatusBadge'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type {
  Classification,
  ClassificationDetail,
  Parameter,
} from '@/types'

import { AddParameterDialog } from './AddParameterDialog'
import { ClassificationCreateScreen } from './ClassificationCreateScreen'
import { ClassificationTable } from './ClassificationTable'
import { ClassificationTree } from './ClassificationTree'
import { PublishDialog } from './PublishDialog'
import { VersionsDialog } from './VersionsDialog'

const EDIT_ROLES = ['owner', 'manager', 'analyst']
const MANAGE_ROLES = ['owner', 'manager']

type ViewMode = 'tree' | 'table'

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function ClassificationPage() {
  const project = useProject()
  const projectId = project.id
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [view, setView] = useState<ViewMode>('tree')
  const [creating, setCreating] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [enrichOpen, setEnrichOpen] = useState(false)

  const canEdit = EDIT_ROLES.includes(project.role)
  const canManage = MANAGE_ROLES.includes(project.role)

  const listQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () => api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })

  const classifications = useMemo(() => listQuery.data ?? [], [listQuery.data])
  const requestedId = Number(searchParams.get('classification'))
  const selectedId = useMemo(() => {
    if (Number.isFinite(requestedId) && classifications.some((item) => item.id === requestedId)) {
      return requestedId
    }
    return classifications[0]?.id ?? null
  }, [classifications, requestedId])

  const detailQuery = useQuery({
    queryKey: ['classification', selectedId],
    queryFn: () => api.get<ClassificationDetail>(`/classifications/${selectedId}`),
    enabled: selectedId !== null && !creating,
    retry: false,
  })

  const deleteMutation = useMutation({
    mutationFn: (classificationId: number) =>
      api.delete(`/classifications/${classificationId}`),
    onSuccess: () => {
      setDeleteOpen(false)
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      toast.success('Классификация удалена')
    },
    onError: (error) => {
      setDeleteOpen(false)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить классификацию')
    },
  })

  const selectClassification = (id: number) => {
    setCreating(false)
    setSearchParams({ classification: String(id) })
  }

  const openParameter = (parameter: Parameter) => {
    navigate(
      `/projects/${projectId}/classification/parameters/${parameter.id}?classificationId=${parameter.classification_id}`,
    )
  }

  const addParameter = (classificationId: number, parent: Parameter) => {
    const nextLevel = Math.min(parent.level + 1, 2)
    const params = new URLSearchParams({
      classificationId: String(classificationId),
      level: String(nextLevel),
      parent_id: String(parent.id),
    })
    if (parent.level === 0) params.set('layer_code', parent.code)
    else params.set('layer_code', parent.layer_code)
    navigate(`/projects/${projectId}/classification/parameters/new?${params.toString()}`)
  }

  const addLayer = (classificationId: number) => {
    navigate(
      `/projects/${projectId}/classification/parameters/new?classificationId=${classificationId}&level=0`,
    )
  }

  const handleExport = async () => {
    if (selectedId === null) return
    try {
      const data = await api.get<Record<string, unknown>>(
        `/classifications/${selectedId}/export`,
      )
      const version = String(
        (data.classification as { version?: string } | undefined)?.version ?? 'version',
      )
      downloadJson(`classification_${selectedId}_v${version}.json`, data)
      toast.success('Классификация экспортирована в JSON')
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось экспортировать классификацию')
    }
  }

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить классификации</AlertTitle>
        <AlertDescription>
          <p>Проверьте соединение с сервером и повторите попытку.</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => listQuery.refetch()}
          >
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  if (creating || classifications.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Классификация параметров"
          description="Единый язык описания условий эксплуатации: дерево параметров, паспорта, расчётные модели и версии."
        >
          <Badge variant="muted">
            {classifications.length === 0 ? 'Не создана' : 'Новая классификация'}
          </Badge>
        </PageHeader>
        <ClassificationCreateScreen
          projectId={projectId}
          defaultProfileId={project.transport_profile_id}
          existing={classifications}
          canEdit={canEdit}
          onCreated={(id) => selectClassification(id)}
          onCancel={classifications.length > 0 ? () => setCreating(false) : undefined}
        />
      </div>
    )
  }

  if (detailQuery.isLoading || selectedId === null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (detailQuery.isError || !detailQuery.data) {
    const status = detailQuery.error instanceof ApiError ? detailQuery.error.status : null
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить классификацию</AlertTitle>
        <AlertDescription>
          <p>
            {status === 403
              ? 'У вас нет доступа к этой классификации.'
              : status === 404
                ? 'Классификация не найдена.'
                : 'Проверьте соединение с сервером и повторите попытку.'}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => detailQuery.refetch()}
          >
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  const classification = detailQuery.data
  const canDelete = canManage && classification.status === 'draft'

  return (
    <div className="space-y-6">
      <PageHeader
        title={classification.name}
        description="Классификация параметров условий эксплуатации. Публикация создаёт версию и снимок параметров."
      >
        <div className="flex flex-wrap items-center gap-2">
          {classification.transport_profile_name ? (
            <Badge variant="outline">{classification.transport_profile_name}</Badge>
          ) : null}
          <Badge variant="secondary" className="font-mono">
            v{classification.version}
          </Badge>
          <StatusBadge status={classification.status} />
        </div>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          onClick={() => setPublishOpen(true)}
          disabled={!canEdit}
        >
          <Send className="h-4 w-4" />
          Опубликовать
        </Button>
        <Button type="button" variant="outline" onClick={handleExport}>
          <Download className="h-4 w-4" />
          Экспорт JSON
        </Button>
        <Button type="button" variant="outline" onClick={() => setVersionsOpen(true)}>
          <History className="h-4 w-4" />
          История версий
        </Button>
        {canEdit ? (
          <Button type="button" variant="outline" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Новая классификация
          </Button>
        ) : null}
        {canDelete ? (
          <Button
            type="button"
            variant="outline"
            className="text-destructive hover:text-destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-4 w-4" />
            Удалить
          </Button>
        ) : null}
        {classifications.length > 1 ? (
          <div className="ml-auto flex items-center gap-2">
            <label htmlFor="classification-switch" className="text-sm text-muted-foreground">
              Сменить классификацию
            </label>
            <Select
              id="classification-switch"
              value={String(classification.id)}
              onChange={(event) => selectClassification(Number(event.target.value))}
              className="w-64"
            >
              {classifications.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} (v{item.version})
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>

      {classification.pending_changes ? (
        <Alert>
          <AlertTitle>Есть неопубликованные изменения</AlertTitle>
          <AlertDescription>
            Изменения сохранены в черновике. Они станут частью классификации после публикации
            новой версии.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Представление классификации"
          className="flex gap-1 rounded-lg border bg-muted/40 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'tree'}
            onClick={() => setView('tree')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              view === 'tree'
                ? 'bg-background font-medium shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <ListTree className="h-4 w-4" />
            Дерево
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'table'}
            onClick={() => setView('table')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              view === 'table'
                ? 'bg-background font-medium shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Table2 className="h-4 w-4" />
            Таблица
          </button>
        </div>
        <span className="text-sm text-muted-foreground">
          Параметров: {classification.parameters.length}
        </span>
      </div>

      {view === 'tree' ? (
        <ClassificationTree
          parameters={classification.parameters}
          canEdit={canEdit}
          onOpen={openParameter}
          onAddParameter={(parent) => addParameter(classification.id, parent)}
          onAddLayer={() => addLayer(classification.id)}
          onEnrich={() => setEnrichOpen(true)}
        />
      ) : (
        <ClassificationTable
          parameters={classification.parameters}
          onOpen={openParameter}
          canEdit={canEdit}
          onEnrich={() => setEnrichOpen(true)}
        />
      )}

      <AddParameterDialog
        open={enrichOpen}
        onOpenChange={setEnrichOpen}
        projectId={projectId}
        classificationId={classification.id}
        defaults={{ origin_stage: 'manual' }}
      />

      <PublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        classificationId={classification.id}
        projectId={projectId}
        currentVersion={classification.version}
      />

      <VersionsDialog
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        classificationId={classification.id}
        classificationName={classification.name}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Удалить классификацию?"
        description="Черновик и все его параметры будут удалены. Опубликованные версии удалить нельзя."
        confirmLabel="Удалить"
        destructive
        onConfirm={async () => {
          await deleteMutation.mutateAsync(classification.id).catch(() => undefined)
        }}
      />
    </div>
  )
}
