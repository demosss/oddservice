import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { StatusBadge } from '@/components/common/StatusBadge'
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
import { api, ApiError } from '@/lib/api'
import type { PublishResponse, Stage1Overview } from '@/types'

interface ClassificationVersionTabProps {
  projectId: number
  classificationId: number
  overview: Stage1Overview
  canEdit: boolean
  onChanged: () => void
}

export function ClassificationVersionTab({
  projectId,
  classificationId,
  overview,
  canEdit,
  onChanged,
}: ClassificationVersionTabProps) {
  const queryClient = useQueryClient()
  const [basis, setBasis] = useState('Этап 1')
  const [note, setNote] = useState('')
  const [publishedVersion, setPublishedVersion] = useState<string | null>(null)

  const publishMutation = useMutation({
    mutationFn: () =>
      api.post<PublishResponse>(`/classifications/${classificationId}/publish`, {
        note: note.trim(),
        basis: basis.trim(),
      }),
    onSuccess: (result) => {
      setPublishedVersion(result.version)
      toast.success(`Классификация опубликована. Версия ${result.version}.`)
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId, 'versions'] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      onChanged()
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Не удалось опубликовать классификацию')
    },
  })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Версия классификации</CardTitle>
              <CardDescription>
                Публикация фиксирует версию базовой классификации и снимок параметров.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {overview.classification_version ? (
                <Badge variant="secondary" className="font-mono">
                  v{overview.classification_version}
                </Badge>
              ) : null}
              {overview.classification_status ? <StatusBadge status={overview.classification_status} /> : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {publishedVersion ? (
            <Alert>
              <AlertTitle>Классификация опубликована</AlertTitle>
              <AlertDescription>
                Новая версия классификации: <span className="font-mono">v{publishedVersion}</span>.
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Основание" htmlFor="publish-basis">
              <Input
                id="publish-basis"
                value={basis}
                onChange={(event) => setBasis(event.target.value)}
                disabled={!canEdit}
              />
            </FormField>
            <FormField label="Примечание к версии" htmlFor="publish-note">
              <Input
                id="publish-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Необязательно"
                disabled={!canEdit}
              />
            </FormField>
          </div>
        </CardContent>
        <CardFooter className="justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {canEdit
              ? 'После публикации классификация получает статус «Опубликована».'
              : 'Публиковать версию могут владелец, руководитель и аналитик.'}
          </p>
          <Button
            type="button"
            onClick={() => publishMutation.mutate()}
            disabled={!canEdit || publishMutation.isPending}
          >
            {publishMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Опубликовать версию
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
