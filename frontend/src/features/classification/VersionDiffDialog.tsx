import { useQuery } from '@tanstack/react-query'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { CHANGE_KIND_LABELS, DIFF_FIELD_LABELS } from '@/lib/classification'
import type { ClassificationDiff } from '@/types'

interface VersionDiffDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classificationId: number
  fromVersion: string
  toVersion: string
}

function formatDiffValue(value: unknown): string {
  if (value === null || value === undefined) return '–'
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет'
  if (typeof value === 'string') return value.trim() ? value : '–'
  if (typeof value === 'number') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function DiffTable({
  rows,
  testId,
}: {
  rows: { code: string; name: string; field: string; from: string; to: string }[]
  testId: string
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Нет параметров.</p>
  }
  return (
    <div className="overflow-x-auto rounded-lg border" data-testid={testId}>
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <th className="px-3 py-2 font-medium">Код</th>
            <th className="px-3 py-2 font-medium">Название</th>
            <th className="px-3 py-2 font-medium">Поле</th>
            <th className="px-3 py-2 font-medium">Было</th>
            <th className="px-3 py-2 font-medium">Стало</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.code}-${row.field}-${index}`} className="border-b last:border-0">
              <td className="px-3 py-2">
                <span className="font-mono text-xs text-primary">{row.code}</span>
              </td>
              <td className="px-3 py-2">{row.name || '–'}</td>
              <td className="px-3 py-2">{row.field}</td>
              <td className="px-3 py-2 break-words text-muted-foreground">{row.from}</td>
              <td className="px-3 py-2 break-words">{row.to}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function VersionDiffDialog({
  open,
  onOpenChange,
  classificationId,
  fromVersion,
  toVersion,
}: VersionDiffDialogProps) {
  const diffQuery = useQuery({
    queryKey: ['classification', classificationId, 'diff', fromVersion, toVersion],
    queryFn: () =>
      api.get<ClassificationDiff>(
        `/classifications/${classificationId}/diff?from=${encodeURIComponent(fromVersion)}&to=${encodeURIComponent(toVersion)}`,
      ),
    enabled: open && Boolean(fromVersion) && Boolean(toVersion),
    retry: false,
  })

  const diff = diffQuery.data

  const addedRows = (diff?.added ?? []).map((item) => ({
    code: typeof item.code === 'string' ? item.code : '–',
    name: typeof item.name === 'string' ? item.name : '',
    field: 'Параметр',
    from: '–',
    to: 'Добавлен',
  }))

  const removedRows = (diff?.removed ?? []).map((item) => ({
    code: typeof item.code === 'string' ? item.code : '–',
    name: typeof item.name === 'string' ? item.name : '',
    field: 'Параметр',
    from: 'Удалён',
    to: '–',
  }))

  const changedRows = (diff?.changed ?? []).flatMap((item) =>
    Object.entries(item.fields).map(([field, values]) => ({
      code: item.code,
      name: item.name,
      field: DIFF_FIELD_LABELS[field] ?? field,
      from: formatDiffValue(values.from),
      to: formatDiffValue(values.to),
    })),
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Сравнение версий</DialogTitle>
          <DialogDescription>
            Сравнение версии {fromVersion} с версией{' '}
            {toVersion === 'current' ? 'в текущем состоянии' : toVersion}.
          </DialogDescription>
        </DialogHeader>

        {diffQuery.isLoading ? <Skeleton className="h-48 w-full" /> : null}

        {diffQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось сравнить версии</AlertTitle>
            <AlertDescription>
              {diffQuery.error instanceof ApiError
                ? diffQuery.error.message
                : 'Проверьте соединение с сервером и повторите попытку.'}
            </AlertDescription>
          </Alert>
        ) : null}

        {diff ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Тип изменения:</span>
              <Badge variant="secondary">
                {CHANGE_KIND_LABELS[diff.change_kind] ?? diff.change_kind}
              </Badge>
            </div>

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">
                Добавлены ({addedRows.length})
              </h3>
              <DiffTable rows={addedRows} testId="diff-added" />
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">
                Удалены ({removedRows.length})
              </h3>
              <DiffTable rows={removedRows} testId="diff-removed" />
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">
                Изменены ({changedRows.length})
              </h3>
              <DiffTable rows={changedRows} testId="diff-changed" />
            </section>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
