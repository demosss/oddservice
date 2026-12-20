import { useEffect, useState, type FormEvent } from 'react'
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
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiError } from '@/lib/api'
import type { NormativeDocument } from '@/types'

import { HIERARCHY_LEVEL_LABELS, HIERARCHY_LEVELS } from './stage2'

interface DocumentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial?: NormativeDocument | null
  onSaved?: () => void
}

export function DocumentDialog({
  open,
  onOpenChange,
  projectId,
  initial = null,
  onSaved,
}: DocumentDialogProps) {
  const queryClient = useQueryClient()
  const [number, setNumber] = useState('')
  const [title, setTitle] = useState('')
  const [hierarchyLevel, setHierarchyLevel] = useState('1')
  const [publisher, setPublisher] = useState('')
  const [edition, setEdition] = useState('')
  const [effectiveDate, setEffectiveDate] = useState('')
  const [forHarmonization, setForHarmonization] = useState(false)
  const [provisionsTotal, setProvisionsTotal] = useState('0')
  const [provisionsDeclarative, setProvisionsDeclarative] = useState('0')
  const [inclusionReason, setInclusionReason] = useState('')
  const [included, setIncluded] = useState(true)
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setNumber(String(initial.number))
      setTitle(initial.title)
      setHierarchyLevel(String(initial.hierarchy_level))
      setPublisher(initial.publisher)
      setEdition(initial.edition)
      setEffectiveDate(initial.effective_date ?? '')
      setForHarmonization(initial.for_harmonization)
      setProvisionsTotal(String(initial.provisions_total))
      setProvisionsDeclarative(String(initial.provisions_declarative))
      setInclusionReason(initial.inclusion_reason)
      setIncluded(initial.included)
    } else {
      setNumber('')
      setTitle('')
      setHierarchyLevel('1')
      setPublisher('')
      setEdition('')
      setEffectiveDate('')
      setForHarmonization(false)
      setProvisionsTotal('0')
      setProvisionsDeclarative('0')
      setInclusionReason('')
      setIncluded(true)
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<NormativeDocument>(`/stage2/documents/${initial.id}`, body)
        : api.post<NormativeDocument>(`/projects/${projectId}/stage2/documents`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage2', 'documents'],
      })
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage2', 'completeness'],
      })
      onSaved?.()
      toast.success(
        initial ? 'Документ корпуса обновлён' : 'Документ корпуса добавлен',
      )
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить документ'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: string[] = []
    const cleanTitle = title.trim()
    if (!cleanTitle) nextErrors.push('Укажите наименование документа')
    const level = Number(hierarchyLevel)
    if (!Number.isInteger(level) || level < 1 || level > 6) {
      nextErrors.push('Уровень иерархии документа должен быть от 1 до 6')
    }
    const total = Number(provisionsTotal)
    const declarative = Number(provisionsDeclarative)
    if (!Number.isInteger(total) || total < 0) {
      nextErrors.push('Число положений документа должно быть неотрицательным целым числом')
    }
    if (!Number.isInteger(declarative) || declarative < 0) {
      nextErrors.push('Число декларативных положений должно быть неотрицательным целым числом')
    }
    if (Number.isInteger(total) && Number.isInteger(declarative) && declarative > total) {
      nextErrors.push('Число декларативных положений не может превышать общее число положений')
    }
    let parsedNumber: number | null = null
    if (number.trim() !== '') {
      const value = Number(number)
      if (!Number.isInteger(value) || value <= 0) {
        nextErrors.push('Номер документа должен быть положительным целым числом')
      } else {
        parsedNumber = value
      }
    } else if (initial) {
      nextErrors.push('Укажите номер документа')
    }
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    setErrors([])
    const payload: Record<string, unknown> = {
      title: cleanTitle,
      hierarchy_level: level,
      publisher: publisher.trim(),
      edition: edition.trim(),
      effective_date: effectiveDate.trim() || null,
      for_harmonization: forHarmonization,
      provisions_total: total,
      provisions_declarative: declarative,
      inclusion_reason: inclusionReason.trim(),
      included,
    }
    if (parsedNumber !== null) payload.number = parsedNumber
    saveMutation.mutate(payload)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? 'Редактирование документа корпуса' : 'Новый документ корпуса'}
          </DialogTitle>
          <DialogDescription>
            Форма 2.1. Документ включается в корпус, если регулирует элемент системы, его
            территория пересекается с ЦОЭ и редакция действует на дату среза.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>Проверьте форму</AlertTitle>
              <AlertDescription>
                <ul className="list-inside list-disc space-y-0.5">
                  {errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="№"
              htmlFor="document-number"
              hint={initial ? undefined : 'Оставьте пустым для автоматической нумерации.'}
            >
              <Input
                id="document-number"
                type="number"
                min={1}
                value={number}
                onChange={(event) => setNumber(event.target.value)}
              />
            </FormField>
            <FormField label="Уровень иерархии" htmlFor="document-hierarchy" required>
              <Select
                id="document-hierarchy"
                value={hierarchyLevel}
                onChange={(event) => setHierarchyLevel(event.target.value)}
              >
                {HIERARCHY_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level} – {HIERARCHY_LEVEL_LABELS[level]}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField label="Наименование документа" htmlFor="document-title" required>
            <Input
              id="document-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Например, Правила плавания"
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Издатель" htmlFor="document-publisher">
              <Input
                id="document-publisher"
                value={publisher}
                onChange={(event) => setPublisher(event.target.value)}
              />
            </FormField>
            <FormField label="Редакция" htmlFor="document-edition">
              <Input
                id="document-edition"
                value={edition}
                onChange={(event) => setEdition(event.target.value)}
                placeholder="Например, 2024"
              />
            </FormField>
            <FormField label="Дата вступления в силу" htmlFor="document-effective-date">
              <Input
                id="document-effective-date"
                type="date"
                value={effectiveDate}
                onChange={(event) => setEffectiveDate(event.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Положений всего" htmlFor="document-provisions-total">
              <Input
                id="document-provisions-total"
                type="number"
                min={0}
                value={provisionsTotal}
                onChange={(event) => setProvisionsTotal(event.target.value)}
              />
            </FormField>
            <FormField
              label="Из них декларативных"
              htmlFor="document-provisions-declarative"
              hint="Определения, цели и декларации не порождают требований."
            >
              <Input
                id="document-provisions-declarative"
                type="number"
                min={0}
                value={provisionsDeclarative}
                onChange={(event) => setProvisionsDeclarative(event.target.value)}
              />
            </FormField>
          </div>

          <FormField
            label="Причина включения или исключения"
            htmlFor="document-inclusion-reason"
          >
            <Textarea
              id="document-inclusion-reason"
              rows={2}
              value={inclusionReason}
              onChange={(event) => setInclusionReason(event.target.value)}
            />
          </FormField>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={forHarmonization}
                onChange={(event) => setForHarmonization(event.target.checked)}
              />
              <span>Для гармонизации</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={included}
                onChange={(event) => setIncluded(event.target.checked)}
              />
              <span>Документ включён в корпус</span>
            </label>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saveMutation.isPending}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить документ
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
