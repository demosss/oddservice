import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, FileJson, FileSpreadsheet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiError, download } from '@/lib/api'

import type { WorkflowBoundaryWorkspace, WorkflowSummary } from './types'

export function WorkflowExportPage() {
  const project = useProject()
  const projectId = project.id
  const [jsonPending, setJsonPending] = useState(false)
  const [csvPending, setCsvPending] = useState(false)
  const workflowQuery = useQuery({
    queryKey: ['project', projectId, 'workflow'],
    queryFn: () => api.get<WorkflowSummary>(`/projects/${projectId}/workflow`),
  })
  const boundariesQuery = useQuery({
    queryKey: ['project', projectId, 'workflow', 'boundaries'],
    queryFn: () => api.get<WorkflowBoundaryWorkspace>(`/projects/${projectId}/workflow/boundaries`),
  })

  const exportJson = async () => {
    setJsonPending(true)
    try {
      const data = await api.get<Record<string, unknown>>(`/projects/${projectId}/workflow/export`)
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `project_${projectId}_oep.json`
      link.click()
      URL.revokeObjectURL(url)
      toast.success('JSON-файл сформирован')
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сформировать JSON')
    } finally {
      setJsonPending(false)
    }
  }
  const exportCsv = async () => {
    setCsvPending(true)
    try {
      await download(`/projects/${projectId}/workflow/export/csv`, `project_${projectId}_boundaries.csv`)
      toast.success('CSV-файл сформирован')
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сформировать CSV')
    } finally {
      setCsvPending(false)
    }
  }

  if (workflowQuery.isLoading || boundariesQuery.isLoading) return <Skeleton className="h-72 w-full" />
  const metrics = boundariesQuery.data?.metrics
  const complete = metrics !== undefined && metrics.parameters > 0 && metrics.complete === metrics.parameters

  return (
    <div className="space-y-6">
      <PageHeader
        title="Результаты и экспорт"
        description="Итоговый набор классификации, фаз, систем, функций и граничных значений проекта."
      />
      {!complete ? (
        <Alert>
          <AlertTitle>Данные заполнены не полностью</AlertTitle>
          <AlertDescription>
            Экспорт доступен, но содержит незаполненные значения.
            <Button asChild variant="outline" size="sm" className="ml-3"><Link to={`/projects/${projectId}/boundaries`}>Перейти к границам</Link></Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Alert>
          <AlertTitle>Все граничные значения заполнены</AlertTitle>
          <AlertDescription>Можно выгрузить итоговый результат проекта.</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <FileJson className="h-6 w-6 text-primary" />
            <CardTitle className="text-base">Полный результат JSON</CardTitle>
            <CardDescription>Классификация, фазы, системы, функции, четыре критерия и итоговые границы.</CardDescription>
          </CardHeader>
          <CardContent><Button onClick={exportJson} disabled={jsonPending}><Download className="h-4 w-4" />Скачать JSON</Button></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <FileSpreadsheet className="h-6 w-6 text-primary" />
            <CardTitle className="text-base">Таблица границ CSV</CardTitle>
            <CardDescription>Плоская таблица для просмотра и дальнейшей обработки в Excel.</CardDescription>
          </CardHeader>
          <CardContent><Button onClick={exportCsv} disabled={csvPending}><Download className="h-4 w-4" />Скачать CSV</Button></CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Состав результата</CardTitle></CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <p>Параметров: <strong>{workflowQuery.data?.metrics.parameters ?? 0}</strong></p>
          <p>Фаз: <strong>{workflowQuery.data?.metrics.phases ?? 0}</strong></p>
          <p>Функций: <strong>{workflowQuery.data?.metrics.functions ?? 0}</strong></p>
          <p>Границ готово: <strong>{metrics?.complete ?? 0} из {metrics?.parameters ?? 0}</strong></p>
        </CardContent>
      </Card>
    </div>
  )
}
