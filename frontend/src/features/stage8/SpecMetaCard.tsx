import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileCheck2, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { FormField } from '@/components/common/FormField'
import { StatusBadge } from '@/components/common/StatusBadge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type {
  Stage8AssignmentMethod,
  Stage8ChangeKind,
  Stage8Specification,
  Stage8SpecificationCreated,
  Stage8Summary,
} from '@/types'

import {
  ASSIGNMENT_LABELS,
  ASSIGNMENT_OPTIONS,
  CHANGE_KIND_LABELS,
  CHANGE_KIND_OPTIONS,
  VERSION_RULE_TEXT,
} from './stage8'

interface SpecMetaCardProps {
  projectId: number
  specification: Stage8Specification | null
  summary: Stage8Summary | undefined
  ontologyVersion: string | null
  canEdit: boolean
  canPublish: boolean
  onWarnings: (warnings: string[]) => void
}

interface MetaForm {
  assignment_method: Stage8AssignmentMethod
  change_kind: Stage8ChangeKind
  change_note: string
  generate: boolean
}

function formFromSpec(specification: Stage8Specification | null): MetaForm {
  return {
    assignment_method: specification?.assignment_method ?? 'restrictive',
    change_kind: specification?.change_kind ?? 'patch',
    change_note: specification?.change_note ?? '',
    generate: false,
  }
}

