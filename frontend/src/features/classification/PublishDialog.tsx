import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { PublishResponse } from '@/types'

interface PublishDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  classificationId: number
  projectId: number
  currentVersion: string
}

export function PublishDialog({
  open,
  onOpenChange,
  classificationId,
  projectId,
  currentVersion,
}: PublishDialogProps) {
  const queryClient = useQueryClient()
  const [note, setNote] = useState('')
  const [basis, setBasis] = useState('')
  const [error, setError] = useState<string | null>(null)

  const publishMutation = useMutation({
    mutationFn: (body: { note: string; basis: string }) =>
      api.post<PublishResponse>(`/classifications/${classificationId}/publish`, body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId] })
      queryClient.invalidateQueries({ queryKey: ['classification', classificationId, 'versions'] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'classifications'] })
      toast.success(`Классификация опубликована. Версия ${result.version}.`)
      setNote('')
      setBasis('')
      setError(null)
      onOpenChange(false)
    },
    onError: (mutationError) => {
      const message =
        mutationError instanceof ApiError
          ? mutationError.message
          : 'Не удалось опубликовать классификацию'
      setError(message)
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    publishMutation.mutate({ note: note.trim(), basis: basis.trim() })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Публикация классификации</DialogTitle>
          <DialogDescription>
            Текущая версия: {currentVersion}. Публикация сохранит снимок параметров и запись в
            истории версий.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось опубликовать</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <FormField label="Примечание к версии" htmlFor="publish-note">
            <Input
              id="publish-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Например, добавлены параметры слоя C1"
              maxLength={255}
            />
          </FormField>
          <FormField label="Основание" htmlFor="publish-basis">
            <Textarea
              id="publish-basis"
              rows={3}
              value={basis}
              onChange={(event) => setBasis(event.target.value)}
              placeholder="Например, шаг 1.9 методики, протокол экспертизы"
            />
          </FormField>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={publishMutation.isPending}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={publishMutation.isPending}>
              {publishMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Опубликовать
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
