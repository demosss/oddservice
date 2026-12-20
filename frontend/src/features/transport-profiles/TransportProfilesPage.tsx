import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Pencil, Plus, Trash2, Truck } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState } from '@/components/layout/EmptyState'
import { UserMenu } from '@/components/layout/UserMenu'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, ApiError } from '@/lib/api'
import { TERM_KEYS, TERM_LABELS } from '@/lib/terms'
import type {
  TransportProfile,
  TransportProfileConfig,
  TransportProfileTemplate,
} from '@/types'

const createSchema = z.object({
  name: z.string().trim().min(2, 'Укажите название профиля (не менее 2 символов)').max(255),
  code: z
    .string()
    .trim()
    .regex(
      /^[a-z][a-z0-9_]{1,49}$/,
      'Код: строчная латинская буква, затем строчные латинские буквы, цифры или подчёркивание, от 2 до 50 символов',
    ),
  description: z.string().max(5000),
  base_code: z.string().min(1, 'Выберите базовый профиль'),
})

type CreateValues = z.infer<typeof createSchema>

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

function parseConfig(text: string): TransportProfileConfig | null {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    return parsed as TransportProfileConfig
  } catch {
    return null
  }
}

function ProfilesHeader() {
  return (
    <header className="border-b bg-card">
      <div className="container flex h-16 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/projects">
              <ArrowLeft className="h-4 w-4" />
              Проекты
            </Link>
          </Button>
          <span className="text-sm text-muted-foreground">/</span>
          <span className="truncate text-sm font-medium">Виды транспорта</span>
        </div>
        <UserMenu />
      </div>
    </header>
  )
}

