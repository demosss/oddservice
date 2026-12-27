import { useEffect, useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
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
import type { ChecklistItem } from '@/types'

interface ChecklistItemDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  checklistId: number
  initial?: ChecklistItem | null
  onSaved: () => void
}

export function ChecklistItemDialog({
  open,
  onOpenChange,
  checklistId,
  initial = null,
  onSaved,
}: ChecklistItemDialogProps) {
  const [number, setNumber] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setNumber(initial ? String(initial.number) : '')
    setText(initial?.text ?? '')
    setError(null)
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: { number?: number; text: string }) =>
      initial
        ? api.patch<ChecklistItem>(`/checklist-items/${initial.id}`, body)
        : api.post<ChecklistItem>(`/checklists/${checklistId}/items`, body),
    onSuccess: () => {
      toast.success(initial ? 'Пункт контрольного списка изменён' : 'Пункт контрольного списка добавлен')
      onSaved()
      onOpenChange(false)
    },
    onError: (mutationError) => {
      const message =
        mutationError instanceof ApiError ? mutationError.message : 'Не удалось сохранить пункт контрольного списка'
      setError(message)
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanText = text.trim()
    if (!cleanText) {
      setError('Укажите текст пункта контрольного списка')
      return
    }
    const parsedNumber = number.trim() ? Number(number) : null
    if (parsedNumber !== null && (!Number.isInteger(parsedNumber) || parsedNumber <= 0)) {
      setError('Номер пункта должен быть положительным целым числом')
      return
    }
    if (initial && parsedNumber === null) {
      setError('Укажите номер пункта')
      return
    }
    setError(null)
    saveMutation.mutate({
      ...(parsedNumber !== null ? { number: parsedNumber } : {}),
      text: cleanText,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? 'Изменить пункт контрольного списка' : 'Новый пункт контрольного списка'}</DialogTitle>
          <DialogDescription>
            Изменение номера или текста не затрагивает ответ, связь с параметром, обоснование и эксперта.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Не удалось сохранить пункт</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <FormField
            label="Номер пункта"
            htmlFor="checklist-item-number"
            required={initial !== null}
            hint={initial ? 'Номер должен быть уникальным внутри списка.' : 'Если оставить пустым, номер будет назначен автоматически.'}
          >
            <Input
              id="checklist-item-number"
              type="number"
              min={1}
              step={1}
              value={number}
              onChange={(event) => setNumber(event.target.value)}
              placeholder="Автоматически"
            />
          </FormField>
          <FormField label="Текст пункта" htmlFor="checklist-item-text" required>
            <Textarea
              id="checklist-item-text"
              rows={4}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Условие или фактор, который необходимо проверить"
              autoFocus
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {initial ? 'Сохранить изменения' : 'Создать пункт'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
