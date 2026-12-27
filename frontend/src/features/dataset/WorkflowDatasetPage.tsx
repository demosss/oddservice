import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileJson, Play, RefreshCw, Settings2 } from 'lucide-react'
import { toast } from 'sonner'

import { PageHeader } from '@/components/layout/PageHeader'
import { useProject } from '@/components/layout/ProjectLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError, download } from '@/lib/api'
import type { WorkflowFunction } from '@/features/workflow/types'

import { DatasetClassesPanel } from './DatasetClassesPanel'
import { DatasetMatrix } from './DatasetMatrix'
import { DatasetSpecDialog } from './DatasetSpecDialog'
import {
  DATASET_MATRIX_LABELS,
  type DatasetMatrixField,
  type DatasetRequirement,
  type DatasetSituation,
  type DatasetSpec,
} from './types'

type TabKey = 'machine' | 'situations' | 'instances' | 'scenes' | 'final'

export function WorkflowDatasetPage() {
  const project = useProject()
  const projectId = project.id
  const canEdit = ['owner', 'manager', 'analyst'].includes(project.role)
  const queryClient = useQueryClient()
  const [functionId, setFunctionId] = useState<number | null>(null)
  const [phaseCode, setPhaseCode] = useState('')
  const [tab, setTab] = useState<TabKey>('machine')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [excluding, setExcluding] = useState<DatasetSituation | null>(null)
  const [exclusionReason, setExclusionReason] = useState('')
  const [matrixField, setMatrixField] = useState<DatasetMatrixField>('n_min')

  const functionsQuery = useQuery({
    queryKey: ['project', projectId, 'workflow', 'functions'],
    queryFn: () => api.get<WorkflowFunction[]>(`/projects/${projectId}/workflow/functions`),
  })
  const functions = useMemo(() => functionsQuery.data ?? [], [functionsQuery.data])
  useEffect(() => {
    if (functionId === null && functions.length > 0) setFunctionId(functions[0].id)
    if (functionId !== null && functions.length > 0 && !functions.some((item) => item.id === functionId)) {
      setFunctionId(functions[0].id)
    }
  }, [functions, functionId])
  const base = functionId ? `/projects/${projectId}/workflow/functions/${functionId}/dataset` : ''
  const specQuery = useQuery({
    queryKey: ['project', projectId, 'dataset', functionId, 'spec'],
    queryFn: () => api.get<DatasetSpec>(base),
    enabled: functionId !== null,
  })
  const spec = specQuery.data
  useEffect(() => {
    if (spec?.phases.length && !spec.phases.some((phase) => phase.code === phaseCode)) {
      setPhaseCode(spec.phases[0].code)
    }
  }, [spec, phaseCode])
  const taxonomyQuery = useQuery({
    queryKey: ['project', projectId, 'dataset', functionId, 'taxonomy'],
    queryFn: () => api.get<{ yaml: string }>(`${base}/taxonomy`),
    enabled: functionId !== null && tab === 'machine',
  })
  const measurementsQuery = useQuery({
    queryKey: ['project', projectId, 'dataset', functionId, 'measurements'],
    queryFn: () => api.get<{ yaml: string }>(`${base}/measurements`),
    enabled: functionId !== null && tab === 'machine',
  })
  const situationsQuery = useQuery({
    queryKey: ['project', projectId, 'dataset', functionId, 'situations', phaseCode],
    queryFn: () => api.get<DatasetSituation[]>(`${base}/situations${phaseCode ? `?phase_code=${phaseCode}` : ''}`),
    enabled: functionId !== null && tab === 'situations',
  })
  const requirementsQuery = useQuery({
    queryKey: ['project', projectId, 'dataset', functionId, 'requirements', phaseCode],
    queryFn: () => api.get<DatasetRequirement[]>(`${base}/requirements${phaseCode ? `?phase_code=${phaseCode}` : ''}`),
    enabled: functionId !== null && ['instances', 'scenes', 'final'].includes(tab),
  })
  const requirements = useMemo(() => requirementsQuery.data ?? [], [requirementsQuery.data])
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'dataset', functionId] })
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
  }
  const mutationError = (error: unknown, fallback: string) =>
    toast.error(error instanceof ApiError ? error.message : fallback)
  const templateMutation = useMutation({
    mutationFn: () => api.post<DatasetSpec>(`${base}/rgb-template`),
    onSuccess: () => {
      invalidate()
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      toast.success('RGB-шаблон загружен: параметры и 13 классов')
    },
    onError: (error) => mutationError(error, 'Не удалось загрузить RGB-шаблон'),
  })
  const generateMutation = useMutation({
    mutationFn: () => api.post(`${base}/situations/generate`),
    onSuccess: () => {
      invalidate()
      toast.success('Ситуации сформированы')
    },
    onError: (error) => mutationError(error, 'Не удалось сформировать ситуации'),
  })
  const calculateMutation = useMutation({
    mutationFn: () => api.post(`${base}/requirements/calculate`),
    onSuccess: () => {
      invalidate()
      toast.success('Требования рассчитаны')
    },
    onError: (error) => mutationError(error, 'Не удалось рассчитать требования'),
  })
  const excludeMutation = useMutation({
    mutationFn: ({ situation, excluded }: { situation: DatasetSituation; excluded: boolean }) =>
      api.patch<DatasetSituation>(`${base}/situations/${situation.id}`, {
        is_excluded: excluded,
        exclusion_reason: excluded ? exclusionReason : '',
      }),
    onSuccess: () => {
      invalidate()
      setExcluding(null)
      setExclusionReason('')
      toast.success('Статус ситуации изменён')
    },
    onError: (error) => mutationError(error, 'Не удалось изменить ситуацию'),
  })

  const exportJson = async () => {
    try {
      const data = await api.get<Record<string, unknown>>(`${base}/export/json`)
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `function_${functionId}_dataset.json`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      mutationError(error, 'Не удалось скачать JSON')
    }
  }
  const activeSituations = useMemo(
    () => (situationsQuery.data ?? []).filter((item) => item.is_active),
    [situationsQuery.data],
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title="Этап 5. Требования к датасету"
        description="Машиночитаемая ОЭП, ситуации и минимальные объёмы обучающих и валидационных экземпляров и сцен."
      >
        {canEdit && functionId ? (
          <Button variant="outline" onClick={() => templateMutation.mutate()} disabled={templateMutation.isPending}>
            Загрузить RGB-шаблон
          </Button>
        ) : null}
      </PageHeader>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-72 space-y-1">
          <label htmlFor="dataset-function" className="text-sm font-medium">Функция</label>
          <Select id="dataset-function" value={functionId ?? ''} onChange={(event) => { setFunctionId(Number(event.target.value)); setPhaseCode('') }}>
            {functions.map((func) => <option key={func.id} value={func.id}>{func.code} — {func.name}</option>)}
          </Select>
        </div>
        <div className="min-w-64 space-y-1">
          <label htmlFor="dataset-phase" className="text-sm font-medium">Фаза рейса</label>
          <Select id="dataset-phase" value={phaseCode} onChange={(event) => setPhaseCode(event.target.value)} disabled={!spec?.phases.length}>
            {(spec?.phases ?? []).map((phase) => <option key={phase.code} value={phase.code}>{phase.code} — {phase.name}</option>)}
          </Select>
        </div>
        {canEdit && functionId ? <Button variant="outline" onClick={() => setSettingsOpen(true)} disabled={!spec}><Settings2 className="h-4 w-4" />Настройки</Button> : null}
      </div>
      {functionsQuery.isLoading || specQuery.isLoading ? <Skeleton className="h-40 w-full" /> : null}
      {!functionsQuery.isLoading && functions.length === 0 ? (
        <Alert><AlertTitle>Функции не найдены</AlertTitle><AlertDescription>Сначала добавьте функцию на этапе 3.</AlertDescription></Alert>
      ) : null}
      {specQuery.isError ? <Alert variant="destructive"><AlertDescription>Не удалось загрузить требования к датасету.</AlertDescription></Alert> : null}
      {spec ? (
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Параметры</p><p className="text-2xl font-semibold">{spec.parameters.length}</p></div>
          <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Ситуации</p><p className="text-2xl font-semibold">{spec.metrics.included_situations} из {spec.metrics.situations}</p></div>
          <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Классы</p><p className="text-2xl font-semibold">{spec.metrics.object_classes}</p></div>
          <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Расчётные пары</p><p className="text-2xl font-semibold">{spec.metrics.requirements}</p></div>
        </div>
      ) : null}
      <div role="tablist" aria-label="Разделы требований к датасету" className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1">
        {([
          ['machine', 'Классификация и измерения'],
          ['situations', 'Ситуации'],
          ['instances', 'Экземпляры'],
          ['scenes', 'Сцены'],
          ['final', 'Итоговые таблицы'],
        ] as [TabKey, string][]).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`rounded-md px-3 py-2 text-sm ${tab === key ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}>
            {label}
          </button>
        ))}
      </div>

      {spec && tab === 'machine' ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="font-medium">Параметры функции</h2>
            <div className="flex flex-wrap gap-2">
              {spec.parameters.map((parameter) => (
                <Badge key={parameter.code} variant={parameter.use_in_situations ? 'default' : 'outline'} title={parameter.name}>
                  {parameter.code} · {parameter.use_in_situations ? 'ось ситуаций' : 'граница / контекст'} · {parameter.dataset_granularity}
                </Badge>
              ))}
            </div>
          </section>
          <div className="grid gap-4 xl:grid-cols-2">
            {([
              ['Листинг 1. Машиночитаемая классификация ОЭП', taxonomyQuery.data?.yaml, 'taxonomy.yaml'],
              ['Листинг 2. Машиночитаемое описание измерений', measurementsQuery.data?.yaml, 'measurements.yaml'],
            ] as const).map(([title, yaml, filename]) => (
              <Card key={title}>
                <CardHeader>
                  <CardTitle className="text-base">{title}</CardTitle>
                  <Button variant="outline" size="sm" onClick={() => download(`${base}/${filename}`, `function_${functionId}_${filename}`)}><Download className="h-4 w-4" />Скачать YAML</Button>
                </CardHeader>
                <CardContent><pre className="max-h-[500px] overflow-auto rounded-md bg-muted p-4 text-xs">{yaml ?? 'Загрузка…'}</pre></CardContent>
              </Card>
            ))}
          </div>
          <DatasetClassesPanel projectId={projectId} spec={spec} canEdit={canEdit} />
        </div>
      ) : null}

      {spec && tab === 'situations' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? <Button onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending}><RefreshCw className="h-4 w-4" />Сформировать ситуации</Button> : null}
            <span className="text-sm text-muted-foreground">Активных: {activeSituations.filter((item) => !item.is_excluded).length}; исключено: {activeSituations.filter((item) => item.is_excluded).length}</span>
          </div>
          <div className="overflow-auto rounded-lg border" style={{ maxHeight: '65vh' }}>
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-muted text-left"><tr><th className="px-3 py-2">Код</th><th className="px-3 py-2">Значения осей</th><th className="px-3 py-2">Статус</th><th className="px-3 py-2">Действие</th></tr></thead>
              <tbody>
                {activeSituations.map((situation) => (
                  <tr key={situation.id} className="border-t">
                    <td className="px-3 py-2 font-mono text-xs">{situation.code}</td>
                    <td className="px-3 py-2 text-xs">{Object.entries(situation.values).map(([key, value]) => `${key}=${value}`).join('; ')}</td>
                    <td className="px-3 py-2"><Badge variant={situation.is_excluded ? 'destructive' : 'secondary'}>{situation.is_excluded ? 'Исключена' : 'Включена'}</Badge>{situation.exclusion_reason ? <p className="mt-1 text-xs">{situation.exclusion_reason}</p> : null}</td>
                    <td className="px-3 py-2">{canEdit ? <Button variant="outline" size="sm" onClick={() => { setExcluding(situation); setExclusionReason(situation.exclusion_reason) }}>{situation.is_excluded ? 'Восстановить' : 'Исключить'}</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {spec && ['instances', 'scenes', 'final'].includes(tab) ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? <Button onClick={() => calculateMutation.mutate()} disabled={calculateMutation.isPending}><Play className="h-4 w-4" />Рассчитать требования</Button> : null}
            <span className="text-sm text-muted-foreground">Строк в текущей фазе: {requirements.length}</span>
          </div>
          {requirementsQuery.isLoading ? <Skeleton className="h-64 w-full" /> : null}
          {tab === 'instances' ? <div className="space-y-6">{(['n_min', 'n_train'] as DatasetMatrixField[]).map((field) => <section key={field} className="space-y-2"><h2 className="font-medium">{DATASET_MATRIX_LABELS[field]}</h2><DatasetMatrix requirements={requirements} field={field} /></section>)}</div> : null}
          {tab === 'scenes' ? <div className="space-y-6">{(['g_min', 'g_train'] as DatasetMatrixField[]).map((field) => <section key={field} className="space-y-2"><h2 className="font-medium">{DATASET_MATRIX_LABELS[field]}</h2><DatasetMatrix requirements={requirements} field={field} /></section>)}</div> : null}
          {tab === 'final' ? (
            <>
              <div className="flex flex-wrap items-end gap-2 rounded-lg border p-4">
                <Select aria-label="Итоговая матрица" value={matrixField} onChange={(event) => setMatrixField(event.target.value as DatasetMatrixField)}>
                  {Object.entries(DATASET_MATRIX_LABELS).map(([field, label]) => <option key={field} value={field}>{label}</option>)}
                </Select>
                <Button variant="outline" onClick={() => download(`${base}/export/xlsx`, `function_${functionId}_dataset.xlsx`)}><Download className="h-4 w-4" />XLSX, 4 листа</Button>
                <Button variant="outline" onClick={() => download(`${base}/export/csv?field=${matrixField}&phase_code=${phaseCode}`, `function_${functionId}_${matrixField}.csv`)}><Download className="h-4 w-4" />CSV</Button>
                <Button variant="outline" onClick={exportJson}><FileJson className="h-4 w-4" />JSON</Button>
              </div>
              <section className="space-y-2"><h2 className="font-medium">{DATASET_MATRIX_LABELS[matrixField]}</h2><DatasetMatrix requirements={requirements} field={matrixField} /></section>
            </>
          ) : null}
        </div>
      ) : null}

      {spec ? <DatasetSpecDialog projectId={projectId} spec={spec} open={settingsOpen} onOpenChange={setSettingsOpen} /> : null}
      <Dialog open={excluding !== null} onOpenChange={(open) => !open && setExcluding(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{excluding?.is_excluded ? 'Восстановить ситуацию?' : 'Исключить ситуацию?'}</DialogTitle></DialogHeader>
          <p className="font-mono text-sm">{excluding?.code}</p>
          {!excluding?.is_excluded ? <Textarea aria-label="Обоснование исключения" placeholder="Обязательное обоснование" value={exclusionReason} onChange={(event) => setExclusionReason(event.target.value)} /> : null}
          <DialogFooter><Button variant="outline" onClick={() => setExcluding(null)}>Отмена</Button><Button disabled={!excluding || (!excluding.is_excluded && !exclusionReason.trim())} onClick={() => excluding && excludeMutation.mutate({ situation: excluding, excluded: !excluding.is_excluded })}>Подтвердить</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
