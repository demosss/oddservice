import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { ControlMethod, MeasurementItem } from '@/types'

import {
  CONTROL_METHOD_LABELS,
  CONTROL_METHOD_OPTIONS,
  parseOptionalNumber,
} from './stage4'

interface MeasurementFormProps {
  projectId: number
  item: MeasurementItem
  phases: { code: string; name: string }[]
  canEdit: boolean
}

function backupToText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value.map((entry) => String(entry)).join(', ')
}

function parseBackup(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function numberToText(value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  return String(value)
}

export function MeasurementForm({ projectId, item, phases, canEdit }: MeasurementFormProps) {
  const queryClient = useQueryClient()

  const [mainSource, setMainSource] = useState('')
  const [backupSources, setBackupSources] = useState('')
  const [accuracy, setAccuracy] = useState('')
  const [updateRate, setUpdateRate] = useState('')
  const [latency, setLatency] = useState('')
  const [receiver, setReceiver] = useState('')
  const [forecastHorizon, setForecastHorizon] = useState('')
  const [surrogate, setSurrogate] = useState('')
  const [expansionMeasure, setExpansionMeasure] = useState('')
  const [controlByPhase, setControlByPhase] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const data = item.measurement ?? {}
    const dataSources = data.sources ?? { main: '', backup: [] }
    setMainSource(dataSources.main ?? '')
    setBackupSources(backupToText(dataSources.backup))
    setAccuracy(String(data.accuracy_operating ?? ''))
    setUpdateRate(numberToText(data.update_rate_hz))
    setLatency(numberToText(data.latency_sec))
    setReceiver(String(data.receiver ?? ''))
    setForecastHorizon(numberToText(data.forecast_horizon_sec))
    setSurrogate(String(data.surrogate ?? ''))
    setExpansionMeasure(String(data.expansion_measure ?? ''))
    setControlByPhase({ ...(data.control_by_phase ?? {}) })
    setError(null)
  }, [item])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.patch<MeasurementItem>(
        `/projects/${projectId}/stage4/measurement/${item.id}`,
        body,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage4'] })
      toast.success(`Паспорт измерения параметра ${item.code} сохранён`)
    },
    onError: (mutationError) => {
      const message =
        mutationError instanceof ApiError
          ? mutationError.message
          : 'Не удалось сохранить паспорт измерения'
      setError(message)
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    const control: Record<string, ControlMethod> = {}
    for (const phase of phases) {
      const method = controlByPhase[phase.code]
      if (method) control[phase.code] = method as ControlMethod
    }
    saveMutation.mutate({
      sources: {
        main: mainSource.trim(),
        backup: parseBackup(backupSources),
      },
      accuracy_operating: accuracy.trim() || null,
      update_rate_hz: parseOptionalNumber(updateRate),
      latency_sec: parseOptionalNumber(latency),
      receiver: receiver.trim() || null,
      forecast_horizon_sec: parseOptionalNumber(forecastHorizon),
      surrogate: surrogate.trim() || null,
      control_by_phase: control,
      expansion_measure: expansionMeasure.trim() || null,
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Форма 4.6. Паспорт измерения параметра {item.code}
        </CardTitle>
        <CardDescription>
          {item.name}. Сведения об источниках, погрешности, обновлении, получателе и способе
          контроля по фазам. Поля со значением «запрет» ограничивают режим ОА на шаге 12.
        </CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit} noValidate>
        <CardContent className="space-y-4">
          {error ? (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Основной источник данных" htmlFor="measurement-main-source">
              <Input
                id="measurement-main-source"
                value={mainSource}
                onChange={(event) => setMainSource(event.target.value)}
                disabled={!canEdit}
                placeholder="Например, лидар"
              />
            </FormField>
            <FormField
              label="Резервные источники"
              htmlFor="measurement-backup-sources"
              hint="Перечислите через запятую"
            >
              <Input
                id="measurement-backup-sources"
                value={backupSources}
                onChange={(event) => setBackupSources(event.target.value)}
                disabled={!canEdit}
              />
            </FormField>
            <FormField label="Погрешность в рабочих условиях" htmlFor="measurement-accuracy">
              <Input
                id="measurement-accuracy"
                value={accuracy}
                onChange={(event) => setAccuracy(event.target.value)}
                disabled={!canEdit}
                placeholder="± 2 %"
              />
            </FormField>
            <FormField label="Получатель значения" htmlFor="measurement-receiver">
              <Input
                id="measurement-receiver"
                value={receiver}
                onChange={(event) => setReceiver(event.target.value)}
                disabled={!canEdit}
                placeholder="автоматика"
              />
            </FormField>
            <FormField label="Частота обновления, Гц" htmlFor="measurement-update-rate">
              <Input
                id="measurement-update-rate"
                type="number"
                step="any"
                min={0}
                value={updateRate}
                onChange={(event) => setUpdateRate(event.target.value)}
                disabled={!canEdit}
              />
            </FormField>
            <FormField label="Задержка, с" htmlFor="measurement-latency">
              <Input
                id="measurement-latency"
                type="number"
                step="any"
                min={0}
                value={latency}
                onChange={(event) => setLatency(event.target.value)}
                disabled={!canEdit}
              />
            </FormField>
            <FormField label="Горизонт прогноза, с" htmlFor="measurement-forecast-horizon">
              <Input
                id="measurement-forecast-horizon"
                type="number"
                step="any"
                min={0}
                value={forecastHorizon}
                onChange={(event) => setForecastHorizon(event.target.value)}
                disabled={!canEdit}
              />
            </FormField>
            <FormField label="Суррогатный атрибут" htmlFor="measurement-surrogate">
              <Input
                id="measurement-surrogate"
                value={surrogate}
                onChange={(event) => setSurrogate(event.target.value)}
                disabled={!canEdit}
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Способ контроля по фазам</p>
            {phases.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Фазы этапа 3 не заданы. Способы контроля можно заполнить после создания фаз.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {phases.map((phase) => (
                  <FormField
                    key={phase.code}
                    label={`${phase.code} – ${phase.name}`}
                    htmlFor={`measurement-control-${phase.code}`}
                  >
                    <Select
                      id={`measurement-control-${phase.code}`}
                      value={controlByPhase[phase.code] ?? ''}
                      onChange={(event) =>
                        setControlByPhase((previous) => ({
                          ...previous,
                          [phase.code]: event.target.value,
                        }))
                      }
                      disabled={!canEdit}
                    >
                      <option value="">Не задан</option>
                      {CONTROL_METHOD_OPTIONS.map((method) => (
                        <option key={method} value={method}>
                          {CONTROL_METHOD_LABELS[method]}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                ))}
              </div>
            )}
          </div>

          <FormField label="Мера расширения ОЭП" htmlFor="measurement-expansion">
            <Textarea
              id="measurement-expansion"
              rows={2}
              value={expansionMeasure}
              onChange={(event) => setExpansionMeasure(event.target.value)}
              disabled={!canEdit}
            />
          </FormField>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" disabled={!canEdit || saveMutation.isPending}>
            {saveMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Сохранить паспорт
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
