import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useProjectTerms } from '@/features/project/useProjectTerms'
import { api, ApiError } from '@/lib/api'
import { term } from '@/lib/terms'
import type { NormativeGroup } from '@/types'

import { ALLOWED_MODE_OPTIONS } from './stage2'

interface NormativeGroupTabProps {
  projectId: number
  canEdit: boolean
}

interface GroupForm {
  transport_kind: string
  class_code: string
  vehicle_type: string
  purpose: string
  area: string
  allowed_modes: string[]
  crew_info: string
  control_center_role: string
  cutoff_date: string
  notes: string
}

const EMPTY_FORM: GroupForm = {
  transport_kind: '',
  class_code: '',
  vehicle_type: '',
  purpose: '',
  area: '',
  allowed_modes: [],
  crew_info: '',
  control_center_role: '',
  cutoff_date: '',
  notes: '',
}

export function NormativeGroupTab({ projectId, canEdit }: NormativeGroupTabProps) {
  const queryClient = useQueryClient()
  const terms = useProjectTerms(projectId)
  const defaultTransportKind = term(terms, 'transport_kind')
  const queryKey = ['project', projectId, 'stage2', 'normative-group']

  const groupQuery = useQuery({
    queryKey,
    queryFn: () =>
      api.get<NormativeGroup>(`/projects/${projectId}/stage2/normative-group`),
  })

  const [form, setForm] = useState<GroupForm>(EMPTY_FORM)
  const [serverError, setServerError] = useState<string | null>(null)

  useEffect(() => {
    const group = groupQuery.data
    if (!group) return
    setForm({
      transport_kind: group.id ? group.transport_kind : defaultTransportKind,
      class_code: group.class_code,
      vehicle_type: group.vehicle_type,
      purpose: group.purpose,
      area: group.area,
      allowed_modes: group.allowed_modes ?? [],
      crew_info: group.crew_info,
      control_center_role: group.control_center_role,
      cutoff_date: group.cutoff_date ?? '',
      notes: group.notes,
    })
  }, [groupQuery.data, defaultTransportKind])

  const update = <K extends keyof GroupForm>(key: K, value: GroupForm[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  const toggleMode = (mode: string) => {
    setForm((previous) => ({
      ...previous,
      allowed_modes: previous.allowed_modes.includes(mode)
        ? previous.allowed_modes.filter((item) => item !== mode)
        : [...previous.allowed_modes, mode],
    }))
  }

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.put<NormativeGroup>(`/projects/${projectId}/stage2/normative-group`, body),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved)
      setServerError(null)
      toast.success('Нормативная группа сохранена')
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить нормативную группу'
      setServerError(message)
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canEdit) return
    setServerError(null)
    saveMutation.mutate({
      transport_kind: form.transport_kind.trim(),
      class_code: form.class_code.trim(),
      vehicle_type: form.vehicle_type.trim(),
      purpose: form.purpose.trim(),
      area: form.area.trim(),
      allowed_modes: form.allowed_modes,
      crew_info: form.crew_info.trim(),
      control_center_role: form.control_center_role.trim(),
      cutoff_date: form.cutoff_date.trim() || null,
      notes: form.notes.trim(),
    })
  }

  if (groupQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (groupQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить нормативную группу</AlertTitle>
        <AlertDescription>
          <p>
            {groupQuery.error instanceof ApiError && groupQuery.error.status === 403
              ? 'У вас нет доступа к этому проекту.'
              : 'Проверьте соединение с сервером и повторите попытку.'}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => groupQuery.refetch()}
          >
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Нормативная группа (шаг 2.1)</h2>
        <p className="text-sm text-muted-foreground">
          Конфигурация автономности, для которой определяется корпус нормативных документов.
          Дата среза фиксирует, какие редакции документов действуют.
        </p>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять нормативную группу могут владелец, руководитель и аналитик.
          </AlertDescription>
        </Alert>
      ) : null}

      {serverError ? (
        <Alert variant="destructive">
          <AlertTitle>Не удалось сохранить нормативную группу</AlertTitle>
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Карточка нормативной группы</CardTitle>
          <CardDescription>
            Поля соответствуют шагу 2.1 методики. Вид транспорта по умолчанию взят из термина
            профиля проекта.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <fieldset disabled={!canEdit} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <FormField
                  label="Вид транспорта"
                  htmlFor="group-transport-kind"
                  hint="По умолчанию значение термина вида транспорта профиля проекта."
                >
                  <Input
                    id="group-transport-kind"
                    value={form.transport_kind}
                    onChange={(event) => update('transport_kind', event.target.value)}
                  />
                </FormField>
                <FormField label="Класс" htmlFor="group-class-code">
                  <Input
                    id="group-class-code"
                    value={form.class_code}
                    onChange={(event) => update('class_code', event.target.value)}
                    placeholder="Например, пассажирское судно"
                  />
                </FormField>
                <FormField label="Тип" htmlFor="group-vehicle-type">
                  <Input
                    id="group-vehicle-type"
                    value={form.vehicle_type}
                    onChange={(event) => update('vehicle_type', event.target.value)}
                    placeholder="Например, судно на подводных крыльях"
                  />
                </FormField>
                <FormField
                  label="Дата среза"
                  htmlFor="group-cutoff-date"
                  hint="Редакции документов, действующие на эту дату."
                >
                  <Input
                    id="group-cutoff-date"
                    type="date"
                    value={form.cutoff_date}
                    onChange={(event) => update('cutoff_date', event.target.value)}
                  />
                </FormField>
              </div>

              <FormField label="Назначение" htmlFor="group-purpose">
                <Textarea
                  id="group-purpose"
                  rows={2}
                  value={form.purpose}
                  onChange={(event) => update('purpose', event.target.value)}
                  placeholder="Назначение и район эксплуатации"
                />
              </FormField>

              <FormField label="Район" htmlFor="group-area">
                <Textarea
                  id="group-area"
                  rows={2}
                  value={form.area}
                  onChange={(event) => update('area', event.target.value)}
                  placeholder="Район плавания или эксплуатации"
                />
              </FormField>

              <FormField label="Допустимые режимы">
                <div className="grid gap-2 sm:grid-cols-2">
                  {ALLOWED_MODE_OPTIONS.map((option) => (
                    <label
                      key={option.value}
                      className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-input"
                        checked={form.allowed_modes.includes(option.value)}
                        onChange={() => toggleMode(option.value)}
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              </FormField>

              <div className="grid gap-4 md:grid-cols-2">
                <FormField label="Состав экипажа" htmlFor="group-crew-info">
                  <Textarea
                    id="group-crew-info"
                    rows={2}
                    value={form.crew_info}
                    onChange={(event) => update('crew_info', event.target.value)}
                    placeholder="Численность, квалификация, вахты"
                  />
                </FormField>
                <FormField
                  label="Роль центра управления"
                  htmlFor="group-control-center-role"
                >
                  <Textarea
                    id="group-control-center-role"
                    rows={2}
                    value={form.control_center_role}
                    onChange={(event) =>
                      update('control_center_role', event.target.value)
                    }
                    placeholder="Удалённый мониторинг, управление, вмешательство"
                  />
                </FormField>
              </div>

              <FormField label="Примечания" htmlFor="group-notes">
                <Textarea
                  id="group-notes"
                  rows={2}
                  value={form.notes}
                  onChange={(event) => update('notes', event.target.value)}
                />
              </FormField>
            </fieldset>

            <div className="flex justify-end">
              <Button type="submit" disabled={!canEdit || saveMutation.isPending}>
                {saveMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Сохранить
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
