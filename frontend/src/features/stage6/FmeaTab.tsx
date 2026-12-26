import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { Stage6Event } from '@/types'

import {
  computeEventPriority,
  EVENT_CLASS_OPTIONS,
  formatNumber,
  NUD_TYPE_LABELS,
  NUD_TYPE_OPTIONS,
  parseOptionalNumber,
  PRIORITY_LABELS,
  REACTION_LABELS,
  REACTION_OPTIONS,
} from './stage6'

interface FmeaTabProps {
  projectId: number
  canEdit: boolean
}

interface FmeaForm {
  consequence_cascade: string
  severity_s: string
  occurrence_o: string
  detection_d: string
  nud_type: string
  nud_agent: string
  reaction: string
  event_class: string
  notes: string
}

function formFromEvent(event: Stage6Event): FmeaForm {
  return {
    consequence_cascade: event.consequence_cascade,
    severity_s: String(event.severity_s),
    occurrence_o: String(event.occurrence_o),
    detection_d: String(event.detection_d),
    nud_type: event.nud_type ?? 'none',
    nud_agent: event.nud_agent ?? '',
    reaction: event.reaction ?? '',
    event_class: event.event_class ?? '',
    notes: event.notes,
  }
}

function score(raw: string): number | null {
  const value = parseOptionalNumber(raw)
  if (value === null || !Number.isInteger(value) || value < 1 || value > 10) return null
  return value
}

