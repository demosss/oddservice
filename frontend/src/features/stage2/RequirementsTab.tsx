import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import { AddParameterDialog } from '@/features/classification'
import { api, ApiError } from '@/lib/api'
import type {
  Classification,
  CompletenessMetrics,
  NormativeDocument,
  NormativeRequirement,
  RequirementCategory,
  RequirementType,
} from '@/types'

import { RequirementDialog } from './RequirementDialog'
import {
  formatShare,
  PROCESSING_RESULT_LABELS,
  REQUIREMENT_CATEGORIES,
  REQUIREMENT_TYPE_LABELS,
  REQUIREMENT_TYPE_OPTIONS,
} from './stage2'

interface RequirementsTabProps {
  projectId: number
  canEdit: boolean
  openRequirementId?: number | null
  onOpenedRequirement?: () => void
}

export function RequirementsTab({
  projectId,
  canEdit,
  openRequirementId = null,
  onOpenedRequirement,
}: RequirementsTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<NormativeRequirement | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<NormativeRequirement | null>(null)
  const [addParameterTarget, setAddParameterTarget] =
    useState<NormativeRequirement | null>(null)
  const [categoryFilter, setCategoryFilter] = useState<'' | RequirementCategory>('')
  const [typeFilter, setTypeFilter] = useState<'' | RequirementType>('')
  const [documentFilter, setDocumentFilter] = useState('')

  const requirementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'requirements'],
    queryFn: () =>
      api.get<NormativeRequirement[]>(
        `/projects/${projectId}/stage2/requirements`,
      ),
  })

  const documentsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'documents'],
    queryFn: () =>
      api.get<NormativeDocument[]>(`/projects/${projectId}/stage2/documents`),
  })

  const classificationsQuery = useQuery({
    queryKey: ['project', projectId, 'classifications'],
    queryFn: () =>
      api.get<Classification[]>(`/projects/${projectId}/classifications`),
  })

  const completenessQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'completeness'],
    queryFn: () =>
      api.get<CompletenessMetrics>(`/projects/${projectId}/stage2/completeness`),
  })

  const requirements = useMemo(
    () => requirementsQuery.data ?? [],
    [requirementsQuery.data],
  )
  const documents = useMemo(() => documentsQuery.data ?? [], [documentsQuery.data])

  const activeClassification = useMemo(() => {
    const items = [...(classificationsQuery.data ?? [])]
    items.sort(
      (first, second) =>
        second.updated_at.localeCompare(first.updated_at) || second.id - first.id,
    )
    return items[0] ?? null
  }, [classificationsQuery.data])

  const filteredRequirements = useMemo(
    () =>
      requirements.filter((item) => {
        if (categoryFilter && item.category !== categoryFilter) return false
        if (typeFilter && item.requirement_type !== typeFilter) return false
        if (documentFilter === 'none') return item.document_id === null
        if (documentFilter && String(item.document_id ?? '') !== documentFilter) {
          return false
        }
        return true
      }),
    [categoryFilter, documentFilter, requirements, typeFilter],
  )

  useEffect(() => {
    if (openRequirementId === null) return
    const target = requirements.find((item) => item.id === openRequirementId)
    if (!target) return
    setEditing(target)
    setDialogOpen(true)
    onOpenedRequirement?.()
  }, [openRequirementId, onOpenedRequirement, requirements])

  const invalidate = () => {
    queryClient.invalidateQueries({
      queryKey: ['project', projectId, 'stage2', 'requirements'],
    })
    queryClient.invalidateQueries({
      queryKey: ['project', projectId, 'stage2', 'completeness'],
    })
  }

  const deleteMutation = useMutation({
    mutationFn: (requirementId: number) =>
      api.delete(`/stage2/requirements/${requirementId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Требование удалено')
      invalidate()
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage2', 'coding'],
      })
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить требование',
      )
    },
  })

  const openCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (requirement: NormativeRequirement) => {
    setEditing(requirement)
    setDialogOpen(true)
  }

  const startAddParameter = (requirement: NormativeRequirement) => {
    if (!activeClassification) {
      toast.error('Сначала создайте классификацию параметров в проекте')
      return
    }
    setAddParameterTarget(requirement)
  }

  const columns: DataTableColumn<NormativeRequirement>[] = [
    {
      key: 'code',
      header: 'Код',
      render: (row) => <span className="font-mono text-sm">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'source',
      header: 'Источник (документ, редакция, пункт)',
      render: (row) => {
        const parts = [
          row.document_title,
          row.source_edition,
          row.source_point,
        ].filter((value): value is string => Boolean(value && value.trim()))
        return <span className="text-sm">{parts.length ? parts.join(', ') : '–'}</span>
      },
      sortValue: (row) =>
        [row.document_title, row.source_edition, row.source_point]
          .filter(Boolean)
          .join(', '),
      className: 'max-w-xs',
    },
    {
      key: 'modality',
      header: 'Модальность',
      render: (row) => <span className="text-sm">{row.modality || '–'}</span>,
      sortValue: (row) => row.modality,
    },
    {
      key: 'addressee',
      header: 'Адресат',
      render: (row) => <span className="text-sm">{row.addressee || '–'}</span>,
      sortValue: (row) => row.addressee,
    },
    {
      key: 'action',
      header: 'Действие',
      render: (row) => <span className="text-sm">{row.action || '–'}</span>,
      sortValue: (row) => row.action,
      className: 'max-w-xs',
    },
    {
      key: 'condition',
      header: 'Условие',
      render: (row) => (
        <span className="text-sm">{row.condition_text || '–'}</span>
      ),
      sortValue: (row) => row.condition_text,
      className: 'max-w-xs',
    },
    {
      key: 'category',
      header: 'Категория',
      render: (row) => (
        <Badge variant={row.category === 'А' ? 'destructive' : 'secondary'}>
          {row.category}
        </Badge>
      ),
      sortValue: (row) => row.category,
    },
    {
      key: 'type',
      header: 'Тип',
      render: (row) => (
        <span className="text-sm">
          {REQUIREMENT_TYPE_LABELS[row.requirement_type]}
        </span>
      ),
      sortValue: (row) => row.requirement_type,
    },
    {
      key: 'basis',
      header: 'Основание категории Г',
      render: (row) => (
        <span className="text-sm">{row.category_d_basis || '–'}</span>
      ),
      sortValue: (row) => row.category_d_basis ?? '',
      className: 'max-w-xs',
    },
    {
      key: 'processing',
      header: 'Результат обработки',
      render: (row) => (
        <span className="text-sm">
          {PROCESSING_RESULT_LABELS[row.processing_result]}
        </span>
      ),
      sortValue: (row) => row.processing_result,
    },
    {
      key: 'execution',
      header: 'Агент функции / организационные сведения',
      render: (row) => {
        if (row.requirement_type === 'function') {
          return <span className="text-sm">{row.function_agent || '–'}</span>
        }
        if (row.requirement_type === 'organization' && row.org_details) {
          const values = Object.values(row.org_details).filter(Boolean)
          return <span className="text-sm">{values.length ? values.join('; ') : '–'}</span>
        }
        return <span className="text-sm">–</span>
      },
      sortValue: (row) =>
        [row.function_agent ?? '', ...Object.values(row.org_details ?? {})].join(' '),
      className: 'max-w-xs',
    },
    {
      key: 'candidates',
      header: 'Кандидаты в атрибуты',
      render: (row) => (
        <span className="font-mono text-xs">
          {row.candidate_attributes.length > 0
            ? row.candidate_attributes.join(', ')
            : '–'}
        </span>
      ),
      sortValue: (row) => (row.candidate_attributes ?? []).join(', '),
      className: 'max-w-xs',
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Редактировать требование ${row.code}`}
            onClick={() => openEdit(row)}
            disabled={!canEdit}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Удалить требование ${row.code}`}
            onClick={() => setDeleteTarget(row)}
            disabled={!canEdit}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
          {row.candidate_attributes.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => startAddParameter(row)}
              disabled={!canEdit}
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить параметр
            </Button>
          ) : null}
        </div>
      ),
    },
  ]

  const completeness = completenessQuery.data
  const addTarget = addParameterTarget

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Реестр требований (форма 2.2)</h2>
        <p className="text-sm text-muted-foreground">
          Элементарные требования с категорией применимости А–Г и типом «условие»,
          «функция» или «организация». Невыполнимые требования не отбрасываются.
        </p>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять реестр требований могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      {completeness ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-4 pt-4 text-sm">
            <span>
              Покрытие документов:{' '}
              <span className="font-medium">
                {completeness.documents_covered} из {completeness.documents_total}
              </span>{' '}
              ({formatShare(completeness.document_coverage)}).
            </span>
            <span>
              Полнота перевода:{' '}
              <span className="font-medium">
                {completeness.conditions_translated} из {completeness.conditions_total}
              </span>{' '}
              ({formatShare(completeness.translation_completeness)}).
            </span>
            <Badge variant={completeness.complete ? 'default' : 'secondary'}>
              {completeness.complete ? 'Полнота достигнута' : 'Полнота не достигнута'}
            </Badge>
            {completeness.documents_uncovered.length > 0 ? (
              <span className="text-xs text-muted-foreground">
                Непокрытые документы:{' '}
                {completeness.documents_uncovered
                  .map((item) => `№ ${item.number}`)
                  .join(', ')}
                .
              </span>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Фильтр по категории"
          className="w-auto min-w-[160px]"
          value={categoryFilter}
          onChange={(event) =>
            setCategoryFilter(event.target.value as '' | RequirementCategory)
          }
        >
          <option value="">Все категории</option>
          {REQUIREMENT_CATEGORIES.map((value) => (
            <option key={value} value={value}>
              Категория {value}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Фильтр по типу"
          className="w-auto min-w-[160px]"
          value={typeFilter}
          onChange={(event) =>
            setTypeFilter(event.target.value as '' | RequirementType)
          }
        >
          <option value="">Все типы</option>
          {REQUIREMENT_TYPE_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {REQUIREMENT_TYPE_LABELS[value]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Фильтр по документу"
          className="w-auto min-w-[200px]"
          value={documentFilter}
          onChange={(event) => setDocumentFilter(event.target.value)}
        >
          <option value="">Все документы</option>
          <option value="none">Без документа</option>
          {documents.map((document) => (
            <option key={document.id} value={document.id}>
              № {document.number} – {document.title}
            </option>
          ))}
        </Select>
      </div>

      {requirementsQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось загрузить реестр требований</AlertTitle>
          <AlertDescription>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => requirementsQuery.refetch()}
            >
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <DataTable
              data={filteredRequirements}
              pageSize={20}
              columns={columns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по реестру требований…"
              searchValue={(row) =>
                [
                  row.code,
                  row.document_title ?? '',
                  row.source_edition,
                  row.source_point,
                  row.modality,
                  row.addressee,
                  row.action,
                  row.condition_text,
                  row.category,
                  REQUIREMENT_TYPE_LABELS[row.requirement_type],
                  row.category_d_basis ?? '',
                  PROCESSING_RESULT_LABELS[row.processing_result],
                  row.function_agent ?? '',
                  Object.values(row.org_details ?? {}).join(' '),
                  row.candidate_attributes.join(' '),
                  row.notes,
                ].join(' ')
              }
              emptyTitle="Реестр требований пуст"
              emptyDescription="Выделите элементарные требования из документов корпуса."
              minWidthClassName="min-w-[1500px]"
              toolbar={
                <Button type="button" size="sm" onClick={openCreate} disabled={!canEdit}>
                  <Plus className="h-4 w-4" />
                  Добавить требование
                </Button>
              }
            />
          </CardContent>
        </Card>
      )}

      <RequirementDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setEditing(null)
        }}
        projectId={projectId}
        documents={documents}
        initial={editing}
        onSaved={invalidate}
      />

      {addTarget && activeClassification ? (
        <AddParameterDialog
          open
          onOpenChange={(open) => {
            if (!open) setAddParameterTarget(null)
          }}
          projectId={projectId}
          classificationId={activeClassification.id}
          defaults={{ origin_stage: '2', origin_ref: addTarget.code }}
          feedbackToStage="1"
          onCreated={() => {
            api
              .patch(`/stage2/requirements/${addTarget.id}`, {
                processing_result: 'parameter_added',
              })
              .then(() => {
                invalidate()
                toast.success(
                  `Требование ${addTarget.code}: результат обработки «Параметр добавлен»`,
                )
              })
              .catch((error: unknown) => {
                toast.error(
                  error instanceof ApiError
                    ? error.message
                    : 'Не удалось обновить требование',
                )
              })
            setAddParameterTarget(null)
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить требование?"
        description={
          deleteTarget
            ? `Требование ${deleteTarget.code} будет удалено вместе с записями двойного кодирования.`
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
