import { useEffect, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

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
import type { StageFeedback } from '@/types'

interface CreateFeedbackDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
}

const schema = z.object({
  from_stage: z
    .string()
    .trim()
    .min(1, 'Укажите этап-источник')
    .max(20, 'Код этапа не должен превышать 20 символов'),
  to_stage: z
    .string()
    .trim()
    .min(1, 'Укажите этап-цель')
    .max(20, 'Код этапа не должен превышать 20 символов'),
  reason: z.string().trim().min(1, 'Укажите причину обратной связи'),
  entity_type: z.string().trim().max(50, 'Тип объекта не должен превышать 50 символов'),
  entity_id: z.string().trim().max(64, 'Идентификатор объекта не должен превышать 64 символа'),
})

type FormValues = z.infer<typeof schema>

const EMPTY_VALUES: FormValues = {
  from_stage: '',
  to_stage: '',
  reason: '',
  entity_type: '',
  entity_id: '',
}

export function CreateFeedbackDialog({
  open,
  onOpenChange,
  projectId,
}: CreateFeedbackDialogProps) {
  const queryClient = useQueryClient()
  const [serverError, setServerError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY_VALUES,
  })

  useEffect(() => {
    if (open) {
      reset(EMPTY_VALUES)
      setServerError(null)
    }
  }, [open, reset])

  const createMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<StageFeedback>(`/projects/${projectId}/feedback`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['feedback', projectId] })
      toast.success('Обратная связь создана')
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось создать обратную связь'
      setServerError(message)
      toast.error(message)
    },
  })

  const onSubmit = (values: FormValues) => {
    setServerError(null)
    createMutation.mutate({
      from_stage: values.from_stage.trim(),
      to_stage: values.to_stage.trim(),
      reason: values.reason.trim(),
      entity_type: values.entity_type.trim() || null,
      entity_id: values.entity_id.trim() || null,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Новая обратная связь</DialogTitle>
          <DialogDescription>
            Зафиксируйте связь между этапами: что пришлось изменить в более раннем этапе и
            почему.
          </DialogDescription>
        </DialogHeader>

        {serverError ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось создать обратную связь</AlertTitle>
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Этап-источник"
              htmlFor="feedback-from-stage"
              required
              error={errors.from_stage?.message}
              hint="Например, 2, 5.dynamic, 9."
            >
              <Input id="feedback-from-stage" {...register('from_stage')} />
            </FormField>
            <FormField
              label="Этап-цель"
              htmlFor="feedback-to-stage"
              required
              error={errors.to_stage?.message}
              hint="Например, 1, 4, 5 (6, 7)."
            >
              <Input id="feedback-to-stage" {...register('to_stage')} />
            </FormField>
            <FormField
              label="Тип объекта"
              htmlFor="feedback-entity-type"
              error={errors.entity_type?.message}
              hint="Необязательно. Например, parameter, requirement."
            >
              <Input id="feedback-entity-type" {...register('entity_type')} />
            </FormField>
            <FormField
              label="Идентификатор объекта"
              htmlFor="feedback-entity-id"
              error={errors.entity_id?.message}
              hint="Необязательно. Например, код параметра или номер требования."
            >
              <Input id="feedback-entity-id" {...register('entity_id')} />
            </FormField>
          </div>

          <FormField
            label="Причина"
            htmlFor="feedback-reason"
            required
            error={errors.reason?.message}
          >
            <Textarea id="feedback-reason" rows={4} {...register('reason')} />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={createMutation.isPending}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Создать обратную связь
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