export function FmeaTab({ projectId, canEdit }: FmeaTabProps) {
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [form, setForm] = useState<FmeaForm | null>(null)

  const eventsQuery = useQuery({
    queryKey: ['project', projectId, 'stage6', 'events'],
    queryFn: () => api.get<Stage6Event[]>(`/projects/${projectId}/stage6/events`),
  })
  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data])
  const selected = useMemo(
    () => events.find((item) => item.id === selectedId) ?? null,
    [events, selectedId],
  )

  useEffect(() => {
    if (selectedId === null && events.length > 0) {
      setSelectedId(events[0].id)
    }
  }, [events, selectedId])

  useEffect(() => {
    if (selected) setForm(formFromEvent(selected))
  }, [selected])

  const update = (key: keyof FmeaForm, value: string) => {
    setForm((current) => (current ? { ...current, [key]: value } : current))
  }

  const s = form ? score(form.severity_s) : null
  const o = form ? score(form.occurrence_o) : null
  const d = form ? score(form.detection_d) : null
  const live = s !== null && o !== null && d !== null ? computeEventPriority(s, o, d) : null

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!selected || !form) throw new Error('Событие не выбрано')
      return api.patch<Stage6Event>(`/projects/${projectId}/stage6/events/${selected.id}`, {
        consequence_cascade: form.consequence_cascade,
        severity_s: score(form.severity_s),
        occurrence_o: score(form.occurrence_o),
        detection_d: score(form.detection_d),
        nud_type: form.nud_type || null,
        nud_agent: form.nud_agent.trim() || null,
        reaction: form.reaction || null,
        event_class: form.event_class || null,
        notes: form.notes,
      })
    },
    onSuccess: () => {
      toast.success('АВПО и STPA сохранены')
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage6'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось сохранить данные АВПО')
    },
  })

  const columns: DataTableColumn<Stage6Event>[] = [
    { key: 'code', header: 'Код', render: (row) => row.code, sortValue: (row) => row.code },
    {
      key: 'cascade',
      header: 'Каскад последствий',
      render: (row) => row.consequence_cascade || '–',
      sortValue: (row) => row.consequence_cascade,
    },
    { key: 's', header: 'S', render: (row) => row.severity_s, sortValue: (row) => row.severity_s },
    { key: 'o', header: 'O', render: (row) => row.occurrence_o, sortValue: (row) => row.occurrence_o },
    { key: 'd', header: 'D', render: (row) => row.detection_d, sortValue: (row) => row.detection_d },
    { key: 'rpn', header: 'RPN', render: (row) => row.rpn, sortValue: (row) => row.rpn },
    {
      key: 'priority',
      header: 'Приоритет',
      render: (row) => (
        <Badge variant={row.priority === 'high' ? 'destructive' : 'secondary'}>
          {row.priority_label || PRIORITY_LABELS[row.priority]}
        </Badge>
      ),
      sortValue: (row) => row.priority,
    },
    {
      key: 'nud',
      header: 'НУД (тип, агент)',
      render: (row) =>
        row.nud_type ? `${NUD_TYPE_LABELS[row.nud_type] ?? row.nud_type}${row.nud_agent ? `, ${row.nud_agent}` : ''}` : '–',
      sortValue: (row) => `${row.nud_type ?? ''} ${row.nud_agent ?? ''}`,
    },
    {
      key: 'reaction',
      header: 'Реакция',
      render: (row) => (row.reaction ? REACTION_LABELS[row.reaction] ?? row.reaction : '–'),
      sortValue: (row) => row.reaction ?? '',
    },
    {
      key: 'class',
      header: 'Класс',
      render: (row) => row.event_class || '–',
      sortValue: (row) => row.event_class ?? '',
    },
  ]

  if (eventsQuery.isLoading) return <Skeleton className="h-72 w-full" />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">АВПО (FMEA) и STPA (форма 6.2)</CardTitle>
          <CardDescription>
            RPN = S · O · D. Приоритет высокий при S ≥ 9 или RPN ≥ 120, средний при
            60 ≤ RPN &lt; 120, иначе низкий. НУД – небезопасные управляющие действия четырёх типов.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormField label="Событие деградации" htmlFor="stage6-fmea-event">
            <Select
              id="stage6-fmea-event"
              value={selectedId === null ? '' : String(selectedId)}
              onChange={(event) => setSelectedId(event.target.value ? Number(event.target.value) : null)}
            >
              <option value="">Выберите событие</option>
              {events.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} – {item.name}
                </option>
              ))}
            </Select>
          </FormField>

          {events.length === 0 ? (
            <Alert>
              <AlertDescription>
                События деградации не заданы. Сначала заполните форму 6.1 на вкладке «События
                деградации».
              </AlertDescription>
            </Alert>
          ) : selected && form ? (
            <>
              <FormField label="Каскад последствий" htmlFor="stage6-fmea-cascade">
                <Textarea
                  id="stage6-fmea-cascade"
                  rows={2}
                  value={form.consequence_cascade}
                  disabled={!canEdit}
                  onChange={(event) => update('consequence_cascade', event.target.value)}
                />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
                <FormField label="Тяжесть S (1–10)" htmlFor="stage6-fmea-s" required>
                  <Input
                    id="stage6-fmea-s"
                    value={form.severity_s}
                    disabled={!canEdit}
                    onChange={(event) => update('severity_s', event.target.value)}
                  />
                </FormField>
                <FormField label="Частота O (1–10)" htmlFor="stage6-fmea-o" required>
                  <Input
                    id="stage6-fmea-o"
                    value={form.occurrence_o}
                    disabled={!canEdit}
                    onChange={(event) => update('occurrence_o', event.target.value)}
                  />
                </FormField>
                <FormField label="Обнаружение D (1–10)" htmlFor="stage6-fmea-d" required>
                  <Input
                    id="stage6-fmea-d"
                    value={form.detection_d}
                    disabled={!canEdit}
                    onChange={(event) => update('detection_d', event.target.value)}
                  />
                </FormField>
                <FormField label="RPN (вычисляется)" htmlFor="stage6-fmea-rpn">
                  <div
                    id="stage6-fmea-rpn"
                    data-testid="fmea-rpn"
                    className="flex h-10 items-center rounded-md border bg-muted/40 px-3 font-semibold"
                  >
                    {live ? live.rpn : '–'}
                  </div>
                </FormField>
                <FormField label="Приоритет" htmlFor="stage6-fmea-priority">
                  <div
                    id="stage6-fmea-priority"
                    data-testid="fmea-priority"
                    className="flex h-10 items-center rounded-md border bg-muted/40 px-3"
                  >
                    {live ? PRIORITY_LABELS[live.priority] : '–'}
                  </div>
                </FormField>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField label="Тип НУД" htmlFor="stage6-fmea-nud">
                  <Select
                    id="stage6-fmea-nud"
                    value={form.nud_type}
                    disabled={!canEdit}
                    onChange={(event) => update('nud_type', event.target.value)}
                  >
                    {NUD_TYPE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {NUD_TYPE_LABELS[option]}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Агент НУД" htmlFor="stage6-fmea-agent">
                  <Input
                    id="stage6-fmea-agent"
                    value={form.nud_agent}
                    disabled={!canEdit}
                    onChange={(event) => update('nud_agent', event.target.value)}
                    placeholder="Например, оператор центра"
                  />
                </FormField>
                <FormField label="Реакция" htmlFor="stage6-fmea-reaction">
                  <Select
                    id="stage6-fmea-reaction"
                    value={form.reaction}
                    disabled={!canEdit}
                    onChange={(event) => update('reaction', event.target.value)}
                  >
                    <option value="">– не задана –</option>
                    {REACTION_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {REACTION_LABELS[option]}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Класс события" htmlFor="stage6-fmea-class">
                  <Select
                    id="stage6-fmea-class"
                    value={form.event_class}
                    disabled={!canEdit}
                    onChange={(event) => update('event_class', event.target.value)}
                  >
                    <option value="">– не задан –</option>
                    {EVENT_CLASS_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>
              <FormField label="Примечание" htmlFor="stage6-fmea-notes">
                <Input
                  id="stage6-fmea-notes"
                  value={form.notes}
                  disabled={!canEdit}
                  onChange={(event) => update('notes', event.target.value)}
                />
              </FormField>
              {canEdit ? (
                <Button
                  type="button"
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending || live === null}
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  Сохранить АВПО и STPA
                </Button>
              ) : null}
            </>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Таблица АВПО и STPA по событиям</CardTitle>
          <CardDescription>
            Сводка формы 6.2. Значения RPN и приоритета пересчитываются сервером при сохранении.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={events}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Поиск по событиям…"
            searchValue={(row) =>
              [row.code, row.name, row.consequence_cascade, row.reaction_label].join(' ')
            }
            emptyTitle="События деградации не заданы"
            emptyDescription="Добавьте события на вкладке «События деградации»."
            minWidthClassName="min-w-[1200px]"
          />
        </CardContent>
      </Card>
      {selected ? (
        <p className="text-xs text-muted-foreground">
          Текущий RPN выбранного события: {formatNumber(selected.rpn, 0)}.
        </p>
      ) : null}
    </div>
  )
}
