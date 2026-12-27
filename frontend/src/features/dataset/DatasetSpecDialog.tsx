import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'

import type { DatasetSpec } from './types'

export function DatasetSpecDialog({
  projectId,
  spec,
  open,
  onOpenChange,
}: {
  projectId: number
  spec: DatasetSpec
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [taxonomyName, setTaxonomyName] = useState('')
  const [temporalExtent, setTemporalExtent] = useState('')
  const [spatialExtent, setSpatialExtent] = useState('')
  const [measurements, setMeasurements] = useState('{}')
  const [settings, setSettings] = useState('{}')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setTaxonomyName(spec.taxonomy_name)
    setTemporalExtent(spec.temporal_extent)
    setSpatialExtent(spec.spatial_extent)
    setMeasurements(JSON.stringify(spec.measurement_values, null, 2))
    setSettings(JSON.stringify(spec.settings, null, 2))
    setError('')
  }, [open, spec])

  const mutation = useMutation({
    mutationFn: () => {
      let measurementValues: Record<string, unknown>
      let parsedSettings: Record<string, unknown>
      try {
        measurementValues = JSON.parse(measurements) as Record<string, unknown>
        parsedSettings = JSON.parse(settings) as Record<string, unknown>
      } catch {
        throw new Error('Проверьте синтаксис JSON измерений и настроек')
      }
      return api.patch<DatasetSpec>(`/projects/${projectId}/workflow/functions/${spec.function_id}/dataset`, {
        taxonomy_name: taxonomyName,
        temporal_extent: temporalExtent,
        spatial_extent: spatialExtent,
        measurement_values: measurementValues,
        settings: parsedSettings,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'dataset', spec.function_id] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'workflow'] })
      onOpenChange(false)
      toast.success('Настройки датасета сохранены')
    },
    onError: (requestError) => {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : 'Не удалось сохранить настройки',
      )
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>Настройки классификации и расчётов</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
          <FormField label="Имя таксономии" htmlFor="dataset-taxonomy-name">
            <Input id="dataset-taxonomy-name" value={taxonomyName} onChange={(event) => setTaxonomyName(event.target.value)} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Временная привязка COD" htmlFor="dataset-temporal">
              <Input id="dataset-temporal" value={temporalExtent} onChange={(event) => setTemporalExtent(event.target.value)} />
            </FormField>
            <FormField label="Пространственная привязка COD" htmlFor="dataset-spatial">
              <Input id="dataset-spatial" value={spatialExtent} onChange={(event) => setSpatialExtent(event.target.value)} />
            </FormField>
          </div>
          <FormField label="Значения измерений (JSON)" htmlFor="dataset-measurements">
            <Textarea id="dataset-measurements" rows={10} className="font-mono text-xs" value={measurements} onChange={(event) => setMeasurements(event.target.value)} />
          </FormField>
          <FormField label="Параметры расчёта и правила эскалации (JSON)" htmlFor="dataset-settings">
            <Textarea id="dataset-settings" rows={16} className="font-mono text-xs" value={settings} onChange={(event) => setSettings(event.target.value)} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Отмена</Button>
          <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>Сохранить</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