export function SpecMetaCard({
  projectId,
  specification,
  summary,
  ontologyVersion,
  canEdit,
  canPublish,
  onWarnings,
}: SpecMetaCardProps) {
  const queryClient = useQueryClient()
  const isDraft = specification?.status === 'draft'
  const hasRelease = (summary?.versions_count ?? 0) > 0
  const creating = !isDraft
  const [form, setForm] = useState<MetaForm>(() => formFromSpec(isDraft ? specification : null))
  const [errors, setErrors] = useState<string[]>([])
  const [publishOpen, setPublishOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage8'] })
  }
  const update = <K extends keyof MetaForm>(key: K, value: MetaForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }
  const fail = (error: unknown, fallback: string) => {
    const message = error instanceof ApiError ? error.message : fallback
    setErrors([message])
    toast.error(message)
  }

  const createMutation = useMutation({
    mutationFn: () =>
      api.post<Stage8SpecificationCreated>(`/projects/${projectId}/stage8/specification`, {
        ontology_version: ontologyVersion,
        assignment_method: form.assignment_method,
        change_kind: form.change_kind,
        change_note: form.change_note.trim(),
        generate_from_stages: form.generate,
      }),
    onSuccess: (created) => {
      setErrors([])
      invalidate()
      onWarnings(created.warnings)
      toast.success(`Черновик версии ${created.version} создан`)
    },
    onError: (error) => fail(error, 'Не удалось создать черновик'),
  })

  const saveMutation = useMutation({
    mutationFn: () =>
      api.patch<Stage8Specification>(
        `/projects/${projectId}/stage8/specification/${specification?.id}`,
        {
          assignment_method: form.assignment_method,
          change_kind: form.change_kind,
          change_note: form.change_note.trim(),
        },
      ),
    onSuccess: (saved) => {
      setErrors([])
      invalidate()
      toast.success(`Параметры сохранены, версия черновика ${saved.version}`)
    },
    onError: (error) => fail(error, 'Не удалось сохранить параметры'),
  })

  const publishMutation = useMutation({
    mutationFn: () =>
      api.post<Stage8Specification>(
        `/projects/${projectId}/stage8/specification/${specification?.id}/publish`,
      ),
    onSuccess: (published) => {
      setErrors([])
      invalidate()
      setPublishOpen(false)
      toast.success(
        published.status === 'pending_approval'
          ? `Версия ${published.version} ожидает одобрения этапом 10`
          : `Версия ${published.version} опубликована`,
      )
    },
    onError: (error) => {
      setPublishOpen(false)
      fail(error, 'Не удалось опубликовать спецификацию')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () =>
      api.delete(`/projects/${projectId}/stage8/specification/${specification?.id}`),
    onSuccess: () => {
      invalidate()
      setDeleteOpen(false)
      toast.success('Черновик удалён')
    },
    onError: (error) => {
      setDeleteOpen(false)
      fail(error, 'Не удалось удалить черновик')
    },
  })

  const responsible = specification?.approved_by_name ?? specification?.created_by_name ?? '–'
  const publishReady = Boolean(
    specification?.checks_run && specification.checks_passed && specification.checks_current,
  )
  const publishHint = !specification?.checks_run
    ? 'Сначала запустите автоматические проверки на вкладке «Автопроверки».'
    : !specification.checks_current
      ? 'Спецификация изменилась после проверки. Повторите автоматические проверки.'
      : !specification.checks_passed
        ? 'Автоматические проверки не пройдены. Исправьте ошибки и повторите проверки.'
        : specification.change_kind === 'major' && hasRelease
          ? 'Старший номер версии: после публикации версия ожидает повторного одобрения этапом 10.'
          : 'Проверки пройдены, версию можно публиковать.'

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Формат, версии и способ задания (форма 8.1)</CardTitle>
            <CardDescription>
              Онтология (классификация) и спецификация разделены. Способ задания ОЭП по умолчанию
              запретительный. Версия онтологии указывается в спецификации и в метриках.
            </CardDescription>
          </div>
          {specification ? (
            <StatusBadge status={specification.status} label={specification.status_label} />
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                {[
                  'Объект',
                  'Формат',
                  'Версия',
                  'Способ задания ОЭП',
                  'Правило изменения версии',
                  'Ответственный',
                  'Дата утверждения',
                ].map((title) => (
                  <th key={title} className="px-3 py-2 font-medium">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t">
                <td className="px-3 py-2">Онтология (классификация параметров)</td>
                <td className="px-3 py-2">JSON</td>
                <td className="px-3 py-2 font-mono" data-testid="form81-ontology">
                  {specification?.ontology_version ?? ontologyVersion ?? '–'}
                </td>
                <td className="px-3 py-2">–</td>
                <td className="px-3 py-2">Публикация версий классификации</td>
                <td className="px-3 py-2">–</td>
                <td className="px-3 py-2">–</td>
              </tr>
              <tr className="border-t">
                <td className="px-3 py-2">Формальная спецификация ОЭП/ПУЭ</td>
                <td className="px-3 py-2">JSON (oep.specification, формат 1)</td>
                <td className="px-3 py-2 font-mono" data-testid="form81-version">
                  {specification?.version ?? '–'}
                </td>
                <td className="px-3 py-2">
                  {specification
                    ? (ASSIGNMENT_LABELS[specification.assignment_method] ?? specification.assignment_method)
                    : '–'}
                </td>
                <td className="px-3 py-2">{VERSION_RULE_TEXT}</td>
                <td className="px-3 py-2">{responsible}</td>
                <td className="px-3 py-2">{formatDateTime(specification?.published_at) || '–'}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {specification?.status === 'pending_approval' ? (
          <Alert>
            <AlertTitle>Версия ожидает одобрения</AlertTitle>
            <AlertDescription>
              Старший номер версии вводится после повторного одобрения этапом 10. До одобрения
              действует предыдущая опубликованная версия.
            </AlertDescription>
          </Alert>
        ) : null}

        {errors.length > 0 ? (
          <Alert variant="destructive">
            <AlertDescription>
              <ul className="list-inside list-disc space-y-0.5">
                {errors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}

        {canEdit && (creating || isDraft) ? (
          <div className="space-y-4 rounded-md border p-4">
            <p className="text-sm font-medium">
              {creating
                ? hasRelease
                  ? 'Новый черновик следующей версии'
                  : 'Создание первой версии 1.0.0'
                : `Параметры черновика ${specification?.version}`}
            </p>
            <div className="grid gap-4 md:grid-cols-3">
              <FormField label="Способ задания ОЭП" htmlFor="stage8-assignment">
                <Select
                  id="stage8-assignment"
                  value={form.assignment_method}
                  onChange={(event) =>
                    update('assignment_method', event.target.value as Stage8AssignmentMethod)
                  }
                >
                  {ASSIGNMENT_OPTIONS.map((item) => (
                    <option key={item} value={item}>
                      {ASSIGNMENT_LABELS[item]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField
                label="Тип изменения версии"
                htmlFor="stage8-change-kind"
                hint={creating && !hasRelease ? 'Для первой версии номер всегда 1.0.0.' : undefined}
              >
                <Select
                  id="stage8-change-kind"
                  value={form.change_kind}
                  onChange={(event) => update('change_kind', event.target.value as Stage8ChangeKind)}
                >
                  {CHANGE_KIND_OPTIONS.map((item) => (
                    <option key={item} value={item}>
                      {CHANGE_KIND_LABELS[item]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Версия онтологии" htmlFor="stage8-ontology">
                <p
                  id="stage8-ontology"
                  className="flex h-9 items-center rounded-md border bg-muted/40 px-3 font-mono text-sm"
                >
                  {specification?.ontology_version ?? ontologyVersion ?? 'классификации нет'}
                </p>
              </FormField>
            </div>
            <FormField label="Примечание к изменению" htmlFor="stage8-change-note">
              <Textarea
                id="stage8-change-note"
                rows={2}
                value={form.change_note}
                onChange={(event) => update('change_note', event.target.value)}
              />
            </FormField>
            {creating ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.generate}
                  onChange={(event) => update('generate', event.target.checked)}
                />
                Собрать утверждения из этапов 5–7
              </label>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {creating ? (
                <Button
                  type="button"
                  onClick={() => createMutation.mutate()}
                  disabled={createMutation.isPending || !ontologyVersion}
                >
                  {createMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  Создать черновик
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => saveMutation.mutate()}
                    disabled={saveMutation.isPending}
                  >
                    {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Сохранить параметры
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setDeleteOpen(true)}
                    disabled={deleteMutation.isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                    Удалить черновик
                  </Button>
                </>
              )}
              {creating && !ontologyVersion ? (
                <span className="text-sm text-muted-foreground">
                  Сначала создайте классификацию параметров.
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        {isDraft ? (
          <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/30 p-4">
            <Button
              type="button"
              onClick={() => setPublishOpen(true)}
              disabled={!canPublish || !publishReady || publishMutation.isPending}
            >
              <FileCheck2 className="h-4 w-4" />
              Опубликовать
            </Button>
            <p className="text-sm text-muted-foreground" data-testid="publish-hint">
              {canPublish
                ? publishHint
                : 'Публиковать спецификацию могут владелец и руководитель проекта.'}
            </p>
          </div>
        ) : null}
      </CardContent>

      <ConfirmDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        title="Опубликовать спецификацию?"
        description={
          specification
            ? `Версия ${specification.version} будет зафиксирована и перестанет редактироваться.`
            : ''
        }
        confirmLabel="Опубликовать"
        onConfirm={async () => {
          try {
            await publishMutation.mutateAsync()
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Удалить черновик?"
        description="Черновик и все его утверждения будут удалены."
        confirmLabel="Удалить черновик"
        destructive
        onConfirm={async () => {
          try {
            await deleteMutation.mutateAsync()
          } catch {
            // Текст ошибки показывает обработчик onError.
          }
        }}
      />
    </Card>
  )
}
