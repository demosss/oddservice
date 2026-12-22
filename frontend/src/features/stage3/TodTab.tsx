import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { TodConditionRange, TodDescription } from '@/types'

import { TIME_OF_DAY_OPTIONS } from './stage3'

interface TodTabProps {
  projectId: number
  canEdit: boolean
  stage2Exclusions: string[]
}

interface RangeRow {
  key: number
  element: string
  value: string
  transport_kind: string
  source: string
  stage2_constraint: string
  note: string
}

function rangeFromServer(item: string | TodConditionRange, key: number): RangeRow {
  if (typeof item === 'string') {
    return {
      key,
      element: item,
      value: '',
      transport_kind: '',
      source: '',
      stage2_constraint: '',
      note: '',
    }
  }
  const text = String(item.element ?? item.text ?? '')
  return {
    key,
    element: text,
    value: String(item.value ?? ''),
    transport_kind: String(item.transport_kind ?? ''),
    source: String(item.source ?? ''),
    stage2_constraint: String(item.stage2_constraint ?? ''),
    note: String(item.note ?? ''),
  }
}

export function TodTab({ projectId, canEdit, stage2Exclusions }: TodTabProps) {
  const queryClient = useQueryClient()
  const counter = useRef(0)
  const todQuery = useQuery({
    queryKey: ['project', projectId, 'stage3', 'tod'],
    queryFn: () => api.get<TodDescription>(`/projects/${projectId}/stage3/tod`),
  })

  const [purpose, setPurpose] = useState('')
  const [transportations, setTransportations] = useState('')
  const [points, setPoints] = useState('')
  const [schedule, setSchedule] = useState('')
  const [area, setArea] = useState('')
  const [seasonPeriod, setSeasonPeriod] = useState('')
  const [timeOfDay, setTimeOfDay] = useState<string[]>([])
  const [rangeRows, setRangeRows] = useState<RangeRow[]>([])
  const [todPrimeNotes, setTodPrimeNotes] = useState('')
  const [conceptGeneral, setConceptGeneral] = useState('')
  const [conceptCustomer, setConceptCustomer] = useState('')
  const [conceptAgreed, setConceptAgreed] = useState(false)
  const [notes, setNotes] = useState('')

  const newRow = (partial: Partial<RangeRow> = {}): RangeRow => {
    counter.current += 1
    return {
      key: counter.current,
      element: '',
      value: '',
      transport_kind: '',
      source: '',
      stage2_constraint: '',
      note: '',
      ...partial,
    }
  }

  useEffect(() => {
    const data = todQuery.data
    if (!data) return
    setPurpose(data.purpose)
    setTransportations(data.transportations)
    setPoints(data.points)
    setSchedule(data.schedule)
    setArea(data.area)
    setSeasonPeriod(data.season_period)
    setTimeOfDay(data.time_of_day ?? [])
    setRangeRows(
      (data.condition_ranges ?? []).map((item, index) =>
        rangeFromServer(item, index + 1000),
      ),
    )
    setTodPrimeNotes(data.tod_prime_notes)
    setConceptGeneral(data.concept_general)
    setConceptCustomer(data.concept_customer)
    setConceptAgreed(data.concept_agreed)
    setNotes(data.notes)
  }, [todQuery.data])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.put<TodDescription>(`/projects/${projectId}/stage3/tod`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage3'] })
      toast.success('Описание ЦОЭ и концепция эксплуатации сохранены')
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : 'Не удалось сохранить описание ЦОЭ',
      )
    },
  })

  const handleSave = () => {
    saveMutation.mutate({
      purpose: purpose.trim(),
      transportations: transportations.trim(),
      points: points.trim(),
      schedule: schedule.trim(),
      area: area.trim(),
      season_period: seasonPeriod.trim(),
      time_of_day: timeOfDay,
      condition_ranges: rangeRows
        .map((row) => ({
          text: row.element.trim() || row.value.trim(),
          element: row.element.trim(),
          value: row.value.trim(),
          transport_kind: row.transport_kind.trim(),
          source: row.source.trim(),
          stage2_constraint: row.stage2_constraint.trim(),
          note: row.note.trim(),
        }))
        .filter(
          (row) =>
            row.text || row.value || row.transport_kind || row.source || row.stage2_constraint || row.note,
        ),
      tod_prime_notes: todPrimeNotes.trim(),
      concept_general: conceptGeneral.trim(),
      concept_customer: conceptCustomer.trim(),
      concept_agreed: conceptAgreed,
      notes: notes.trim(),
    })
  }

  const toggleTime = (value: string) => {
    setTimeOfDay((previous) =>
      previous.includes(value)
        ? previous.filter((item) => item !== value)
        : [...previous, value],
    )
  }

  const updateRow = (key: number, field: keyof RangeRow, value: string) => {
    setRangeRows((previous) =>
      previous.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    )
  }

  if (todQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  return (
    <div className="space-y-6">
      <Alert>
        <AlertTitle>Согласование с ЦОЭ′ этапа 2</AlertTitle>
        <AlertDescription className="space-y-2">
          {stage2Exclusions.length > 0 ? (
            <>
              <p>На этапе 2 из ЦОЭ исключены условия:</p>
              <ul className="list-inside list-disc space-y-0.5">
                {stage2Exclusions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p>Не включайте эти условия в диапазоны ЦОЭ и зафиксируйте согласование ниже.</p>
            </>
          ) : (
            <p>
              Исключённых условий этапа 2 нет. Если препятствия появились, зафиксируйте
              согласование ЦОЭ с ЦОЭ′ в поле ниже.
            </p>
          )}
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Намеченная эксплуатация и ЦОЭ (форма 3.1)</CardTitle>
          <CardDescription>
            Опишите назначение, пункты, район, период и диапазоны условий. ЦОЭ не сводится к
            линии маршрута: нужны период, время суток и диапазоны условий.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Назначение" htmlFor="tod-purpose" required>
              <Textarea
                id="tod-purpose"
                rows={2}
                value={purpose}
                disabled={!canEdit}
                onChange={(event) => setPurpose(event.target.value)}
              />
            </FormField>
            <FormField label="Перевозки, работы, грузы и пассажиры" htmlFor="tod-transportations">
              <Textarea
                id="tod-transportations"
                rows={2}
                value={transportations}
                disabled={!canEdit}
                onChange={(event) => setTransportations(event.target.value)}
              />
            </FormField>
            <FormField label="Пункты и график" htmlFor="tod-points">
              <Textarea
                id="tod-points"
                rows={2}
                value={points}
                disabled={!canEdit}
                onChange={(event) => setPoints(event.target.value)}
              />
            </FormField>
            <FormField label="График эксплуатации" htmlFor="tod-schedule">
              <Input
                id="tod-schedule"
                value={schedule}
                disabled={!canEdit}
                onChange={(event) => setSchedule(event.target.value)}
              />
            </FormField>
            <FormField label="Район, бассейн, участки" htmlFor="tod-area" required>
              <Textarea
                id="tod-area"
                rows={2}
                value={area}
                disabled={!canEdit}
                onChange={(event) => setArea(event.target.value)}
              />
            </FormField>
            <FormField label="Навигационный период или сезон" htmlFor="tod-season">
              <Input
                id="tod-season"
                value={seasonPeriod}
                disabled={!canEdit}
                onChange={(event) => setSeasonPeriod(event.target.value)}
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Время суток</p>
            <div className="flex flex-wrap gap-4">
              {TIME_OF_DAY_OPTIONS.map((option) => (
                <label key={option} className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input"
                    checked={timeOfDay.includes(option)}
                    disabled={!canEdit}
                    onChange={() => toggleTime(option)}
                  />
                  {option}
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Элементы ЦОЭ и диапазоны условий</p>
              {canEdit ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRangeRows((previous) => [...previous, newRow()])}
                >
                  <Plus className="h-4 w-4" />
                  Добавить элемент ЦОЭ
                </Button>
              ) : null}
            </div>
            {rangeRows.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                Элементы ЦОЭ не добавлены. Нажмите «Добавить элемент ЦОЭ».
              </p>
            ) : (
              <div className="space-y-3">
                {rangeRows.map((row, index) => (
                  <div key={row.key} className="grid gap-2 rounded-md border p-3 md:grid-cols-6">
                    <Input
                      aria-label={`Элемент ЦОЭ ${index + 1}`}
                      placeholder="Элемент ЦОЭ"
                      value={row.element}
                      disabled={!canEdit}
                      onChange={(event) => updateRow(row.key, 'element', event.target.value)}
                    />
                    <Input
                      aria-label={`Значение ${index + 1}`}
                      placeholder="Значение на атрибутах классификации"
                      value={row.value}
                      disabled={!canEdit}
                      onChange={(event) => updateRow(row.key, 'value', event.target.value)}
                    />
                    <Input
                      aria-label={`Вид транспорта ${index + 1}`}
                      placeholder="Вид транспорта"
                      value={row.transport_kind}
                      disabled={!canEdit}
                      onChange={(event) =>
                        updateRow(row.key, 'transport_kind', event.target.value)
                      }
                    />
                    <Input
                      aria-label={`Источник ${index + 1}`}
                      placeholder="Источник"
                      value={row.source}
                      disabled={!canEdit}
                      onChange={(event) => updateRow(row.key, 'source', event.target.value)}
                    />
                    <Input
                      aria-label={`Ограничение ЦОЭ′ ${index + 1}`}
                      placeholder="Ограничение этапа 2 (ЦОЭ′)"
                      value={row.stage2_constraint}
                      disabled={!canEdit}
                      onChange={(event) =>
                        updateRow(row.key, 'stage2_constraint', event.target.value)
                      }
                    />
                    <div className="flex items-center gap-2">
                      <Input
                        aria-label={`Примечание ${index + 1}`}
                        placeholder="Примечание"
                        value={row.note}
                        disabled={!canEdit}
                        onChange={(event) => updateRow(row.key, 'note', event.target.value)}
                      />
                      {canEdit ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Удалить элемент ЦОЭ ${index + 1}`}
                          onClick={() =>
                            setRangeRows((previous) =>
                              previous.filter((item) => item.key !== row.key),
                            )
                          }
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <FormField label="Согласование с ЦОЭ′ этапа 2" htmlFor="tod-prime-notes">
            <Textarea
              id="tod-prime-notes"
              rows={2}
              value={todPrimeNotes}
              disabled={!canEdit}
              onChange={(event) => setTodPrimeNotes(event.target.value)}
            />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Концепция эксплуатации</CardTitle>
          <CardDescription>
            Общая часть должна быть повторно применима к другим заказам и маршрутам. Заказная
            часть содержит грузы, график, пункты и нормы загрузки.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormField label="Общая часть концепции" htmlFor="concept-general">
            <Textarea
              id="concept-general"
              rows={5}
              value={conceptGeneral}
              disabled={!canEdit}
              onChange={(event) => setConceptGeneral(event.target.value)}
            />
          </FormField>
          <FormField label="Заказная часть концепции" htmlFor="concept-customer">
            <Textarea
              id="concept-customer"
              rows={4}
              value={conceptCustomer}
              disabled={!canEdit}
              onChange={(event) => setConceptCustomer(event.target.value)}
            />
          </FormField>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={conceptAgreed}
              disabled={!canEdit}
              onChange={(event) => setConceptAgreed(event.target.checked)}
            />
            Концепция согласована с заказчиком
          </label>
          <FormField label="Примечания" htmlFor="tod-notes">
            <Textarea
              id="tod-notes"
              rows={2}
              value={notes}
              disabled={!canEdit}
              onChange={(event) => setNotes(event.target.value)}
            />
          </FormField>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={handleSave} disabled={!canEdit || saveMutation.isPending}>
              {saveMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Сохранить черновик
            </Button>
            {todQuery.data?.updated_at ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Сохранено
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
