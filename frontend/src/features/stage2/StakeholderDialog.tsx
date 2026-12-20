import { useEffect, useMemo, useState, type FormEvent } from 'react'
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
import type { Stakeholder } from '@/types'

import { StakeholderClassBadge } from './StakeholderClassBadge'
import { STAKEHOLDER_VIEW_OPTIONS, stakeholderClassFromScores } from './stage2'

interface StakeholderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  initial?: Stakeholder | null
  onSaved?: () => void
}

const SCORE_OPTIONS = [0, 1, 2, 3]

export function StakeholderDialog({
  open,
  onOpenChange,
  projectId,
  initial = null,
  onSaved,
}: StakeholderDialogProps) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [source, setSource] = useState('')
  const [power, setPower] = useState(0)
  const [legitimacy, setLegitimacy] = useState(0)
  const [urgency, setUrgency] = useState(0)
  const [requiredViews, setRequiredViews] = useState<string[]>([])
  const [questions, setQuestions] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setName(initial.name)
      setSource(initial.source)
      setPower(initial.power)
      setLegitimacy(initial.legitimacy)
      setUrgency(initial.urgency)
      setRequiredViews(initial.required_views)
      setQuestions(initial.questions)
    } else {
      setName('')
      setSource('')
      setPower(0)
      setLegitimacy(0)
      setUrgency(0)
      setRequiredViews([])
      setQuestions('')
    }
  }, [open, initial])

  const computed = stakeholderClassFromScores(power, legitimacy, urgency)
  const viewOptions = useMemo(() => {
    const values = new Set<string>(STAKEHOLDER_VIEW_OPTIONS)
    requiredViews.forEach((view) => values.add(view))
    return Array.from(values)
  }, [requiredViews])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<Stakeholder>(`/stage2/stakeholders/${initial.id}`, body)
        : api.post<Stakeholder>(`/projects/${projectId}/stage2/stakeholders`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage2'] })
      onSaved?.()
      toast.success(
        initial ? `Сторона «${saved.name}» обновлена` : `Сторона «${saved.name}» добавлена`,
      )
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить сторону'
      setErrors([message])
      toast.error(message)
    },
  })

  const toggleView = (view: string) => {
    setRequiredViews((previous) =>
      previous.includes(view)
        ? previous.filter((item) => item !== view)
        : [...previous, view],
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: string[] = []
    if (!name.trim()) nextErrors.push('Укажите наименование заинтересованной стороны')
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    setErrors([])
    saveMutation.mutate({
      name: name.trim(),
      source: source.trim(),
      power,
      legitimacy,
      urgency,
      required_views: requiredViews,
      questions: questions.trim(),
    })
  }

  const scoreSelect = (
    id: string,
    label: string,
    value: number,
    onChange: (value: number) => void,
  ) => (
    <FormField label={label} htmlFor={id}>
      <Select
        id={id}
        value={String(value)}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {SCORE_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {option}
            {option >= 2 ? ' – признак выражен' : ' – признак не выражен'}
          </option>
        ))}
      </Select>
    </FormField>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование стороны «${initial.name}»` : 'Новая заинтересованная сторона'}
          </DialogTitle>
          <DialogDescription>
            Форма 2.6. Модель Митчелла: оценки власти, легитимности и срочности от 0 до 3.
            Признак выражен при оценке 2 или 3. Класс определяется по числу выраженных
            признаков: 3 – ключевая, 2 – значимая, 0–1 – фоновая.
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
            <FormField label="Наименование стороны" htmlFor="stakeholder-name" required>
              <Input
                id="stakeholder-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Например, судно, регулятор, эксплуатант"
              />
            </FormField>
            <FormField
              label="Источник"
              htmlFor="stakeholder-source"
              hint="Адресат требования, орган допуска или издатель документа, участник эксплуатации."
            >
              <Input
                id="stakeholder-source"
                value={source}
                onChange={(event) => setSource(event.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {scoreSelect('stakeholder-power', 'Власть', power, setPower)}
            {scoreSelect('stakeholder-legitimacy', 'Легитимность', legitimacy, setLegitimacy)}
            {scoreSelect('stakeholder-urgency', 'Срочность', urgency, setUrgency)}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/30 px-3 py-2 text-sm">
            <span>
              Значимость:{' '}
              <span className="font-medium">{computed.significance.toFixed(3)}</span>
            </span>
            <span className="text-muted-foreground">
              Выраженных признаков: {computed.expressed}
            </span>
            <StakeholderClassBadge stakeholderClass={computed.stakeholderClass} />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Требуемые представления</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {viewOptions.map((view) => (
                <label key={view} className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input"
                    checked={requiredViews.includes(view)}
                    onChange={() => toggleView(view)}
                  />
                  {view}
                </label>
              ))}
            </div>
          </fieldset>

          <FormField label="Вопросы стороны" htmlFor="stakeholder-questions">
            <Textarea
              id="stakeholder-questions"
              rows={2}
              value={questions}
              onChange={(event) => setQuestions(event.target.value)}
            />
          </FormField>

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
              Сохранить сторону
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
