import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type {
  CodingEntry,
  CodingMatrix,
  CodingSummary as CodingSummaryData,
  NormativeRequirement,
  RequirementCategory,
} from '@/types'

import { CodingSummary } from './CodingSummary'
import { REQUIREMENT_CATEGORIES, REQUIREMENT_TYPE_LABELS } from './stage2'

interface CodingTabProps {
  projectId: number
  canEdit: boolean
}

export function CodingTab({ projectId, canEdit }: CodingTabProps) {
  const queryClient = useQueryClient()
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [formOpen, setFormOpen] = useState(false)
  const [coder1, setCoder1] = useState<RequirementCategory>('А')
  const [coder2, setCoder2] = useState<RequirementCategory>('А')
  const [comment, setComment] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CodingEntry | null>(null)

  const requirementsQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'requirements'],
    queryFn: () =>
      api.get<NormativeRequirement[]>(`/projects/${projectId}/stage2/requirements`),
  })

  const entriesQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'coding'],
    queryFn: () => api.get<CodingEntry[]>(`/projects/${projectId}/stage2/coding`),
  })

  const summaryQuery = useQuery({
    queryKey: ['project', projectId, 'stage2', 'coding', 'summary'],
    queryFn: () =>
      api.get<CodingSummaryData>(`/projects/${projectId}/stage2/coding/summary`),
  })

  const requirements = useMemo(
    () => requirementsQuery.data ?? [],
    [requirementsQuery.data],
  )
  const entries = useMemo(() => entriesQuery.data ?? [], [entriesQuery.data])
  const entryByRequirement = useMemo(
    () => new Map(entries.map((entry) => [entry.requirement_id, entry])),
    [entries],
  )

  const invalidateCoding = () => {
    queryClient.invalidateQueries({
      queryKey: ['project', projectId, 'stage2', 'coding'],
    })
  }

  const toggleSelect = (requirementId: number) => {
    setSelectedIds((previous) => {
      const next = new Set(previous)
      if (next.has(requirementId)) next.delete(requirementId)
      else next.add(requirementId)
      return next
    })
  }

  const openForm = () => {
    setFormError(null)
    setCoder1('А')
    setCoder2('А')
    setComment('')
    setFormOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: async (payload: {
      requirement_ids: number[]
      coder1_category: RequirementCategory
      coder2_category: RequirementCategory
      comment: string
    }) => {
      for (const requirementId of payload.requirement_ids) {
        await api.post<CodingEntry>(`/projects/${projectId}/stage2/coding`, {
          requirement_id: requirementId,
          coder1_category: payload.coder1_category,
          coder2_category: payload.coder2_category,
          comment: payload.comment.trim() || null,
        })
      }
    },
    onSuccess: (_, payload) => {
      toast.success(`Записи протокола сохранены: ${payload.requirement_ids.length}`)
      setSelectedIds(new Set())
      setFormOpen(false)
      invalidateCoding()
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить протокол'
      setFormError(message)
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (entryId: number) => api.delete(`/stage2/coding/${entryId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Запись протокола удалена')
      invalidateCoding()
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось удалить запись',
      )
    },
  })

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (selectedIds.size === 0) {
      setFormError('Выберите хотя бы одно требование')
      return
    }
    setFormError(null)
    saveMutation.mutate({
      requirement_ids: Array.from(selectedIds),
      coder1_category: coder1,
      coder2_category: coder2,
      comment,
    })
  }

  const sampleColumns: DataTableColumn<NormativeRequirement>[] = [
    {
      key: 'select',
      header: 'Выбор',
      render: (row) => (
        <input
          type="checkbox"
          aria-label={`Выбрать требование ${row.code}`}
          className="h-4 w-4 rounded border-input"
          checked={selectedIds.has(row.id)}
          onChange={() => toggleSelect(row.id)}
          disabled={!canEdit}
        />
      ),
    },
    {
      key: 'code',
      header: 'Код',
      render: (row) => <span className="font-mono text-sm">{row.code}</span>,
      sortValue: (row) => row.code,
    },
    {
      key: 'category',
      header: 'Категория реестра',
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
        <span className="text-sm">{REQUIREMENT_TYPE_LABELS[row.requirement_type]}</span>
      ),
      sortValue: (row) => row.requirement_type,
    },
    {
      key: 'content',
      header: 'Действие или условие',
      render: (row) => (
        <span className="text-sm">
          {row.action || row.condition_text || '–'}
        </span>
      ),
      sortValue: (row) => row.action || row.condition_text,
      className: 'max-w-sm',
    },
    {
      key: 'protocol',
      header: 'В протоколе',
      render: (row) =>
        entryByRequirement.has(row.id) ? (
          <Badge variant="default">Да</Badge>
        ) : (
          <Badge variant="muted">Нет</Badge>
        ),
      sortValue: (row) => (entryByRequirement.has(row.id) ? 1 : 0),
    },
  ]

  const protocolColumns: DataTableColumn<CodingEntry>[] = [
    {
      key: 'code',
      header: 'Код требования',
      render: (row) => <span className="font-mono text-sm">{row.requirement_code}</span>,
      sortValue: (row) => row.requirement_code,
    },
    {
      key: 'coder1',
      header: 'Категория кодировщика 1',
      render: (row) => <span className="text-sm">{row.coder1_category}</span>,
      sortValue: (row) => row.coder1_category,
    },
    {
      key: 'coder2',
      header: 'Категория кодировщика 2',
      render: (row) => <span className="text-sm">{row.coder2_category}</span>,
      sortValue: (row) => row.coder2_category,
    },
    {
      key: 'match',
      header: 'Совпадение',
      render: (row) => (
        <Badge variant={row.match ? 'default' : 'destructive'}>
          {row.match ? 'Да' : 'Нет'}
        </Badge>
      ),
      sortValue: (row) => (row.match ? 1 : 0),
    },
    {
      key: 'comment',
      header: 'Комментарий',
      render: (row) => (
        <span className="text-sm text-muted-foreground">{row.comment || '–'}</span>
      ),
      sortValue: (row) => row.comment ?? '',
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Удалить запись ${row.requirement_code}`}
          onClick={() => setDeleteTarget(row)}
          disabled={!canEdit}
        >
          <Trash2 className="h-4 w-4 text-destructive" />
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Двойное кодирование (проверка 2.4а)</h2>
          <p className="text-sm text-muted-foreground">
            Два кодировщика независимо присваивают категории выбранным требованиям. При
            κ &lt; 0,7 правила уточняются и кодирование повторяется.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            invalidateCoding()
            summaryQuery.refetch()
          }}
          disabled={summaryQuery.isFetching}
        >
          <RefreshCw
            className={cn('h-4 w-4', summaryQuery.isFetching && 'animate-spin')}
          />
          Пересчитать
        </Button>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять протокол двойного кодирования могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      {summaryQuery.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось рассчитать сводку двойного кодирования</AlertTitle>
          <AlertDescription>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => summaryQuery.refetch()}
            >
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      ) : summaryQuery.data ? (
        <>
          <CodingSummary summary={summaryQuery.data} />
          <AgreementMatrix matrix={summaryQuery.data.matrix} />
        </>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Выборка требований для кодирования</CardTitle>
          <CardDescription>
            Отметьте требования, которые оба кодировщика оценивают независимо. Повторный
            ввод для того же требования обновляет запись протокола.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {requirementsQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось загрузить требования</AlertTitle>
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
            <DataTable
              pageSize={20}
              data={requirements}
              columns={sampleColumns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Поиск по выборке…"
              searchValue={(row) =>
                [
                  row.code,
                  row.category,
                  REQUIREMENT_TYPE_LABELS[row.requirement_type],
                  row.action,
                  row.condition_text,
                ].join(' ')
              }
              emptyTitle="В реестре нет требований"
              emptyDescription="Добавьте требования на вкладке «Реестр требований»."
              minWidthClassName="min-w-[800px]"
              toolbar={
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">Выбрано: {selectedIds.size}</Badge>
                  <Button
                    type="button"
                    size="sm"
                    onClick={openForm}
                    disabled={!canEdit || selectedIds.size === 0}
                  >
                    Внести в протокол
                  </Button>
                </div>
              }
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Протокол двойного кодирования (форма 2.4)</CardTitle>
          <CardDescription>
            Категории кодировщика 1 и кодировщика 2 по каждому требованию выборки.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={entries}
            pageSize={20}
            columns={protocolColumns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по протоколу…"
            searchValue={(row) =>
              [
                row.requirement_code,
                row.coder1_category,
                row.coder2_category,
                row.match ? 'да' : 'нет',
                row.comment ?? '',
              ].join(' ')
            }
            emptyTitle="Протокол двойного кодирования пуст"
            emptyDescription="Выберите требования и внесите категории двух кодировщиков."
            minWidthClassName="min-w-[760px]"
          />
        </CardContent>
      </Card>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Внести в протокол формы 2.4</DialogTitle>
            <DialogDescription>
              Выбрано требований: {selectedIds.size}. Обозначьте категории двух
              кодировщиков. Комментарий необязателен.
            </DialogDescription>
          </DialogHeader>
          {formError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось сохранить протокол</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Категория кодировщика 1"
                htmlFor="coding-coder1"
                required
              >
                <Select
                  id="coding-coder1"
                  value={coder1}
                  onChange={(event) =>
                    setCoder1(event.target.value as RequirementCategory)
                  }
                >
                  {REQUIREMENT_CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField
                label="Категория кодировщика 2"
                htmlFor="coding-coder2"
                required
              >
                <Select
                  id="coding-coder2"
                  value={coder2}
                  onChange={(event) =>
                    setCoder2(event.target.value as RequirementCategory)
                  }
                >
                  {REQUIREMENT_CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Комментарий" htmlFor="coding-comment">
              <Textarea
                id="coding-comment"
                rows={2}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
                disabled={saveMutation.isPending}
              >
                Отмена
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                Сохранить в протокол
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
        title="Удалить запись протокола?"
        description={
          deleteTarget
            ? `Запись по требованию ${deleteTarget.requirement_code} будет удалена.`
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

function AgreementMatrix({ matrix }: { matrix: CodingMatrix }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Матрица согласия 4×4</CardTitle>
        <CardDescription>
          Строки – категории кодировщика 1. Столбцы – категории кодировщика 2. Приведены
          итоги по строкам и столбцам.
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="px-3 py-2 font-medium">
                Строка / столбец
              </th>
              {matrix.labels.map((label) => (
                <th key={label} scope="col" className="px-3 py-2 text-center font-medium">
                  {label}
                </th>
              ))}
              <th scope="col" className="px-3 py-2 text-center font-medium">
                Итого
              </th>
            </tr>
          </thead>
          <tbody>
            {matrix.labels.map((rowLabel, rowIndex) => (
              <tr key={rowLabel} className="border-b last:border-0">
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  {rowLabel}
                </th>
                {matrix.counts[rowIndex].map((value, columnIndex) => (
                  <td
                    key={`${rowLabel}-${matrix.labels[columnIndex]}`}
                    className={cn(
                      'px-3 py-2 text-center',
                      rowIndex === columnIndex ? 'font-semibold' : 'text-muted-foreground',
                    )}
                  >
                    {value}
                  </td>
                ))}
                <td className="px-3 py-2 text-center font-medium">
                  {matrix.row_totals[rowIndex]}
                </td>
              </tr>
            ))}
            <tr className="bg-muted/40 font-medium">
              <th scope="row" className="px-3 py-2 text-left">
                Итого
              </th>
              {matrix.column_totals.map((value, index) => (
                <td key={`column-${matrix.labels[index]}`} className="px-3 py-2 text-center">
                  {value}
                </td>
              ))}
              <td className="px-3 py-2 text-center">{matrix.total}</td>
            </tr>
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
}
