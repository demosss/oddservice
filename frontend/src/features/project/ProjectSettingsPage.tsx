import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { formatSettingValue, settingLabel } from '@/lib/settings'
import {
  ASSIGNABLE_ROLES,
  DEFAULT_TERMS,
  ROLE_LABELS,
  TERM_KEYS,
  TERM_LABELS,
  type AssignableRole,
} from '@/lib/terms'
import { cn } from '@/lib/utils'
import type {
  Member,
  ProjectDetail,
  ProjectSettingsResponse,
  TransportProfile,
} from '@/types'

type TabKey = 'terms' | 'settings' | 'members'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'terms', label: 'Терминология' },
  { key: 'settings', label: 'Параметры процедур' },
  { key: 'members', label: 'Участники' },
]

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

export function ProjectSettingsPage() {
  const project = useProject()
  const [tab, setTab] = useState<TabKey>('terms')
  const canEdit = project.role === 'owner' || project.role === 'manager'

  return (
    <div className="space-y-6">
      <PageHeader
        title="Настройки проекта"
        description="Основная информация, терминология, параметры процедур и участники проекта. Настройки действуют только в этом проекте."
      />

      {!canEdit ? (
        <Alert>
          <AlertTitle>Только просмотр</AlertTitle>
          <AlertDescription>
            Изменять настройки проекта могут владелец и руководитель. Обратитесь к ним для внесения
            изменений.
          </AlertDescription>
        </Alert>
      ) : null}

      <GeneralSettingsCard key={project.updated_at} project={project} canEdit={canEdit} />

      <div
        role="tablist"
        aria-label="Разделы настроек"
        className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
      >
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`settings-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`settings-panel-${item.key}`}
            onClick={() => setTab(item.key)}
            className={cn(
              'rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === item.key
                ? 'bg-background font-medium shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`settings-panel-${tab}`}
        aria-labelledby={`settings-tab-${tab}`}
      >
        {tab === 'terms' ? (
          <TerminologyTab
            key={`terms-${project.updated_at}`}
            project={project}
            canEdit={canEdit}
          />
        ) : null}
        {tab === 'settings' ? (
          <SettingsTab
            key={`settings-${project.updated_at}`}
            project={project}
            canEdit={canEdit}
          />
        ) : null}
        {tab === 'members' ? <MembersTab project={project} canEdit={canEdit} /> : null}
      </div>
    </div>
  )
}

function GeneralSettingsCard({ project, canEdit }: { project: ProjectDetail; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description)
  const [validationError, setValidationError] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: (payload: { name: string; description: string }) =>
      api.patch<ProjectDetail>(`/projects/${project.id}`, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', project.id] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      toast.success('Основная информация сохранена')
    },
    onError: (error) => {
      toast.error(errorMessage(error, 'Не удалось сохранить основную информацию'))
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const normalizedName = name.trim()
    if (normalizedName.length < 2) {
      setValidationError('Укажите название проекта (не менее 2 символов)')
      return
    }
    setValidationError(null)
    saveMutation.mutate({ name: normalizedName, description: description.trim() })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Основная информация</CardTitle>
        <CardDescription>Название и описание отображаются на обзоре и в списке проектов.</CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit} noValidate>
        <CardContent className="space-y-4">
          {validationError ? (
            <Alert variant="destructive">
              <AlertDescription>{validationError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="project-name">Название проекта</Label>
            <Input
              id="project-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={255}
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="project-description">Описание</Label>
            <Textarea
              id="project-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Назначение, район эксплуатации, краткая постановка задачи"
              rows={4}
              maxLength={5000}
              disabled={!canEdit}
            />
          </div>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" disabled={!canEdit || saveMutation.isPending}>
            {saveMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Сохранить основную информацию
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

function TerminologyTab({ project, canEdit }: { project: ProjectDetail; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const profilesQuery = useQuery({
    queryKey: ['transport-profiles'],
    queryFn: () => api.get<TransportProfile[]>('/transport-profiles'),
    staleTime: 5 * 60_000,
  })
  const profile = profilesQuery.data?.find(
    (item) => item.id === project.transport_profile_id,
  )
  const [overrides, setOverrides] = useState<Record<string, string>>(() => ({
    ...project.terminology_overrides,
  }))

  const keys = useMemo(() => {
    const present = new Set<string>(TERM_KEYS)
    Object.keys(profile?.config.terms ?? {}).forEach((key) => present.add(key))
    Object.keys(project.terminology_overrides).forEach((key) => present.add(key))
    Object.keys(overrides).forEach((key) => present.add(key))
    const extras = Array.from(present)
      .filter((key) => !TERM_KEYS.includes(key))
      .sort((a, b) => a.localeCompare(b))
    return [...TERM_KEYS.filter((key) => present.has(key)), ...extras]
  }, [profile, project.terminology_overrides, overrides])

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, string>) =>
      api.patch<ProjectDetail>(`/projects/${project.id}`, {
        terminology_overrides: payload,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', project.id] })
      queryClient.invalidateQueries({ queryKey: ['project', project.id, 'terms'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      toast.success('Терминология сохранена')
    },
    onError: (error) => {
      toast.error(errorMessage(error, 'Не удалось сохранить терминологию'))
    },
  })

  const handleSave = () => {
    const payload: Record<string, string> = {}
    for (const key of keys) {
      const value = (overrides[key] ?? '').trim()
      if (value) payload[key] = value
    }
    saveMutation.mutate(payload)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Терминология проекта</CardTitle>
        <CardDescription>
          Пустое поле означает использование значения профиля вида транспорта. Переопределение
          проекта имеет наибольший приоритет.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Ключ</th>
                <th className="py-2 pr-3 font-medium">Значение профиля</th>
                <th className="py-2 pr-3 font-medium">Значение проекта</th>
                <th className="py-2 font-medium">Итоговое значение</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const profileValue = profile?.config.terms?.[key] ?? DEFAULT_TERMS[key] ?? ''
                const override = overrides[key] ?? ''
                const effective = override.trim() || profileValue
                return (
                  <tr key={key} className="border-b last:border-0">
                    <td className="py-2 pr-3">
                      <span className="font-medium">{TERM_LABELS[key] ?? key}</span>
                      <span className="block text-xs text-muted-foreground">{key}</span>
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground">
                      {profilesQuery.isLoading ? 'Загрузка…' : profileValue}
                    </td>
                    <td className="py-2 pr-3">
                      <Input
                        value={override}
                        onChange={(event) =>
                          setOverrides((previous) => ({
                            ...previous,
                            [key]: event.target.value,
                          }))
                        }
                        placeholder={profileValue || 'Значение профиля'}
                        disabled={!canEdit}
                        aria-label={`Переопределение термина ${TERM_LABELS[key] ?? key}`}
                      />
                    </td>
                    <td className="py-2">{effective}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
      <CardFooter className="justify-end">
        <Button
          type="button"
          onClick={handleSave}
          disabled={!canEdit || saveMutation.isPending}
        >
          {saveMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Сохранить терминологию
        </Button>
      </CardFooter>
    </Card>
  )
}

function SettingsTab({ project, canEdit }: { project: ProjectDetail; canEdit: boolean }) {
  const query = useQuery({
    queryKey: ['project', project.id, 'settings'],
    queryFn: () => api.get<ProjectSettingsResponse>(`/projects/${project.id}/settings`),
  })

  if (query.isLoading) {
    return <Skeleton className="h-72 w-full" />
  }

  if (query.isError || !query.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить параметры процедур</AlertTitle>
        <AlertDescription>
          <p>Проверьте соединение с сервером и повторите попытку.</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => query.refetch()}
          >
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  return <SettingsForm project={project} canEdit={canEdit} data={query.data} />
}

function SettingsForm({
  project,
  canEdit,
  data,
}: {
  project: ProjectDetail
  canEdit: boolean
  data: ProjectSettingsResponse
}) {
  const queryClient = useQueryClient()
  const keys = useMemo(
    () => Object.keys(data.defaults).sort((a, b) => settingLabel(a).localeCompare(settingLabel(b))),
    [data.defaults],
  )
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    for (const key of Object.keys(data.defaults)) {
      const value = data.effective[key] ?? data.defaults[key]
      initial[key] = value === undefined || value === null ? '' : String(value)
    }
    return initial
  })
  const [formError, setFormError] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: (settings: Record<string, number | boolean | string>) =>
      api.patch<ProjectDetail>(`/projects/${project.id}`, { settings }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', project.id] })
      queryClient.invalidateQueries({ queryKey: ['project', project.id, 'settings'] })
      toast.success('Параметры процедур сохранены')
    },
    onError: (error) => {
      const message = errorMessage(error, 'Не удалось сохранить параметры процедур')
      setFormError(message)
      toast.error(message)
    },
  })

  const handleSave = () => {
    setFormError(null)
    const next: Record<string, number | boolean | string> = {}
    for (const key of keys) {
      const defaultValue = data.defaults[key]
      const raw = values[key] ?? ''
      if (typeof defaultValue === 'boolean') {
        const parsed = raw === 'true'
        if (parsed !== defaultValue) next[key] = parsed
      } else if (typeof defaultValue === 'number') {
        if (raw.trim() === '') continue
        const parsed = Number(raw)
        if (!Number.isFinite(parsed)) {
          setFormError(`Параметр «${settingLabel(key)}» должен быть числом`)
          return
        }
        if (parsed !== defaultValue) next[key] = parsed
      } else if (raw !== String(defaultValue ?? '')) {
        next[key] = raw
      }
    }
    saveMutation.mutate(next)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Параметры процедур</CardTitle>
        <CardDescription>
          Значения по умолчанию берутся из профиля вида транспорта. Переопределения действуют
          только в этом проекте.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {formError ? (
          <Alert variant="destructive">
            <AlertTitle>Проверьте значения</AlertTitle>
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        ) : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Параметр</th>
                <th className="py-2 pr-3 font-medium">По умолчанию</th>
                <th className="py-2 pr-3 font-medium">Эффективное значение</th>
                <th className="py-2 font-medium">Новое значение</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const defaultValue = data.defaults[key]
                const effective = data.effective[key] ?? defaultValue
                return (
                  <tr key={key} className="border-b last:border-0">
                    <td className="py-2 pr-3">
                      <span className="font-medium">{settingLabel(key)}</span>
                      <span className="block text-xs text-muted-foreground">{key}</span>
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground">
                      {formatSettingValue(defaultValue)}
                    </td>
                    <td className="py-2 pr-3">{formatSettingValue(effective)}</td>
                    <td className="py-2">
                      {typeof defaultValue === 'boolean' ? (
                        <Select
                          value={values[key] ?? 'false'}
                          onChange={(event) =>
                            setValues((previous) => ({
                              ...previous,
                              [key]: event.target.value,
                            }))
                          }
                          disabled={!canEdit}
                          aria-label={settingLabel(key)}
                        >
                          <option value="true">Да</option>
                          <option value="false">Нет</option>
                        </Select>
                      ) : (
                        <Input
                          type={typeof defaultValue === 'number' ? 'number' : 'text'}
                          step={typeof defaultValue === 'number' ? 'any' : undefined}
                          value={values[key] ?? ''}
                          onChange={(event) =>
                            setValues((previous) => ({
                              ...previous,
                              [key]: event.target.value,
                            }))
                          }
                          disabled={!canEdit}
                          aria-label={settingLabel(key)}
                        />
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
      <CardFooter className="justify-end">
        <Button
          type="button"
          onClick={handleSave}
          disabled={!canEdit || saveMutation.isPending}
        >
          {saveMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Сохранить
        </Button>
      </CardFooter>
    </Card>
  )
}

function MembersTab({ project, canEdit }: { project: ProjectDetail; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<AssignableRole>('analyst')
  const [memberToDelete, setMemberToDelete] = useState<Member | null>(null)

  const refreshProject = () => {
    queryClient.invalidateQueries({ queryKey: ['project', project.id] })
    queryClient.invalidateQueries({ queryKey: ['projects'] })
  }

  const addMutation = useMutation({
    mutationFn: (payload: { email: string; role: AssignableRole }) =>
      api.post<Member>(`/projects/${project.id}/members`, payload),
    onSuccess: () => {
      setEmail('')
      toast.success('Участник добавлен')
      refreshProject()
    },
    onError: (error) => {
      toast.error(errorMessage(error, 'Не удалось добавить участника'))
    },
  })

  const updateMutation = useMutation({
    mutationFn: (payload: { memberId: number; role: AssignableRole }) =>
      api.patch<Member>(`/projects/${project.id}/members/${payload.memberId}`, {
        role: payload.role,
      }),
    onSuccess: () => {
      toast.success('Роль участника изменена')
      refreshProject()
    },
    onError: (error) => {
      toast.error(errorMessage(error, 'Не удалось изменить роль участника'))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (memberId: number) =>
      api.delete(`/projects/${project.id}/members/${memberId}`),
    onSuccess: () => {
      setMemberToDelete(null)
      toast.success('Участник удалён')
      refreshProject()
    },
    onError: (error) => {
      setMemberToDelete(null)
      toast.error(errorMessage(error, 'Не удалось удалить участника'))
    },
  })

  const handleAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = email.trim()
    if (!value) {
      toast.error('Укажите email участника')
      return
    }
    addMutation.mutate({ email: value, role })
  }

  const handleDelete = async () => {
    if (!memberToDelete) return
    await deleteMutation.mutateAsync(memberToDelete.id).catch(() => undefined)
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Участники проекта</CardTitle>
          <CardDescription>
            Управлять участниками могут владелец и руководитель. Владельца изменить или удалить
            нельзя.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-[1fr_200px_auto]">
            <div className="space-y-2">
              <Label htmlFor="member-email">Email участника</Label>
              <Input
                id="member-email"
                type="email"
                value={email}
                placeholder="user@example.com"
                onChange={(event) => setEmail(event.target.value)}
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-role">Роль</Label>
              <Select
                id="member-role"
                value={role}
                onChange={(event) => setRole(event.target.value as AssignableRole)}
                disabled={!canEdit}
              >
                {ASSIGNABLE_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {ROLE_LABELS[item]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={!canEdit || addMutation.isPending}>
                {addMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Добавить
              </Button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Участник</th>
                  <th className="py-2 pr-3 font-medium">Роль</th>
                  <th className="py-2 text-right font-medium">Действия</th>
                </tr>
              </thead>
              <tbody>
                {project.members.map((member) => {
                  const isOwner = member.role === 'owner'
                  return (
                    <tr key={member.id} className="border-b last:border-0">
                      <td className="py-3 pr-3">
                        <span className="font-medium">{member.full_name}</span>
                        <span className="block text-xs text-muted-foreground">{member.email}</span>
                      </td>
                      <td className="py-3 pr-3">
                        {isOwner || !canEdit ? (
                          <Badge variant="secondary">{ROLE_LABELS[member.role]}</Badge>
                        ) : (
                          <Select
                            value={member.role}
                            onChange={(event) =>
                              updateMutation.mutate({
                                memberId: member.id,
                                role: event.target.value as AssignableRole,
                              })
                            }
                            disabled={updateMutation.isPending}
                            aria-label={`Роль участника ${member.full_name}`}
                          >
                            {ASSIGNABLE_ROLES.map((item) => (
                              <option key={item} value={item}>
                                {ROLE_LABELS[item]}
                              </option>
                            ))}
                          </Select>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setMemberToDelete(member)}
                          disabled={!canEdit || isOwner || deleteMutation.isPending}
                          aria-label={`Удалить участника ${member.full_name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={memberToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setMemberToDelete(null)
        }}
        title="Удалить участника?"
        description={
          memberToDelete
            ? `${memberToDelete.full_name} (${memberToDelete.email}) потеряет доступ к проекту.`
            : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={handleDelete}
      />
    </div>
  )
}
