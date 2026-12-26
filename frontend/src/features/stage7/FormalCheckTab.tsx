import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Play } from 'lucide-react'
import { toast } from 'sonner'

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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type { Stage7FormalCheckReport } from '@/types'

import { FORMAL_PROPERTY_CODES, STAGE7_PROPERTIES } from './stage7'

interface FormalCheckTabProps {
  projectId: number
  canEdit: boolean
}

interface ReportForm {
  automaton: string
  property_code: string
  property_text: string
  result: boolean
  counterexample: string
  fix: string
  rechecked: boolean
}

function emptyForm(): ReportForm {
  return {
    automaton: 'ТС',
    property_code: 'У5',
    property_text: '',
    result: false,
    counterexample: '',
    fix: '',
    rechecked: false,
  }
}

export function FormalCheckTab({ projectId, canEdit }: FormalCheckTabProps) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState<ReportForm>(emptyForm)
  const [errors, setErrors] = useState<string[]>([])

  const reportsQuery = useQuery({
    queryKey: ['project', projectId, 'stage7', 'formal-checks'],
    queryFn: () => api.get<Stage7FormalCheckReport[]>(`/projects/${projectId}/stage7/formal-checks`),
  })
  const reports = useMemo(() => reportsQuery.data ?? [], [reportsQuery.data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage7'] })
  }

  const runMutation = useMutation({
    mutationFn: () =>
      api.post<Stage7FormalCheckReport[]>(`/projects/${projectId}/stage7/formal-checks/run`),
    onSuccess: (result) => {
      invalidate()
      const failed = result.filter((item) => !item.result).length
      if (failed === 0) {
        toast.success(`Проверка выполнена: все свойства истинны (${result.length})`)
      } else {
        toast.warning(`Проверка выполнена: ложных свойств ${failed} из ${result.length}`)
      }
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось выполнить проверку')
    },
  })

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<Stage7FormalCheckReport>(`/projects/${projectId}/stage7/formal-checks`, body),
    onSuccess: () => {
      invalidate()
      toast.success('Запись отчёта сохранена')
      setDialogOpen(false)
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Не удалось сохранить отчёт'
      setErrors([message])
      toast.error(message)
    },
  })

  const openCreate = (report?: Stage7FormalCheckReport) => {
    if (report) {
      setForm({
        automaton: report.automaton,
        property_code: report.property_code,
        property_text: report.property_text,
        result: report.result,
        counterexample: report.counterexample,
        fix: report.fix,
        rechecked: report.rechecked,
      })
    } else {
      setForm(emptyForm())
    }
    setErrors([])
    setDialogOpen(true)
  }

  const updateForm = <K extends keyof ReportForm>(key: K, value: ReportForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.property_code.trim()) {
      setErrors(['Укажите код свойства'])
      return
    }
    saveMutation.mutate({
      automaton: form.automaton.trim() || 'ТС',
      property_code: form.property_code.trim(),
      property_text: form.property_text,
      result: form.result,
      counterexample: form.counterexample,
      fix: form.fix,
      rechecked: form.rechecked,
    })
  }

  const columns: DataTableColumn<Stage7FormalCheckReport>[] = [
    { key: 'automaton', header: 'Автомат', render: (row) => row.automaton, sortValue: (row) => row.automaton },
    {
      key: 'code',
      header: '№ / свойство',
      render: (row) => row.property_code,
      sortValue: (row) => row.property_code,
    },
    {
      key: 'property',
      header: 'Свойство',
      render: (row) => row.property_text || row.name || '–',
      sortValue: (row) => row.property_text,
    },
    {
      key: 'result',
      header: 'Результат',
      render: (row) => (
        <Badge variant={row.result ? 'default' : 'destructive'}>
          {row.result ? 'истинно' : 'ложно'}
        </Badge>
      ),
      sortValue: (row) => (row.result ? 1 : 0),
    },
    {
      key: 'counterexample',
      header: 'Контрпример',
      render: (row) => row.counterexample || '–',
      sortValue: (row) => row.counterexample,
    },
    {
      key: 'fix',
      header: 'Исправление',
      render: (row) => row.fix || '–',
      sortValue: (row) => row.fix,
    },
    {
      key: 'rechecked',
      header: 'Повторная проверка',
      render: (row) => (
        <Badge variant={row.rechecked ? 'default' : 'secondary'}>
          {row.rechecked ? 'да' : 'нет'}
        </Badge>
      ),
      sortValue: (row) => (row.rechecked ? 1 : 0),
    },
    {
      key: 'checked_at',
      header: 'Проверено',
      render: (row) => (row.checked_at ? formatDateTime(row.checked_at) : '–'),
      sortValue: (row) => row.checked_at,
    },
  ]
  if (canEdit) {
    columns.push({
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <Button type="button" variant="ghost" size="sm" onClick={() => openCreate(row)}>
          Исправить
        </Button>
      ),
    })
  }

  if (reportsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  const failedCount = reports.filter((item) => !item.result).length

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Формальная проверка автоматов (форма 7.6)</CardTitle>
              <CardDescription>
                Встроенный анализатор проверяет отсутствие тупиков, путь из ОА не дольше КСР,
                допустимые входы в ОА, подтверждение смены ответственности, достижимость АСт и
                обязательные переходы. Для ложного свойства разберите контрпример, исправьте
                автомат и повторите проверку.
              </CardDescription>
            </div>
            {canEdit ? (
              <Button
                type="button"
                size="sm"
                onClick={() => runMutation.mutate()}
                disabled={runMutation.isPending}
              >
                {runMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                Запустить проверку
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="secondary">Записей: {reports.length}</Badge>
            <Badge variant={failedCount === 0 && reports.length > 0 ? 'default' : 'destructive'}>
              Ложных свойств: {failedCount}
            </Badge>
          </div>
          <div className="rounded-md border px-3 py-2">
            <p className="mb-1 text-sm font-medium">Справочно: свойства ПУЭ У1–У5</p>
            <ul className="space-y-0.5 text-sm text-muted-foreground">
              {STAGE7_PROPERTIES.map((item) => (
                <li key={item.code}>
                  <span className="font-mono">{item.code}</span>. {item.text}
                </li>
              ))}
            </ul>
          </div>
          {reports.length === 0 ? (
            <Alert>
              <AlertDescription>
                Отчёт формальной проверки пуст. Запустите проверку автомата режимов.
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Отчёт формальной проверки</CardTitle>
          <CardDescription>
            № | Автомат | Свойство | Результат | Контрпример | Исправление | Повторная проверка
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={reports}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по отчёту…"
            searchValue={(row) =>
              [row.automaton, row.property_code, row.property_text, row.counterexample].join(' ')
            }
            emptyTitle="Отчёт формальной проверки не заполнен"
            emptyDescription="Запустите встроенную проверку или добавьте запись вручную."
            minWidthClassName="min-w-[1200px]"
            toolbar={
              canEdit ? (
                <Button type="button" size="sm" variant="outline" onClick={() => openCreate()}>
                  Добавить запись
                </Button>
              ) : null
            }
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Запись отчёта формальной проверки</DialogTitle>
            <DialogDescription>
              Форма 7.6. Зафиксируйте свойство, контрпример, исправление и признак повторной
              проверки.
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
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Автомат" htmlFor="stage7-formal-automaton">
                <Input
                  id="stage7-formal-automaton"
                  value={form.automaton}
                  onChange={(event) => updateForm('automaton', event.target.value)}
                />
              </FormField>
              <FormField label="Код свойства" htmlFor="stage7-formal-code" required>
                <Select
                  id="stage7-formal-code"
                  value={form.property_code}
                  onChange={(event) => updateForm('property_code', event.target.value)}
                >
                  {FORMAL_PROPERTY_CODES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField label="Свойство" htmlFor="stage7-formal-text">
              <Textarea
                id="stage7-formal-text"
                rows={2}
                value={form.property_text}
                onChange={(event) => updateForm('property_text', event.target.value)}
              />
            </FormField>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.result}
                  onChange={(event) => updateForm('result', event.target.checked)}
                />
                Свойство истинно
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.rechecked}
                  onChange={(event) => updateForm('rechecked', event.target.checked)}
                />
                Повторная проверка выполнена
              </label>
            </div>
            <FormField label="Контрпример" htmlFor="stage7-formal-counterexample">
              <Textarea
                id="stage7-formal-counterexample"
                rows={2}
                value={form.counterexample}
                onChange={(event) => updateForm('counterexample', event.target.value)}
              />
            </FormField>
            <FormField label="Исправление" htmlFor="stage7-formal-fix">
              <Textarea
                id="stage7-formal-fix"
                rows={2}
                value={form.fix}
                onChange={(event) => updateForm('fix', event.target.value)}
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
                Сохранить запись
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
