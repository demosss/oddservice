import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Trash2 } from 'lucide-react'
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
import type { GapDecision, GapStatus, NormativeGap, NormativeRequirement } from '@/types'

import {
  GAP_DECISION_HINTS,
  GAP_DECISION_LABELS,
  GAP_DECISION_OPTIONS,
  GAP_STATUS_LABELS,
  GAP_STATUS_OPTIONS,
} from './stage2'

interface ExclusionRow {
  key: number
  text: string
}

interface GapDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  requirements: NormativeRequirement[]
  initial?: NormativeGap | null
  onSaved?: () => void
}

function exclusionToText(item: unknown): string {
  if (typeof item === 'string') return item
  return JSON.stringify(item)
}

export function GapDialog({
  open,
  onOpenChange,
  projectId,
  requirements,
  initial = null,
  onSaved,
}: GapDialogProps) {
  const queryClient = useQueryClient()
  const counter = useRef(0)
  const [code, setCode] = useState('')
  const [requirementId, setRequirementId] = useState('')
  const [obstacle, setObstacle] = useState('')
  const [assumption, setAssumption] = useState('')
  const [assumptionAgreed, setAssumptionAgreed] = useState(false)
  const [impact, setImpact] = useState('')
  const [decision, setDecision] = useState<GapDecision>('replacement')
  const [proposal, setProposal] = useState('')
  const [exclusions, setExclusions] = useState<ExclusionRow[]>([])
  const [status, setStatus] = useState<GapStatus>('open')
  const [errors, setErrors] = useState<string[]>([])

  const newExclusion = (text = ''): ExclusionRow => {
    counter.current += 1
    return { key: counter.current, text }
  }

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setCode(initial.code)
      setRequirementId(initial.requirement_id ? String(initial.requirement_id) : '')
      setObstacle(initial.obstacle)
      setAssumption(initial.assumption)
      setAssumptionAgreed(initial.assumption_agreed)
      setImpact(initial.impact)
      setDecision(initial.decision)
      setProposal(initial.proposal)
      setExclusions(initial.tod_exclusions.map((item) => newExclusion(exclusionToText(item))))
      setStatus(initial.status)
    } else {
      setCode('')
      setRequirementId('')
      setObstacle('')
      setAssumption('')
      setAssumptionAgreed(false)
      setImpact('')
      setDecision('replacement')
      setProposal('')
      setExclusions([])
      setStatus('open')
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<NormativeGap>(`/stage2/gaps/${initial.id}`, body)
        : api.post<NormativeGap>(`/projects/${projectId}/stage2/gaps`, body),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage2'] })
      onSaved?.()
      toast.success(initial ? `Пробел ${saved.code} обновлён` : `Пробел ${saved.code} зафиксирован`)
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить пробел'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: string[] = []
    if (!obstacle.trim()) nextErrors.push('Укажите суть препятствия')
    if (!impact.trim()) nextErrors.push('Укажите влияние пробела на ЦОЭ, функции и режимы')
    if (decision === 'assumption' && !assumption.trim()) {
      nextErrors.push('Для решения «Допущение до изменения нормы» укажите допущение')
    }
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    setErrors([])
    saveMutation.mutate({
      code: code.trim() || null,
      requirement_id: requirementId ? Number(requirementId) : null,
      obstacle: obstacle.trim(),
      assumption: assumption.trim(),
      assumption_agreed: assumptionAgreed,
      impact: impact.trim(),
      decision,
      proposal: proposal.trim(),
      tod_exclusions: exclusions.map((row) => row.text.trim()).filter(Boolean),
      status,
    })
  }

  const obstaclePersists = decision !== 'replacement'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование пробела ${initial.code}` : 'Новый нормативный пробел'}
          </DialogTitle>
          <DialogDescription>
            Форма 2.5. Зафиксируйте препятствие, допущение, влияние и решение. Если препятствие
            сохраняется, задайте исключаемые условия ЦОЭ′ = ЦОЭ \ условия препятствия.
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
              label="Код пробела"
              htmlFor="gap-code"
              hint={initial ? undefined : 'Оставьте пустым для автоматической генерации ПР-001.'}
            >
              <Input
                id="gap-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="ПР-001"
              />
            </FormField>
            <FormField label="Требование" htmlFor="gap-requirement">
              <Select
                id="gap-requirement"
                value={requirementId}
                onChange={(event) => setRequirementId(event.target.value)}
              >
                <option value="">– без требования –</option>
                {requirements.map((requirement) => (
                  <option key={requirement.id} value={requirement.id}>
                    {requirement.code} (категория {requirement.category}) –{' '}
                    {requirement.action || requirement.condition_text}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField label="Суть препятствия" htmlFor="gap-obstacle" required>
            <Textarea
              id="gap-obstacle"
              rows={2}
              value={obstacle}
              onChange={(event) => setObstacle(event.target.value)}
              placeholder="Какое положение нормы препятствует автономной эксплуатации"
            />
          </FormField>

          <div className="grid gap-4 md:grid-cols-2">
            <FormField
              label="Допущение"
              htmlFor="gap-assumption"
              hint={
                decision === 'assumption'
                  ? 'Допущение до изменения нормы требует согласования с регулятором.'
                  : undefined
              }
            >
              <Textarea
                id="gap-assumption"
                rows={2}
                value={assumption}
                onChange={(event) => setAssumption(event.target.value)}
              />
            </FormField>
            <FormField label="Влияние" htmlFor="gap-impact" required>
              <Textarea
                id="gap-impact"
                rows={2}
                value={impact}
                onChange={(event) => setImpact(event.target.value)}
                placeholder="Влияние на ЦОЭ, функции и режимы"
              />
            </FormField>
          </div>

          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={assumptionAgreed}
              onChange={(event) => setAssumptionAgreed(event.target.checked)}
            />
            Допущение согласовано с регулятором или классификационным обществом
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Решение"
              htmlFor="gap-decision"
              required
              hint={GAP_DECISION_HINTS[decision]}
            >
              <Select
                id="gap-decision"
                value={decision}
                onChange={(event) => setDecision(event.target.value as GapDecision)}
              >
                {GAP_DECISION_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {GAP_DECISION_LABELS[value]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Статус" htmlFor="gap-status">
              <Select
                id="gap-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as GapStatus)}
              >
                {GAP_STATUS_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {GAP_STATUS_LABELS[value]}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField label="Предложение по изменению нормы" htmlFor="gap-proposal">
            <Textarea
              id="gap-proposal"
              rows={2}
              value={proposal}
              onChange={(event) => setProposal(event.target.value)}
            />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Исключаемые условия ЦОЭ′</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setExclusions((previous) => [...previous, newExclusion()])}
              >
                <Plus className="h-4 w-4" />
                Добавить условие
              </Button>
            </div>
            {obstaclePersists && exclusions.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                Препятствие сохраняется. Укажите условия, исключаемые из ЦОЭ.
              </p>
            ) : null}
            {exclusions.length > 0 ? (
              <div className="space-y-2">
                {exclusions.map((row, index) => (
                  <div key={row.key} className="flex items-center gap-2">
                    <Input
                      aria-label={`Исключаемое условие ${index + 1}`}
                      value={row.text}
                      onChange={(event) =>
                        setExclusions((previous) =>
                          previous.map((item) =>
                            item.key === row.key ? { ...item, text: event.target.value } : item,
                          ),
                        )
                      }
                      placeholder="Например, видимость менее 500 м"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Удалить условие ${index + 1}`}
                      onClick={() =>
                        setExclusions((previous) =>
                          previous.filter((item) => item.key !== row.key),
                        )
                      }
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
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
              Сохранить пробел
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
