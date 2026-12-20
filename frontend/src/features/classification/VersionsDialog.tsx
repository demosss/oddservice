import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileJson, GitCompareArrows } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import { CHANGE_KIND_LABELS } from '@/lib/classification'
import { formatDateTime } from '@/lib/utils'
import type { ClassificationVersion, VersionSnapshotResponse } from '@/types'

import { VersionDiffDialog } from './VersionDiffDialog'

interface VersionsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classificationId: number
  classificationName: string
}

export function VersionsDialog({
  open,
  onOpenChange,
  classificationId,
  classificationName,
}: VersionsDialogProps) {
  const [snapshot, setSnapshot] = useState<VersionSnapshotResponse | null>(null)
  const [snapshotLoading, setSnapshotLoading] = useState(false)
  const [snapshotError, setSnapshotError] = useState<string | null>(null)
  const [fromVersion, setFromVersion] = useState('')
  const [toVersion, setToVersion] = useState('current')
  const [diffOpen, setDiffOpen] = useState(false)

  const versionsQuery = useQuery({
    queryKey: ['classification', classificationId, 'versions'],
    queryFn: () => api.get<ClassificationVersion[]>(`/classifications/${classificationId}/versions`),
    enabled: open,
  })

  useEffect(() => {
    if (!open) return
    const versions = versionsQuery.data ?? []
    if (versions.length === 0) return
    setFromVersion((current) => {
      if (current && versions.some((item) => item.version === current)) return current
      return versions[1]?.version ?? versions[0].version
    })
  }, [open, versionsQuery.data])

  const showSnapshot = async (version: string) => {
    setSnapshotLoading(true)
    setSnapshotError(null)
    try {
      const data = await api.get<VersionSnapshotResponse>(
        `/classifications/${classificationId}/versions/${encodeURIComponent(version)}/snapshot`,
      )
      setSnapshot(data)
    } catch (error) {
      setSnapshot(null)
      setSnapshotError(
        error instanceof ApiError ? error.message : 'Не удалось загрузить снимок версии',
      )
    } finally {
      setSnapshotLoading(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setSnapshot(null)
          setSnapshotError(null)
          setDiffOpen(false)
        }
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>История версий</DialogTitle>
          <DialogDescription>
            Версии классификации «{classificationName}» (форма 1.8).
          </DialogDescription>
        </DialogHeader>

        {versionsQuery.isLoading ? <Skeleton className="h-40 w-full" /> : null}
        {versionsQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить историю версий</AlertTitle>
            <AlertDescription>
              {versionsQuery.error instanceof ApiError
                ? versionsQuery.error.message
                : 'Проверьте соединение с сервером и повторите попытку.'}
            </AlertDescription>
          </Alert>
        ) : null}
        {versionsQuery.data && versionsQuery.data.length > 0 ? (
          <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/30 p-3">
            <div className="space-y-1">
              <label htmlFor="diff-from" className="text-xs font-medium text-muted-foreground">
                С версии
              </label>
              <Select
                id="diff-from"
                value={fromVersion}
                onChange={(event) => setFromVersion(event.target.value)}
                className="w-36"
              >
                {versionsQuery.data.map((item) => (
                  <option key={item.id} value={item.version}>
                    {item.version}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <label htmlFor="diff-to" className="text-xs font-medium text-muted-foreground">
                По версию
              </label>
              <Select
                id="diff-to"
                value={toVersion}
                onChange={(event) => setToVersion(event.target.value)}
                className="w-48"
              >
                <option value="current">Текущее состояние</option>
                {versionsQuery.data.map((item) => (
                  <option key={item.id} value={item.version}>
                    {item.version}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDiffOpen(true)}
              disabled={!fromVersion || !toVersion}
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              Сравнить
            </Button>
          </div>
        ) : null}

        {versionsQuery.data ? (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Версия</th>
                  <th className="px-3 py-2 font-medium">Дата</th>
                  <th className="px-3 py-2 font-medium">Изменение</th>
                  <th className="px-3 py-2 font-medium">Основание</th>
                  <th className="px-3 py-2 font-medium">Утвердил</th>
                  <th className="px-3 py-2 font-medium">Параметров</th>
                  <th className="px-3 py-2 font-medium">Снимок</th>
                </tr>
              </thead>
              <tbody>
                {versionsQuery.data.map((item) => (
                  <tr key={item.id} className="border-b last:border-0">
                    <td className="px-3 py-2">
                      <span className="font-mono text-xs font-medium">{item.version}</span>
                      {item.is_current ? (
                        <Badge variant="secondary" className="ml-2">
                          Текущая
                        </Badge>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {formatDateTime(item.created_at)}
                    </td>
                    <td className="px-3 py-2">
                      {item.change_note ||
                        CHANGE_KIND_LABELS[item.change_reason] ||
                        item.change_reason ||
                        '–'}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{item.basis || '–'}</td>
                    <td className="px-3 py-2">{item.approved_by_name || '–'}</td>
                    <td className="px-3 py-2">{item.parameters_count}</td>
                    <td className="px-3 py-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => showSnapshot(item.version)}
                        disabled={snapshotLoading}
                      >
                        <FileJson className="h-3.5 w-3.5" />
                        Снимок
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {snapshotError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить снимок</AlertTitle>
            <AlertDescription>{snapshotError}</AlertDescription>
          </Alert>
        ) : null}

        {snapshot ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Снимок версии {snapshot.version}</h3>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSnapshot(null)}>
                Закрыть снимок
              </Button>
            </div>
            <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-3 text-xs">
              {JSON.stringify(snapshot.snapshot, null, 2)}
            </pre>
          </div>
        ) : null}

        <VersionDiffDialog
          open={diffOpen}
          onOpenChange={setDiffOpen}
          classificationId={classificationId}
          fromVersion={fromVersion}
          toVersion={toVersion}
        />
      </DialogContent>
    </Dialog>
  )
}
