import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError } from '@/lib/api'
import type { Stage8CheckReport, Stage8Specification } from '@/types'

import { CheckReportTable } from './CheckReportTable'

interface ChecksTabProps {
  projectId: number
  canEdit: boolean
  onFixStatement: (code: string) => void
}

export function ChecksTab({ projectId, canEdit, onFixStatement }: ChecksTabProps) {
  const queryClient = useQueryClient()
  const specQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'specification'],
    queryFn: () => api.get<Stage8Specification | null>(`/projects/${projectId}/stage8/specification`),
  })
  const specification = specQuery.data ?? null
  const reportQuery = useQuery({
    queryKey: ['project', projectId, 'stage8', 'checks', specification?.id],
    queryFn: () =>
      api.get<Stage8CheckReport | null>(
        `/projects/${projectId}/stage8/specification/${specification?.id}/checks`,
      ),
    enabled: Boolean(specification),
  })

  const runMutation = useMutation({
    mutationFn: () =>
      api.post<Stage8CheckReport>(
        `/projects/${projectId}/stage8/specification/${specification?.id}/checks/run`,
      ),
    onSuccess: (report) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
      if (report.passed) {
        toast.success('Все автоматические проверки пройдены')
      } else {
        toast.warning(`Найдено нарушений: ${report.summary.open_count}`)
      }
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось выполнить проверки')
    },
  })

  if (specQuery.isLoading) return <Skeleton className="h-72 w-full" />

  if (!specification) {
    return (
      <Alert>
        <AlertTitle>Спецификация не создана</AlertTitle>
        <AlertDescription>
          Создайте черновик на вкладке «Спецификация», затем запустите автоматические проверки.
        </AlertDescription>
      </Alert>
    )
  }

  const report = reportQuery.data ?? null

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Автоматические проверки (шаг 8.3 и проверка 8.3а)</CardTitle>
            <CardDescription>
              Типы и области, однозначность, вложенность, полнота и прослеживаемость. После
              исправления проверки повторяются, исправленные нарушения остаются в отчёте с новой
              версией.
            </CardDescription>
          </div>
          {canEdit ? (
            <Button
              type="button"
              onClick={() => runMutation.mutate()}
              disabled={runMutation.isPending}
            >
              {runMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Запустить проверки
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {reportQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : report ? (
          <CheckReportTable
            report={report}
            projectId={projectId}
            canEdit={canEdit && specification.status === 'draft'}
            onFixStatement={onFixStatement}
          />
        ) : (
          <Alert>
            <AlertTitle>Проверки ещё не запускались</AlertTitle>
            <AlertDescription>
              Запустите проверки для версии {specification.version}. Публикация доступна только после
              пройденных проверок.
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
