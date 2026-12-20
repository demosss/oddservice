import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Layers, LayoutTemplate, Loader2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { Classification, ClassificationDetail, TransportProfile } from '@/types'

export type CreateMode = 'empty' | 'template' | 'import' | 'copy'

const MODES: {
  mode: CreateMode
  title: string
  description: string
  icon: typeof Layers
}[] = [
  {
    mode: 'empty',
    title: 'Пустая классификация',
    description: 'Создать пустую классификацию без слоёв и параметров.',
    icon: Layers,
  },
  {
    mode: 'template',
    title: 'Из шаблона вида транспорта',
    description: 'Создать параметры из шаблона классификации выбранного вида транспорта.',
    icon: LayoutTemplate,
  },
  {
    mode: 'import',
    title: 'Загрузить из JSON',
    description: 'Импортировать классификацию из файла экспорта формата oep.classification.',
    icon: Upload,
  },
  {
    mode: 'copy',
    title: 'Копия существующей',
    description: 'Скопировать параметры классификации из списка классификаций проекта.',
    icon: Copy,
  },
]

interface ParsedJson {
  value: unknown | null
  error: string | null
  parametersCount: number | null
}

function parseJsonText(text: string): ParsedJson {
  if (!text.trim()) return { value: null, error: null, parametersCount: null }
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return {
        value: null,
        error: 'Файл импорта должен содержать объект JSON.',
        parametersCount: null,
      }
    }
    const parameters = (value as { parameters?: unknown }).parameters
    const count = Array.isArray(parameters) ? parameters.length : null
    return { value, error: null, parametersCount: count }
  } catch {
    return { value: null, error: 'Не удалось разобрать JSON.', parametersCount: null }
  }
}

interface ClassificationCreateScreenProps {
  projectId: number
  defaultProfileId: number
  existing: Classification[]
  canEdit: boolean
  onCreated: (classificationId: number) => void
  onCancel?: () => void
}

export function ClassificationCreateScreen({
  projectId,
  defaultProfileId,
  existing,
  canEdit,
  onCreated,
  onCancel,
}: ClassificationCreateScreenProps) {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<CreateMode>('empty')
  const [name, setName] = useState('Классификация ОЭП')
  const [profileId, setProfileId] = useState(String(defaultProfileId))
  const [jsonText, setJsonText] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const profilesQuery = useQuery({
    queryKey: ['transport-profiles'],
    queryFn: () => api.get<TransportProfile[]>('/transport-profiles'),
    staleTime: 5 * 60_000,
  })

  const parsedJson = useMemo(() => parseJsonText(jsonText), [jsonText])

  const createMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<ClassificationDetail>(`/projects/${projectId}/classifications`, body),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      toast.success('Классификация создана')
      onCreated(created.id)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось создать классификацию'
      setFormError(message)
      toast.error(message)
    },
  })

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      setJsonText(text)
    } catch {
      setFormError('Не удалось прочитать файл.')
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    const cleanName = name.trim()
    if (!cleanName) {
      setFormError('Укажите название классификации.')
      return
    }
    if (!profileId) {
      setFormError('Выберите вид транспорта.')
      return
    }
    const body: Record<string, unknown> = {
      name: cleanName,
      mode,
      transport_profile_id: Number(profileId),
    }
    if (mode === 'import') {
      if (!jsonText.trim()) {
        setFormError('Загрузите файл JSON или вставьте текст классификации.')
        return
      }
      if (parsedJson.error || parsedJson.value === null) {
        setFormError(parsedJson.error ?? 'Некорректный JSON.')
        return
      }
      body.payload = parsedJson.value
    }
    if (mode === 'copy') {
      if (!sourceId) {
        setFormError('Выберите классификацию для копирования.')
        return
      }
      body.source_classification_id = Number(sourceId)
    }
    createMutation.mutate(body)
  }

  const copyDisabled = mode === 'copy' && existing.length === 0

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Способ создания классификации</CardTitle>
          <CardDescription>
            Классификация относится к выбранному виду транспорта. Пустая классификация создаётся
            без слоёв и параметров, шаблон параметров берётся из профиля выбранного вида
            транспорта.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {!canEdit ? (
            <Alert>
              <AlertTitle>Только просмотр</AlertTitle>
              <AlertDescription>
                Создавать классификацию могут владелец, руководитель и аналитик.
              </AlertDescription>
            </Alert>
          ) : null}

          {formError ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось создать классификацию</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            <div
              role="radiogroup"
              aria-label="Способ создания классификации"
              className="grid gap-3 sm:grid-cols-2"
            >
              {MODES.map((item) => {
                const Icon = item.icon
                const active = mode === item.mode
                const disabled =
                  !canEdit || (item.mode === 'copy' && existing.length === 0)
                return (
                  <button
                    key={item.mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled}
                    onClick={() => {
                      setMode(item.mode)
                      setFormError(null)
                    }}
                    className={cn(
                      'flex items-start gap-3 rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60',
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

            <FormField label="Название классификации" htmlFor="classification-name" required>
              <Input
                id="classification-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={!canEdit}
                maxLength={255}
              />
            </FormField>

            <FormField
              label="Вид транспорта"
              htmlFor="classification-profile"
              required
              hint="Классификация относится к выбранному виду автономного транспорта."
            >
              <Select
                id="classification-profile"
                value={profileId}
                onChange={(event) => setProfileId(event.target.value)}
                disabled={!canEdit || profilesQuery.isLoading}
              >
                {!profileId ? <option value="">Выберите вид транспорта</option> : null}
                {(profilesQuery.data ?? []).map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
              </Select>
            </FormField>

            {mode === 'import' ? (
              <div className="space-y-4">
                <FormField label="Файл JSON" htmlFor="classification-file">
                  <Input
                    id="classification-file"
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFile}
                    disabled={!canEdit}
                  />
                </FormField>
                <FormField
                  label="Содержимое JSON"
                  htmlFor="classification-json"
                  error={parsedJson.error}
                  hint={
                    parsedJson.parametersCount !== null
                      ? `Параметров в файле: ${parsedJson.parametersCount}.`
                      : 'Вставьте содержимое файла экспорта или выберите файл.'
                  }
                >
                  <Textarea
                    id="classification-json"
                    rows={8}
                    value={jsonText}
                    onChange={(event) => setJsonText(event.target.value)}
                    placeholder='{"format": "oep.classification", "format_version": 1, ...}'
                    disabled={!canEdit}
                    className="font-mono text-xs"
                  />
                </FormField>
                {jsonText.trim() ? (
                  <pre className="max-h-48 overflow-auto rounded-md border bg-muted/40 p-3 text-xs">
                    {jsonText}
                  </pre>
                ) : null}
              </div>
            ) : null}

            {mode === 'copy' ? (
              <FormField
                label="Исходная классификация"
                htmlFor="classification-source"
                hint={
                  existing.length === 0
                    ? 'В проекте пока нет классификаций для копирования.'
                    : 'Будут скопированы все параметры и связи между ними.'
                }
              >
                <Select
                  id="classification-source"
                  value={sourceId}
                  onChange={(event) => setSourceId(event.target.value)}
                  disabled={!canEdit || existing.length === 0}
                >
                  <option value="">Выберите классификацию</option>
                  {existing.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} (версия {item.version})
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {onCancel ? (
                <Button type="button" variant="outline" onClick={onCancel}>
                  Отмена
                </Button>
              ) : null}
              <Button type="submit" disabled={!canEdit || copyDisabled || createMutation.isPending}>
                {createMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                Создать классификацию
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
