import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { ProjectDetail, TransportProfile } from '@/types'

const schema = z.object({
  name: z.string().trim().min(2, 'Укажите название проекта (не менее 2 символов)').max(255),
  description: z.string().max(5000),
  transport_profile_id: z.coerce
    .number({ invalid_type_error: 'Выберите вид транспорта' })
    .int()
    .positive('Выберите вид транспорта'),
})

type FormValues = z.infer<typeof schema>

export function NewProjectPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const profilesQuery = useQuery({
    queryKey: ['transport-profiles'],
    queryFn: () => api.get<TransportProfile[]>('/transport-profiles'),
    staleTime: 5 * 60_000,
  })

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', description: '', transport_profile_id: 0 },
  })

  const selectedProfileId = watch('transport_profile_id')

  useEffect(() => {
    if (!selectedProfileId && profilesQuery.data && profilesQuery.data.length > 0) {
      setValue('transport_profile_id', profilesQuery.data[0].id)
    }
  }, [profilesQuery.data, selectedProfileId, setValue])

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => api.post<ProjectDetail>('/projects', values),
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      toast.success('Проект создан')
      navigate(`/projects/${project.id}`)
    },
  })

  const onSubmit = (values: FormValues) => {
    createMutation.mutate(values)
  }

  const pending = createMutation.isPending || isSubmitting
  const createError =
    createMutation.error instanceof ApiError
      ? createMutation.error.message
      : createMutation.error
        ? 'Не удалось создать проект'
        : null

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container flex h-16 items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/projects">
              <ArrowLeft className="h-4 w-4" />
              Проекты
            </Link>
          </Button>
          <span className="text-sm text-muted-foreground">/</span>
          <span className="text-sm font-medium">Новый проект</span>
        </div>
      </header>
      <main className="container max-w-4xl py-8">
        <PageHeader
          title="Новый проект"
          description="Укажите название, описание и вид автономного транспорта. Вид транспорта задаёт терминологию и шаблоны для проекта."
        />
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
          {createError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось создать проект</AlertTitle>
              <AlertDescription>{createError}</AlertDescription>
            </Alert>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Основные сведения</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">Название проекта</Label>
                <Input id="name" placeholder="Например, автономный поезд городской линии" {...register('name')} />
                {errors.name ? <p className="text-sm text-destructive">{errors.name.message}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Описание</Label>
                <Textarea
                  id="description"
                  rows={3}
                  placeholder="Назначение, район эксплуатации, краткая постановка задачи"
                  {...register('description')}
                />
                {errors.description ? <p className="text-sm text-destructive">{errors.description.message}</p> : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Вид автономного транспорта</CardTitle>
              <CardDescription>
                От вида транспорта зависят словарь терминов, шаблоны классификации и параметры процедур по умолчанию.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {profilesQuery.isLoading ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {[1, 2, 3, 4].map((item) => (
                    <Skeleton key={item} className="h-24 w-full rounded-lg" />
                  ))}
                </div>
              ) : null}
              {profilesQuery.isError ? (
                <Alert variant="destructive">
                  <AlertTitle>Не удалось загрузить виды транспорта</AlertTitle>
                  <AlertDescription>
                    <p>Проверьте соединение с сервером и повторите попытку.</p>
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => profilesQuery.refetch()}>
                      Повторить
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : null}
              {profilesQuery.data && profilesQuery.data.length === 0 ? (
                <Alert>
                  <AlertTitle>Виды транспорта не добавлены</AlertTitle>
                  <AlertDescription>
                    Создать проект можно после того, как администратор добавит хотя бы один вид
                    транспорта.
                  </AlertDescription>
                </Alert>
              ) : null}
              {profilesQuery.data && profilesQuery.data.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {profilesQuery.data.map((profile) => (
                    <label
                      key={profile.id}
                      className={cn(
                        'relative flex cursor-pointer flex-col gap-1.5 rounded-lg border p-4 transition-colors hover:bg-accent/50',
                        selectedProfileId === profile.id && 'border-primary bg-primary/5 ring-1 ring-primary',
                      )}
                    >
                      <input
                        type="radio"
                        value={profile.id}
                        className="sr-only"
                        {...register('transport_profile_id', { valueAsNumber: true })}
                      />
                      <span className="text-sm font-medium">{profile.name}</span>
                      <span className="text-xs leading-relaxed text-muted-foreground">{profile.description}</span>
                    </label>
                  ))}
                </div>
              ) : null}
              {errors.transport_profile_id ? (
                <p className="mt-2 text-sm text-destructive">{errors.transport_profile_id.message}</p>
              ) : null}
            </CardContent>
          </Card>

          <Alert>
            <AlertTitle>Классификация параметров</AlertTitle>
            <AlertDescription>
              После создания проекта вы сможете создать новую классификацию (пустую или из шаблона вида транспорта) либо
              загрузить существующую. Наполнение классификации выполняется по мере прохождения этапов методики.
            </AlertDescription>
          </Alert>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" asChild>
              <Link to="/projects">
                <ArrowLeft className="h-4 w-4" />
                К проектам
              </Link>
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Создать проект
            </Button>
          </div>
        </form>
      </main>
    </div>
  )
}
