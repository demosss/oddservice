import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, FileJson, Layers, LayoutTemplate, Loader2, Upload } from 'lucide-react'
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
import type { ClassificationDetail, ProjectDetail, TransportProfile } from '@/types'

const schema = z.object({
  name: z.string().trim().min(2, 'Укажите название проекта (не менее 2 символов)').max(255),
  description: z.string().max(5000),
  transport_profile_id: z.coerce
    .number({ invalid_type_error: 'Выберите вид транспорта' })
    .int()
    .positive('Выберите вид транспорта'),
})

type FormValues = z.infer<typeof schema>

type ClassificationMode = 'later' | 'empty' | 'template' | 'import'

const MODES: {
  mode: ClassificationMode
  title: string
  description: string
  icon: typeof Layers
}[] = [
  {
    mode: 'empty',
    title: 'Пустая',
    description: 'Создать черновик классификации с пустыми слоями профиля вида транспорта.',
    icon: Layers,
  },
  {
    mode: 'template',
    title: 'Из шаблона вида транспорта',
    description: 'Создать параметры классификации по шаблону выбранного вида транспорта.',
    icon: LayoutTemplate,
  },
  {
    mode: 'import',
    title: 'Загрузить из JSON',
    description: 'Импортировать классификацию из файла формата oep.classification.',
    icon: Upload,
  },
  {
    mode: 'later',
    title: 'Создать позже',
    description: 'Создать проект без классификации и добавить её позже на странице проекта.',
    icon: FileJson,
  },
]

interface ParsedImport {
  value: unknown | null
  error: string | null
  parameters: { code: string; name: string }[]
}

function parseImportText(text: string): ParsedImport {
  if (!text.trim()) {
    return { value: null, error: 'Файл JSON пуст.', parameters: [] }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { value: null, error: 'Не удалось разобрать JSON.', parameters: [] }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { value: null, error: 'Файл импорта должен содержать объект JSON.', parameters: [] }
  }
  const payload = parsed as Record<string, unknown>
  if (payload.format !== 'oep.classification') {
    return {
      value: null,
      error: 'Неверный формат файла: ожидается oep.classification.',
      parameters: [],
    }
  }
  if (payload.format_version !== 1) {
    return {
      value: null,
      error: 'Неподдерживаемая версия формата: ожидается 1.',
      parameters: [],
    }
  }
  if (!Array.isArray(payload.parameters)) {
    return {
      value: null,
      error: 'В файле импорта отсутствует список параметров.',
      parameters: [],
    }
  }
  if (payload.parameters.length === 0) {
    return { value: null, error: 'Список параметров в файле импорта пуст.', parameters: [] }
  }
  const parameters = payload.parameters
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      code: typeof item.code === 'string' ? item.code : '',
      name: typeof item.name === 'string' ? item.name : '',
    }))
  return { value: parsed, error: null, parameters }
}

