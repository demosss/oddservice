import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CircleDashed, Download, Loader2, Pencil, Plus, Save, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { cn, formatDateTime } from '@/lib/utils'
import type { Checklist, ChecklistAnswer, ChecklistItem, Parameter, Stage1Kappa } from '@/types'

import { ChecklistItemDialog } from './ChecklistItemDialog'
import { CHECKLIST_ANSWER_LABELS, formatNumber } from './stage1'

interface ChecklistTabProps {
  projectId: number
  classificationId: number
  kappa: Stage1Kappa
  canEdit: boolean
  onChanged: () => void
}

function parseChecklistItems(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^\d+\s*[.)]\s*/, '').trim())
    .filter(Boolean)
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function ChecklistTab({ classificationId, kappa, canEdit, onChanged }: ChecklistTabProps) {
  const queryClient = useQueryClient()
  const [selectedChecklistId, setSelectedChecklistId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Checklist | null>(null)
  const [itemDialogOpen, setItemDialogOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<ChecklistItem | null>(null)
  const [deleteItemTarget, setDeleteItemTarget] = useState<ChecklistItem | null>(null)
  const [title, setTitle] = useState('')
  const [source, setSource] = useState('')
  const [itemsText, setItemsText] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const openItemDialog = (item: ChecklistItem | null) => {
    setEditingItem(item)
    setItemDialogOpen(true)
  }

  const checklistsQuery = useQuery({
    queryKey: ['classification', classificationId, 'checklists'],
    queryFn: () => api.get<Checklist[]>(`/classifications/${classificationId}/checklists`),
  })

  const parametersQuery = useQuery({
    queryKey: ['classification', classificationId, 'parameters'],
    queryFn: () => api.get<Parameter[]>(`/classifications/${classificationId}/parameters`),
  })

  const checklists = useMemo(() => checklistsQuery.data ?? [], [checklistsQuery.data])
  const parameters = useMemo(() => parametersQuery.data ?? [], [parametersQuery.data])
  const selectedChecklist = useMemo(() => {
    if (checklists.length === 0) return null
    return checklists.find((item) => item.id === selectedChecklistId) ?? checklists[0]
  }, [checklists, selectedChecklistId])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['classification', classificationId, 'checklists'] })
    onChanged()
  }

  const fileInputRef = useRef<HTMLInputElement>(null)
  const createMutation = useMutation({
    mutationFn: (body: { title: string; source: string; items: { text: string }[] }) =>
      api.post<Checklist>(`/classifications/${classificationId}/checklists`, body),
    onSuccess: (created) => {
      setTitle('')
      setSource('')
      setItemsText('')
      setFormError(null)
      setSelectedChecklistId(created.id)
      toast.success('Контрольный список добавлен')
      invalidate()
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось добавить контрольный список'
      setFormError(message)
      toast.error(message)
    },
  })

  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      let payload: unknown
      try {
        payload = JSON.parse(await file.text())
      } catch {
        throw new Error('Не удалось прочитать JSON. Проверьте содержимое файла.')
      }
      return api.post<Checklist>(`/classifications/${classificationId}/checklists/import`, payload)
    },
    onSuccess: (created) => {
      setFormError(null)
      setSelectedChecklistId(created.id)
      toast.success('Контрольный список загружен из JSON')
      invalidate()
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : 'Не удалось загрузить контрольный список'
      setFormError(message)
      toast.error(message)
    },
  })

  const handleImportFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) importMutation.mutate(file)
  }

  const handleExport = async () => {
    if (!selectedChecklist) return
    try {
      const data = await api.get<Record<string, unknown>>(`/checklists/${selectedChecklist.id}/export`)
      downloadJson(`checklist_${selectedChecklist.id}.json`, data)
      toast.success('Контрольный список сохранён в JSON')
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить контрольный список')
    }
  }

  const deleteMutation = useMutation({
    mutationFn: (checklistId: number) => api.delete(`/checklists/${checklistId}`),
    onSuccess: () => {
      setDeleteTarget(null)
      toast.success('Контрольный список удалён')
      invalidate()
    },
    onError: (error) => {
      setDeleteTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить контрольный список')
    },
  })

  const deleteItemMutation = useMutation({
    mutationFn: (itemId: number) => api.delete(`/checklist-items/${itemId}`),
    onSuccess: () => {
      setDeleteItemTarget(null)
      toast.success('Пункт контрольного списка удалён')
      invalidate()
    },
    onError: (error) => {
      setDeleteItemTarget(null)
      toast.error(error instanceof ApiError ? error.message : 'Не удалось удалить пункт контрольного списка')
    },
  })

  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setFormError('Укажите название контрольного списка')
      return
    }
    const items = parseChecklistItems(itemsText)
    if (items.length === 0) {
      setFormError('Добавьте хотя бы один пункт контрольного списка')
      return
    }
    setFormError(null)
    createMutation.mutate({
      title: cleanTitle,
      source: source.trim(),
      items: items.map((text) => ({ text })),
    })
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Полнота классификации (форма 1.4)</CardTitle>
              <CardDescription>
                Пункт принят, если дан ответ «учтено» со ссылкой на существующий параметр или ответ
                «неприменимо» с непустым обоснованием.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={kappa.complete ? 'default' : 'secondary'} className="font-mono">
                κ = {formatNumber(kappa.kappa, 3)}
              </Badge>
              {kappa.complete ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-label="Полнота подтверждена" />
              ) : (
                <CircleDashed className="h-5 w-5 text-muted-foreground" aria-label="Полнота не подтверждена" />
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
          <span>
            Принято пунктов: <span className="font-medium text-foreground">{kappa.accepted}</span> из{' '}
            {kappa.total}.
          </span>
          <span>
            Контрольных списков: <span className="font-medium text-foreground">{kappa.checklists}</span>{' '}
            (требуется не менее {kappa.checklists_min}).
          </span>
          <span>Для проверки 1.6а требуется κ = 1.</span>
        </CardContent>
      </Card>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять контрольные списки и ответы могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Файл контрольного списка JSON"
        onChange={handleImportFile}
        disabled={!canEdit || importMutation.isPending}
      />
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Добавить контрольный список</CardTitle>
              <CardDescription>
                Укажите происхождение списка и пункты или загрузите готовый файл JSON. Номера пунктов
                назначаются автоматически по порядку строк. Строка вида «1. Текст» тоже поддерживается.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={!canEdit || importMutation.isPending}
            >
              {importMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Загрузить JSON
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-4">
            {formError ? (
              <Alert variant="destructive">
                <AlertTitle>Не удалось добавить список</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="Название списка" htmlFor="checklist-title" required>
                <Input
                  id="checklist-title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Например, контрольный список МАИБ"
                  maxLength={255}
                  disabled={!canEdit}
                />
              </FormField>
              <FormField label="Происхождение списка" htmlFor="checklist-source">
                <Input
                  id="checklist-source"
                  value={source}
                  onChange={(event) => setSource(event.target.value)}
                  placeholder="Например, циркуляр, опрос практиков"
                  disabled={!canEdit}
                />
              </FormField>
            </div>
            <FormField
              label="Пункты списка"
              htmlFor="checklist-items"
              hint="Один пункт на строку. Нумерация «1. Текст» будет удалена автоматически."
              required
            >
              <Textarea
                id="checklist-items"
                rows={5}
                value={itemsText}
                onChange={(event) => setItemsText(event.target.value)}
                placeholder={'1. Ограниченная видимость\n2. Сильный ветер'}
                disabled={!canEdit}
              />
            </FormField>
            <div className="flex justify-end">
              <Button type="submit" disabled={!canEdit || createMutation.isPending}>
                {createMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Добавить список
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Ответы по контрольному списку</CardTitle>
              <CardDescription>
                Выберите список, измените его пункты и заполните ответы. Каждое изменение пересчитывает
                показатель κ.
              </CardDescription>
            </div>
            {checklists.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Выбор контрольного списка"
                  value={selectedChecklist?.id ?? ''}
                  onChange={(event) => setSelectedChecklistId(Number(event.target.value))}
                  className="w-64"
                >
                  {checklists.map((checklist) => (
                    <option key={checklist.id} value={checklist.id}>
                      {checklist.title}
                    </option>
                  ))}
                </Select>
                {selectedChecklist ? (
                  <>
                    <Button type="button" size="sm" onClick={() => openItemDialog(null)} disabled={!canEdit}>
                      <Plus className="h-4 w-4" />
                      Добавить пункт
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={handleExport}>
                      <Download className="h-4 w-4" />
                      Сохранить JSON
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDeleteTarget(selectedChecklist)}
                      disabled={!canEdit}
                      aria-label={`Удалить контрольный список ${selectedChecklist.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                      Удалить
                    </Button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {checklistsQuery.isLoading || parametersQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : checklistsQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось загрузить контрольные списки</AlertTitle>
              <AlertDescription>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => checklistsQuery.refetch()}>
                  Повторить
                </Button>
              </AlertDescription>
            </Alert>
          ) : !selectedChecklist ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Контрольные списки ещё не созданы. Добавьте не менее двух независимых списков разного
              происхождения.
            </p>
          ) : selectedChecklist.items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              В выбранном списке нет пунктов. Нажмите «Добавить пункт», чтобы создать первый.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[1250px] text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Контрольный список</th>
                    <th className="px-3 py-2 font-medium">№ пункта</th>
                    <th className="px-3 py-2 font-medium">Пункт</th>
                    <th className="px-3 py-2 font-medium">Ответ</th>
                    <th className="px-3 py-2 font-medium">Идентификатор параметра или обоснование</th>
                    <th className="px-3 py-2 font-medium">Эксперт</th>
                    <th className="px-3 py-2 font-medium">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedChecklist.items.map((item) => (
                    <ChecklistItemRow
                      key={item.id}
                      item={item}
                      checklistTitle={selectedChecklist.title}
                      parameters={parameters}
                      canEdit={canEdit}
                      onSaved={invalidate}
                      onEdit={() => openItemDialog(item)}
                      onDelete={() => setDeleteItemTarget(item)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {selectedChecklist ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Создан: {formatDateTime(selectedChecklist.created_at)}
              {selectedChecklist.source ? ` · Происхождение: ${selectedChecklist.source}` : ''}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {selectedChecklist ? (
        <ChecklistItemDialog
          open={itemDialogOpen}
          onOpenChange={(open) => {
            setItemDialogOpen(open)
            if (!open) setEditingItem(null)
          }}
          checklistId={selectedChecklist.id}
          initial={editingItem}
          onSaved={invalidate}
        />
      ) : null}

      <ConfirmDialog
        open={deleteItemTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteItemTarget(null)
        }}
        title="Удалить пункт контрольного списка?"
        description={
          deleteItemTarget
            ? `Пункт ${deleteItemTarget.number} «${deleteItemTarget.text}» и его ответ будут удалены без возможности восстановления.`
            : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={() => {
          if (deleteItemTarget) deleteItemMutation.mutate(deleteItemTarget.id)
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Удалить контрольный список?"
        description={
          deleteTarget
            ? `Список «${deleteTarget.title}» и все его пункты (${deleteTarget.items.length}) будут удалены.`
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

interface ChecklistItemRowProps {
  item: ChecklistItem
  checklistTitle: string
  parameters: Parameter[]
  canEdit: boolean
  onSaved: () => void
  onEdit: () => void
  onDelete: () => void
}

function ChecklistItemRow({
  item,
  checklistTitle,
  parameters,
  canEdit,
  onSaved,
  onEdit,
  onDelete,
}: ChecklistItemRowProps) {
  const [answer, setAnswer] = useState<ChecklistAnswer | ''>(item.answer ?? '')
  const [parameterCode, setParameterCode] = useState(item.parameter_code ?? '')
  const [justification, setJustification] = useState(item.justification ?? '')
  const [expert, setExpert] = useState(item.expert ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const saveMutation = useMutation({
    mutationFn: () =>
      api.patch<ChecklistItem>(`/checklist-items/${item.id}`, {
        answer: answer || null,
        parameter_code: answer === 'covered' ? parameterCode || null : null,
        justification: answer === 'not_applicable' ? justification.trim() || null : null,
        expert: expert.trim() || null,
      }),
    onSuccess: (updated) => {
      setAnswer(updated.answer ?? '')
      setParameterCode(updated.parameter_code ?? '')
      setJustification(updated.justification ?? '')
      setExpert(updated.expert ?? '')
      setError(null)
      setSaved(true)
      toast.success(`Ответ по пункту ${item.number} сохранён`)
      onSaved()
    },
    onError: (mutationError) => {
      const message = mutationError instanceof ApiError ? mutationError.message : 'Не удалось сохранить ответ'
      setError(message)
      toast.error(message)
    },
  })

  const handleSave = () => {
    setSaved(false)
    if (answer === 'covered' && !parameterCode) {
      setError('Для ответа «учтено» выберите параметр')
      return
    }
    if (answer === 'not_applicable' && !justification.trim()) {
      setError('Для ответа «неприменимо» укажите обоснование')
      return
    }
    setError(null)
    saveMutation.mutate()
  }

  return (
    <tr className="border-b align-top last:border-0">
      <td className="px-3 py-2 text-muted-foreground">{checklistTitle}</td>
      <td className="px-3 py-2 font-mono">{item.number}</td>
      <td className="max-w-xs px-3 py-2">{item.text}</td>
      <td className="px-3 py-2">
        <Select
          aria-label={`Ответ по пункту ${item.number}`}
          value={answer}
          onChange={(event) => {
            setAnswer(event.target.value as ChecklistAnswer | '')
            setSaved(false)
          }}
          disabled={!canEdit}
        >
          <option value="">Не выбран</option>
          <option value="covered">{CHECKLIST_ANSWER_LABELS.covered}</option>
          <option value="not_applicable">{CHECKLIST_ANSWER_LABELS.not_applicable}</option>
        </Select>
      </td>
      <td className="min-w-[240px] px-3 py-2">
        {answer === 'covered' ? (
          <Select
            aria-label={`Параметр для пункта ${item.number}`}
            value={parameterCode}
            onChange={(event) => {
              setParameterCode(event.target.value)
              setSaved(false)
            }}
            disabled={!canEdit}
          >
            <option value="">– выберите параметр –</option>
            {parameters.map((parameter) => (
              <option key={parameter.id} value={parameter.code}>
                {parameter.code} – {parameter.name}
              </option>
            ))}
          </Select>
        ) : answer === 'not_applicable' ? (
          <Input
            aria-label={`Обоснование для пункта ${item.number}`}
            value={justification}
            onChange={(event) => {
              setJustification(event.target.value)
              setSaved(false)
            }}
            placeholder="Почему элемент неприменим"
            disabled={!canEdit}
          />
        ) : (
          <span className="text-xs text-muted-foreground">Выберите ответ</span>
        )}
      </td>
      <td className="min-w-[140px] px-3 py-2">
        <Input
          aria-label={`Эксперт по пункту ${item.number}`}
          value={expert}
          onChange={(event) => {
            setExpert(event.target.value)
            setSaved(false)
          }}
          placeholder="Имя эксперта"
          disabled={!canEdit}
        />
      </td>
      <td className="min-w-[230px] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleSave}
            disabled={!canEdit || saveMutation.isPending}
            aria-label={`Сохранить пункт ${item.number}`}
          >
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Сохранить
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onEdit}
            disabled={!canEdit}
            aria-label={`Изменить пункт ${item.number}`}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onDelete}
            disabled={!canEdit}
            aria-label={`Удалить пункт ${item.number}`}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
        {error ? (
          <p className="mt-1 text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : saved ? (
          <p className={cn('mt-1 text-xs text-emerald-700')}>Сохранено</p>
        ) : null}
      </td>
    </tr>
  )
}