export function TransportProfilesPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [createTerms, setCreateTerms] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<TransportProfile | null>(null)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editConfigText, setEditConfigText] = useState('')
  const [profileToDelete, setProfileToDelete] = useState<TransportProfile | null>(null)

  const profilesQuery = useQuery({
    queryKey: ['transport-profiles'],
    queryFn: () => api.get<TransportProfile[]>('/transport-profiles'),
    enabled: user?.global_role === 'admin',
    staleTime: 5 * 60_000,
  })

  const templatesQuery = useQuery({
    queryKey: ['transport-profiles', 'templates'],
    queryFn: () => api.get<TransportProfileTemplate[]>('/transport-profiles/templates'),
    enabled: user?.global_role === 'admin',
    staleTime: 5 * 60_000,
  })

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: '', code: '', description: '', base_code: 'custom' },
  })

  useEffect(() => {
    if (createOpen) {
      reset({ name: '', code: '', description: '', base_code: 'custom' })
      setCreateTerms({})
    }
  }, [createOpen, reset])

  const parsedConfig = useMemo(() => parseConfig(editConfigText), [editConfigText])

  const editTermKeys = useMemo(() => {
    const present = new Set<string>(TERM_KEYS)
    Object.keys(parsedConfig?.terms ?? {}).forEach((key) => present.add(key))
    return [...TERM_KEYS.filter((key) => present.has(key)), ...Array.from(present).filter((key) => !TERM_KEYS.includes(key)).sort()]
  }, [parsedConfig])

  const createMutation = useMutation({
    mutationFn: (payload: {
      name: string
      code: string
      description: string
      base_code: string
      terms?: Record<string, string>
    }) => api.post<TransportProfile>('/transport-profiles', payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transport-profiles'] })
      setCreateOpen(false)
      toast.success('Профиль создан')
    },
    onError: (error) => {
      toast.error(errorMessage(error, 'Не удалось создать профиль'))
    },
  })

  const updateMutation = useMutation({
    mutationFn: (payload: {
      id: number
      name: string
      description: string
      config: TransportProfileConfig
    }) =>
      api.patch<TransportProfile>(`/transport-profiles/${payload.id}`, {
        name: payload.name,
        description: payload.description,
        config: payload.config,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transport-profiles'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      setEditing(null)
      toast.success('Профиль сохранён')
    },
    onError: (error) => {
      toast.error(errorMessage(error, 'Не удалось сохранить профиль'))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (profileId: number) => api.delete(`/transport-profiles/${profileId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transport-profiles'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      setProfileToDelete(null)
      toast.success('Профиль удалён')
    },
    onError: (error) => {
      setProfileToDelete(null)
      toast.error(errorMessage(error, 'Не удалось удалить профиль'))
    },
  })

  if (!user) return null

  const onSubmit = (values: CreateValues) => {
    const terms: Record<string, string> = {}
    for (const key of TERM_KEYS) {
      const value = (createTerms[key] ?? '').trim()
      if (value) terms[key] = value
    }
    createMutation.mutate({
      ...values,
      terms: Object.keys(terms).length > 0 ? terms : undefined,
    })
  }

  const openEdit = (profile: TransportProfile) => {
    setEditing(profile)
    setEditName(profile.name)
    setEditDescription(profile.description)
    setEditConfigText(JSON.stringify(profile.config, null, 2))
  }

  const updateEditTerm = (key: string, value: string) => {
    if (!parsedConfig) return
    const terms = { ...(parsedConfig.terms ?? {}) }
    if (value.trim() === '') {
      delete terms[key]
    } else {
      terms[key] = value
    }
    setEditConfigText(JSON.stringify({ ...parsedConfig, terms }, null, 2))
  }

  const handleSaveEdit = () => {
    if (!editing) return
    if (!editName.trim()) {
      toast.error('Укажите название профиля')
      return
    }
    if (!parsedConfig) {
      toast.error('Исправьте JSON конфигурации перед сохранением')
      return
    }
    updateMutation.mutate({
      id: editing.id,
      name: editName.trim(),
      description: editDescription,
      config: parsedConfig,
    })
  }

  const handleDelete = async () => {
    if (!profileToDelete) return
    await deleteMutation.mutateAsync(profileToDelete.id).catch(() => undefined)
  }

  const createError =
    createMutation.error !== null
      ? errorMessage(createMutation.error, 'Не удалось создать профиль')
      : null
  const updateError =
    updateMutation.error !== null
      ? errorMessage(updateMutation.error, 'Не удалось сохранить профиль')
      : null

  return (
    <div className="min-h-screen bg-background">
      <ProfilesHeader />
      <main className="container max-w-6xl py-8">
        {user.global_role !== 'admin' ? (
          <Alert variant="destructive">
            <AlertTitle>Недостаточно прав</AlertTitle>
            <AlertDescription>
              Управлять видами транспорта может только глобальный администратор.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Виды транспорта</h1>
                <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
                  Виды транспорта задают терминологию, шаблоны и параметры процедур. Добавлять,
                  редактировать и удалять виды транспорта может только администратор.
                </p>
              </div>
              <Button type="button" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                Новый профиль
              </Button>
            </div>

            {profilesQuery.isLoading ? (
              <div className="grid gap-4 md:grid-cols-2">
                {[1, 2, 3, 4].map((item) => (
                  <Skeleton key={item} className="h-40 w-full rounded-xl" />
                ))}
              </div>
            ) : null}

            {profilesQuery.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Не удалось загрузить виды транспорта</AlertTitle>
                <AlertDescription>
                  <p>Проверьте соединение с сервером и повторите попытку.</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => profilesQuery.refetch()}
                  >
                    Повторить
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}

            {profilesQuery.data && profilesQuery.data.length === 0 ? (
              <EmptyState
                icon={Truck}
                title="Виды транспорта не добавлены"
                description="Добавьте первый вид транспорта. Его можно создать на основе шаблона или другого вида транспорта."
                action={
                  <Button type="button" onClick={() => setCreateOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Новый профиль
                  </Button>
                }
              />
            ) : null}

            {profilesQuery.data && profilesQuery.data.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2">
                {profilesQuery.data.map((profile) => (
                  <Card key={profile.id}>
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <CardTitle className="text-base">{profile.name}</CardTitle>
                          <CardDescription className="mt-1">
                            Код: <code className="text-xs">{profile.code}</code>
                          </CardDescription>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-sm text-muted-foreground">
                        {profile.description || 'Описание не заполнено.'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEdit(profile)}
                        >
                          <Pencil className="h-4 w-4" />
                          Редактировать
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={() => setProfileToDelete(profile)}
                        >
                          <Trash2 className="h-4 w-4" />
                          Удалить
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </main>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Новый профиль вида транспорта</DialogTitle>
            <DialogDescription>
              Конфигурация копируется из базового профиля. Термины можно уточнить сразу.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            {createError ? (
              <Alert variant="destructive">
                <AlertTitle>Не удалось создать профиль</AlertTitle>
                <AlertDescription>{createError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="profile-name">Название</Label>
              <Input
                id="profile-name"
                placeholder="Например, скоростная железная дорога"
                {...register('name')}
              />
              {errors.name ? (
                <p className="text-sm text-destructive">{errors.name.message}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-code">Код</Label>
              <Input
                id="profile-code"
                placeholder="high_speed_rail"
                {...register('code')}
              />
              {errors.code ? (
                <p className="text-sm text-destructive">{errors.code.message}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-description">Описание</Label>
              <Textarea
                id="profile-description"
                rows={3}
                placeholder="Назначение профиля и особенности вида транспорта"
                {...register('description')}
              />
              {errors.description ? (
                <p className="text-sm text-destructive">{errors.description.message}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-base">Базовый профиль</Label>
              <Select id="profile-base" {...register('base_code')}>
                <optgroup label="Шаблоны">
                  {(templatesQuery.data ?? []).map((template) => (
                    <option key={`template-${template.code}`} value={template.code}>
                      {template.name}
                    </option>
                  ))}
                </optgroup>
                {(profilesQuery.data ?? []).length > 0 ? (
                  <optgroup label="Созданные виды транспорта">
                    {(profilesQuery.data ?? []).map((profile) => (
                      <option key={`profile-${profile.id}`} value={profile.code}>
                        {profile.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </Select>
              {errors.base_code ? (
                <p className="text-sm text-destructive">{errors.base_code.message}</p>
              ) : null}
            </div>

            <div className="space-y-3">
              <div>
                <p className="text-sm font-medium">Термины</p>
                <p className="text-xs text-muted-foreground">
                  Пустое поле означает использование значения базового профиля.
                </p>
              </div>
              {TERM_KEYS.map((key) => (
                <div
                  key={key}
                  className="grid gap-2 sm:grid-cols-[220px_1fr] sm:items-center"
                >
                  <Label htmlFor={`create-term-${key}`}>{TERM_LABELS[key] ?? key}</Label>
                  <Input
                    id={`create-term-${key}`}
                    value={createTerms[key] ?? ''}
                    placeholder="Значение базового профиля"
                    onChange={(event) =>
                      setCreateTerms((previous) => ({
                        ...previous,
                        [key]: event.target.value,
                      }))
                    }
                  />
                </div>
              ))}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Создать профиль
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Редактирование профиля</DialogTitle>
            <DialogDescription>
              Код профиля не изменяется. Конфигурация задаётся в JSON.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {updateError ? (
              <Alert variant="destructive">
                <AlertTitle>Не удалось сохранить профиль</AlertTitle>
                <AlertDescription>{updateError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="edit-profile-name">Название</Label>
              <Input
                id="edit-profile-name"
                value={editName}
                onChange={(event) => setEditName(event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-profile-description">Описание</Label>
              <Textarea
                id="edit-profile-description"
                rows={3}
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Термины</p>
              {parsedConfig ? (
                <div className="space-y-2">
                  {editTermKeys.map((key) => (
                    <div
                      key={key}
                      className="grid gap-2 sm:grid-cols-[220px_1fr] sm:items-center"
                    >
                      <Label htmlFor={`edit-term-${key}`}>{TERM_LABELS[key] ?? key}</Label>
                      <Input
                        id={`edit-term-${key}`}
                        value={parsedConfig.terms?.[key] ?? ''}
                        placeholder="Значение не задано"
                        onChange={(event) => updateEditTerm(key, event.target.value)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-destructive">
                  Исправьте JSON конфигурации, чтобы редактировать термины.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-profile-config">Конфигурация (JSON)</Label>
              <Textarea
                id="edit-profile-config"
                rows={14}
                className="font-mono text-xs"
                value={editConfigText}
                onChange={(event) => setEditConfigText(event.target.value)}
                spellCheck={false}
              />
              {parsedConfig ? (
                <p className="text-xs text-muted-foreground">JSON корректен.</p>
              ) : (
                <p className="text-sm text-destructive">
                  Некорректный JSON. Проверьте синтаксис перед сохранением.
                </p>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Отмена
            </Button>
            <Button
              type="button"
              onClick={handleSaveEdit}
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={profileToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setProfileToDelete(null)
        }}
        title="Удалить профиль?"
        description={
          profileToDelete
            ? `Профиль «${profileToDelete.name}» будет удалён без возможности восстановления.`
            : undefined
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={handleDelete}
      />
    </div>
  )
}