export function NewProjectPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [step, setStep] = useState<1 | 2>(1)
  const [mode, setMode] = useState<ClassificationMode>('later')
  const [jsonText, setJsonText] = useState('')
  const [fileName, setFileName] = useState('')
  const [modeError, setModeError] = useState<string | null>(null)
  const [projectError, setProjectError] = useState<string | null>(null)
  const [classificationError, setClassificationError] = useState<string | null>(null)
  const [createdProjectId, setCreatedProjectId] = useState<number | null>(null)
  const [pending, setPending] = useState(false)

  const profilesQuery = useQuery({
    queryKey: ['transport-profiles'],
    queryFn: () => api.get<TransportProfile[]>('/transport-profiles'),
    staleTime: 5 * 60_000,
  })

  const {
    register,
    handleSubmit,
    trigger,
    watch,
    setValue,
    formState: { errors },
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

  const parsedImport = useMemo(() => parseImportText(jsonText), [jsonText])

  const createProjectMutation = useMutation({
    mutationFn: (values: FormValues) => api.post<ProjectDetail>('/projects', values),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
  })

  const createClassificationMutation = useMutation({
    mutationFn: ({
      projectId,
      body,
    }: {
      projectId: number
      body: Record<string, unknown>
    }) =>
      api.post<ClassificationDetail>(`/projects/${projectId}/classifications`, body),
    onSuccess: (classification) => {
      queryClient.invalidateQueries({ queryKey: ['project', classification.project_id] })
    },
  })

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setModeError(null)
    try {
      setJsonText(await file.text())
    } catch {
      setJsonText('')
      setModeError('Не удалось прочитать файл.')
    }
  }

  const goToStep2 = async () => {
    setProjectError(null)
    const valid = await trigger(['name', 'description', 'transport_profile_id'])
    if (valid) setStep(2)
  }

  const submit = async (values: FormValues) => {
    setProjectError(null)
    setClassificationError(null)
    setModeError(null)
    if (mode === 'import') {
      if (!jsonText.trim()) {
        setModeError('Загрузите файл JSON классификации.')
        return
      }
      if (parsedImport.error || parsedImport.value === null) {
        setModeError(parsedImport.error ?? 'Некорректный файл импорта.')
        return
      }
    }
    setPending(true)
    let projectId = createdProjectId
    try {
      if (projectId === null) {
        const project = await createProjectMutation.mutateAsync(values)
        projectId = project.id
        setCreatedProjectId(project.id)
        toast.success('Проект создан')
      }
      if (mode === 'later') {
        navigate(`/projects/${projectId}`)
        return
      }
      const body: Record<string, unknown> = { name: values.name.trim(), mode }
      if (mode === 'import') body.payload = parsedImport.value
      await createClassificationMutation.mutateAsync({ projectId, body })
      toast.success('Классификация создана')
      navigate(`/projects/${projectId}/classification`)
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Не удалось выполнить операцию'
      if (projectId !== null) {
        setClassificationError(message)
      } else {
        setProjectError(message)
      }
    } finally {
      setPending(false)
    }
  }

  const onSubmit = (values: FormValues) => {
    void submit(values)
  }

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
          description="Шаг 1: основные сведения и вид транспорта. Шаг 2: способ создания классификации параметров."
        />
        <p className="mb-4 text-sm text-muted-foreground" data-testid="wizard-step">
          Шаг {step} из 2
        </p>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
          {projectError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось создать проект</AlertTitle>
              <AlertDescription>{projectError}</AlertDescription>
            </Alert>
          ) : null}

          {classificationError ? (
            <Alert variant="destructive">
              <AlertTitle>Проект создан, но классификация не создана</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>{classificationError}</p>
                <p>
                  Введённые данные сохранены. Повторите создание классификации или перейдите на
                  страницу проекта и создайте классификацию там.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" disabled={pending}>
                    Повторить создание классификации
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link to={`/projects/${createdProjectId}`}>Перейти к проекту</Link>
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          ) : null}

          {step === 1 ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Основные сведения</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="name">Название проекта</Label>
                    <Input
                      id="name"
                      placeholder="Например, автономный поезд городской линии"
                      {...register('name')}
                    />
                    {errors.name ? (
                      <p className="text-sm text-destructive">{errors.name.message}</p>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="description">Описание</Label>
                    <Textarea
                      id="description"
                      rows={3}
                      placeholder="Назначение, район эксплуатации, краткая постановка задачи"
                      {...register('description')}
                    />
                    {errors.description ? (
                      <p className="text-sm text-destructive">{errors.description.message}</p>
                    ) : null}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Вид автономного транспорта</CardTitle>
                  <CardDescription>
                    От вида транспорта зависят словарь терминов, шаблоны классификации и параметры
                    процедур по умолчанию.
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
                            selectedProfileId === profile.id &&
                              'border-primary bg-primary/5 ring-1 ring-primary',
                          )}
                        >
                          <input
                            type="radio"
                            value={profile.id}
                            className="sr-only"
                            {...register('transport_profile_id', { valueAsNumber: true })}
                          />
                          <span className="text-sm font-medium">{profile.name}</span>
                          <span className="text-xs leading-relaxed text-muted-foreground">
                            {profile.description}
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : null}
                  {errors.transport_profile_id ? (
                    <p className="mt-2 text-sm text-destructive">
                      {errors.transport_profile_id.message}
                    </p>
                  ) : null}
                </CardContent>
              </Card>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" asChild>
                  <Link to="/projects">
                    <ArrowLeft className="h-4 w-4" />
                    К проектам
                  </Link>
                </Button>
                <Button type="button" onClick={goToStep2}>
                  Далее
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Классификация параметров</CardTitle>
                  <CardDescription>
                    Выберите, как поступить с классификацией при создании проекта. Её можно будет
                    создать или дополнить позже.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {modeError ? (
                    <Alert variant="destructive">
                      <AlertTitle>Проверьте выбор классификации</AlertTitle>
                      <AlertDescription>{modeError}</AlertDescription>
                    </Alert>
                  ) : null}
                  <div
                    role="radiogroup"
                    aria-label="Способ создания классификации"
                    className="grid gap-3 sm:grid-cols-2"
                  >
                    {MODES.map((item) => {
                      const Icon = item.icon
                      const active = mode === item.mode
                      return (
                        <button
                          key={item.mode}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setMode(item.mode)
                            setModeError(null)
                          }}
                          className={cn(
                            'flex items-start gap-3 rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            active
                              ? 'border-primary bg-primary/5 ring-1 ring-primary'
                              : 'hover:bg-accent/50',
                          )}
                        >
                          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-primary">
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="space-y-1">
                            <span className="block text-sm font-medium">{item.title}</span>
                            <span className="block text-xs leading-relaxed text-muted-foreground">
                              {item.description}
                            </span>
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {mode === 'import' ? (
                    <div className="space-y-3 rounded-lg border p-4">
                      <Label htmlFor="classification-json">Файл классификации JSON</Label>
                      <Input
                        id="classification-json"
                        type="file"
                        accept=".json,application/json"
                        onChange={handleFile}
                      />
                      {fileName ? (
                        <p className="text-xs text-muted-foreground">Выбран файл: {fileName}</p>
                      ) : null}
                      {jsonText && parsedImport.error ? (
                        <Alert variant="destructive">
                          <AlertTitle>Файл не прошёл проверку</AlertTitle>
                          <AlertDescription>{parsedImport.error}</AlertDescription>
                        </Alert>
                      ) : null}
                      {parsedImport.value !== null ? (
                        <div className="space-y-1 text-sm">
                          <p className="flex items-center gap-1 font-medium text-emerald-700">
                            <Check className="h-4 w-4" />
                            Формат oep.classification подтверждён. Параметров: {parsedImport.parameters.length}.
                          </p>
                          {parsedImport.parameters.length > 0 ? (
                            <ul className="list-inside list-disc text-xs text-muted-foreground">
                              {parsedImport.parameters.slice(0, 5).map((parameter, index) => (
                                <li key={`${parameter.code}-${index}`}>
                                  {parameter.code}
                                  {parameter.name ? ` – ${parameter.name}` : ''}
                                </li>
                              ))}
                              {parsedImport.parameters.length > 5 ? (
                                <li>и ещё {parsedImport.parameters.length - 5}…</li>
                              ) : null}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep(1)}
                  disabled={pending}
                >
                  <ArrowLeft className="h-4 w-4" />
                  Назад
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {mode === 'later' ? 'Создать проект' : 'Создать проект и классификацию'}
                </Button>
              </div>
            </>
          ) : null}
        </form>
      </main>
    </div>
  )
}
