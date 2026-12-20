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
import type {
  NormativeDocument,
  NormativeRequirement,
  RequirementCategory,
  RequirementProcessingResult,
  RequirementType,
} from '@/types'

import {
  parseCandidateAttributes,
  PROCESSING_RESULT_LABELS,
  PROCESSING_RESULT_OPTIONS,
  REQUIREMENT_CATEGORIES,
  REQUIREMENT_CATEGORY_OPTIONS,
  REQUIREMENT_TYPE_DESCRIPTIONS,
  REQUIREMENT_TYPE_LABELS,
  REQUIREMENT_TYPE_OPTIONS,
} from './stage2'

interface RequirementDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  documents: NormativeDocument[]
  initial?: NormativeRequirement | null
  onSaved?: () => void
}

export function RequirementDialog({
  open,
  onOpenChange,
  projectId,
  documents,
  initial = null,
  onSaved,
}: RequirementDialogProps) {
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const [documentId, setDocumentId] = useState('')
  const [sourceEdition, setSourceEdition] = useState('')
  const [sourcePoint, setSourcePoint] = useState('')
  const [modality, setModality] = useState('')
  const [addressee, setAddressee] = useState('')
  const [action, setAction] = useState('')
  const [conditionText, setConditionText] = useState('')
  const [category, setCategory] = useState<RequirementCategory>('Б')
  const [requirementType, setRequirementType] = useState<RequirementType>('condition')
  const [categoryDBasis, setCategoryDBasis] = useState('')
  const [processingResult, setProcessingResult] =
    useState<RequirementProcessingResult>('new')
  const [functionAgent, setFunctionAgent] = useState('')
  const [orgPresence, setOrgPresence] = useState('')
  const [orgQualification, setOrgQualification] = useState('')
  const [orgProcedures, setOrgProcedures] = useState('')
  const [orgDocuments, setOrgDocuments] = useState('')
  const [orgResponsibility, setOrgResponsibility] = useState('')
  const [candidatesText, setCandidatesText] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setErrors([])
    if (initial) {
      setCode(initial.code)
      setDocumentId(initial.document_id ? String(initial.document_id) : '')
      setSourceEdition(initial.source_edition)
      setSourcePoint(initial.source_point)
      setModality(initial.modality)
      setAddressee(initial.addressee)
      setAction(initial.action)
      setConditionText(initial.condition_text)
      setCategory(initial.category)
      setRequirementType(initial.requirement_type)
      setCategoryDBasis(initial.category_d_basis ?? '')
      setProcessingResult(initial.processing_result)
      setFunctionAgent(initial.function_agent ?? '')
      const org = initial.org_details ?? {}
      setOrgPresence(String(org.presence ?? ''))
      setOrgQualification(String(org.qualification ?? ''))
      setOrgProcedures(String(org.procedures ?? ''))
      setOrgDocuments(String(org.documents ?? ''))
      setOrgResponsibility(String(org.responsibility ?? ''))
      setCandidatesText(initial.candidate_attributes.join(', '))
      setNotes(initial.notes)
    } else {
      setCode('')
      setDocumentId('')
      setSourceEdition('')
      setSourcePoint('')
      setModality('')
      setAddressee('')
      setAction('')
      setConditionText('')
      setCategory('Б')
      setRequirementType('condition')
      setCategoryDBasis('')
      setProcessingResult('new')
      setFunctionAgent('')
      setOrgPresence('')
      setOrgQualification('')
      setOrgProcedures('')
      setOrgDocuments('')
      setOrgResponsibility('')
      setCandidatesText('')
      setNotes('')
    }
  }, [open, initial])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      initial
        ? api.patch<NormativeRequirement>(`/stage2/requirements/${initial.id}`, body)
        : api.post<NormativeRequirement>(
            `/projects/${projectId}/stage2/requirements`,
            body,
          ),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage2', 'requirements'],
      })
      queryClient.invalidateQueries({
        queryKey: ['project', projectId, 'stage2', 'completeness'],
      })
      onSaved?.()
      toast.success(
        initial
          ? `Требование ${saved.code} обновлено`
          : `Требование ${saved.code} добавлено`,
      )
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось сохранить требование'
      setErrors([message])
      toast.error(message)
    },
  })

  const categoryHint =
    REQUIREMENT_CATEGORY_OPTIONS.find((option) => option.value === category)?.description ??
    ''

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: string[] = []
    if (initial && !code.trim()) nextErrors.push('Укажите код требования')
    if (category === 'Г' && !categoryDBasis.trim()) {
      nextErrors.push('Для категории Г укажите основание неприменимости')
    }
    if (
      requirementType === 'condition' &&
      !action.trim() &&
      !conditionText.trim()
    ) {
      nextErrors.push('Для требования типа «условие» укажите действие или условие')
    }
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    const orgDetails: Record<string, string> = {}
    const orgEntries: Record<string, string> = {
      presence: orgPresence.trim(),
      qualification: orgQualification.trim(),
      procedures: orgProcedures.trim(),
      documents: orgDocuments.trim(),
      responsibility: orgResponsibility.trim(),
    }
    Object.entries(orgEntries).forEach(([key, value]) => {
      if (value) orgDetails[key] = value
    })
    setErrors([])
    saveMutation.mutate({
      code: code.trim() || null,
      document_id: documentId ? Number(documentId) : null,
      source_edition: sourceEdition.trim(),
      source_point: sourcePoint.trim(),
      modality: modality.trim(),
      addressee: addressee.trim(),
      action: action.trim(),
      condition_text: conditionText.trim(),
      category,
      requirement_type: requirementType,
      category_d_basis: categoryDBasis.trim() || null,
      processing_result: processingResult,
      function_agent: requirementType === 'function' ? functionAgent.trim() || null : null,
      org_details:
        requirementType === 'organization' && Object.keys(orgDetails).length > 0
          ? orgDetails
          : null,
      candidate_attributes: parseCandidateAttributes(candidatesText),
      notes: notes.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {initial ? `Редактирование требования ${initial.code}` : 'Новое требование'}
          </DialogTitle>
          <DialogDescription>
            Форма 2.2. Элементарное требование в нормальной форме «модальность – адресат –
            действие – условие – источник». Действие и условие задаются раздельно.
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
              label="Код требования"
              htmlFor="requirement-code"
              hint={initial ? undefined : 'Оставьте пустым для автоматической генерации Тр-001.'}
            >
              <Input
                id="requirement-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Тр-001"
              />
            </FormField>
            <FormField label="Документ-источник" htmlFor="requirement-document">
              <Select
                id="requirement-document"
                value={documentId}
                onChange={(event) => setDocumentId(event.target.value)}
              >
                <option value="">– без документа –</option>
                {documents.map((document) => (
                  <option key={document.id} value={document.id}>
                    № {document.number} – {document.title}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Редакция источника" htmlFor="requirement-source-edition">
              <Input
                id="requirement-source-edition"
                value={sourceEdition}
                onChange={(event) => setSourceEdition(event.target.value)}
                placeholder="Например, редакция 2024"
              />
            </FormField>
            <FormField label="Пункт источника" htmlFor="requirement-source-point">
              <Input
                id="requirement-source-point"
                value={sourcePoint}
                onChange={(event) => setSourcePoint(event.target.value)}
                placeholder="Например, п. 3.1"
              />
            </FormField>
            <FormField label="Модальность" htmlFor="requirement-modality">
              <Input
                id="requirement-modality"
                value={modality}
                onChange={(event) => setModality(event.target.value)}
                placeholder="Например, должен или запрещается"
              />
            </FormField>
            <FormField label="Адресат" htmlFor="requirement-addressee">
              <Input
                id="requirement-addressee"
                value={addressee}
                onChange={(event) => setAddressee(event.target.value)}
                placeholder="Например, судно или экипаж"
              />
            </FormField>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Действие" htmlFor="requirement-action">
              <Textarea
                id="requirement-action"
                rows={2}
                value={action}
                onChange={(event) => setAction(event.target.value)}
              />
            </FormField>
            <FormField
              label="Условие"
              htmlFor="requirement-condition"
              hint="Предикаты «параметр – оператор – порог» с И / ИЛИ."
            >
              <Textarea
                id="requirement-condition"
                rows={2}
                value={conditionText}
                onChange={(event) => setConditionText(event.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              label="Категория применимости"
              htmlFor="requirement-category"
              required
              hint={categoryHint}
            >
              <Select
                id="requirement-category"
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as RequirementCategory)
                }
              >
                {REQUIREMENT_CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              label="Тип требования"
              htmlFor="requirement-type"
              required
              hint={REQUIREMENT_TYPE_DESCRIPTIONS[requirementType]}
            >
              <Select
                id="requirement-type"
                value={requirementType}
                onChange={(event) =>
                  setRequirementType(event.target.value as RequirementType)
                }
              >
                {REQUIREMENT_TYPE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {REQUIREMENT_TYPE_LABELS[value]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              label="Результат обработки"
              htmlFor="requirement-processing"
              required
            >
              <Select
                id="requirement-processing"
                value={processingResult}
                onChange={(event) =>
                  setProcessingResult(
                    event.target.value as RequirementProcessingResult,
                  )
                }
              >
                {PROCESSING_RESULT_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {PROCESSING_RESULT_LABELS[value]}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          {category === 'Г' ? (
            <FormField
              label="Основание категории Г"
              htmlFor="requirement-category-d-basis"
              required
              hint="Другой класс или тип, деятельность вне эксплуатации, адресат отсутствует без создания препятствия, иная юрисдикция или сфера действия."
            >
              <Textarea
                id="requirement-category-d-basis"
                rows={2}
                value={categoryDBasis}
                onChange={(event) => setCategoryDBasis(event.target.value)}
              />
            </FormField>
          ) : null}

          {requirementType === 'function' ? (
            <FormField
              label="Агент функции"
              htmlFor="requirement-function-agent"
              hint="Автоматика, оператор или экипаж. Требование-функция без агента и без пробела блокирует критерий К3."
            >
              <Input
                id="requirement-function-agent"
                value={functionAgent}
                onChange={(event) => setFunctionAgent(event.target.value)}
                placeholder="Например, автоматика"
              />
            </FormField>
          ) : null}

          {requirementType === 'organization' ? (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-sm font-medium">Организационное требование</p>
              <div className="grid gap-4 md:grid-cols-2">
                <FormField label="Присутствие и вахта" htmlFor="org-presence">
                  <Textarea
                    id="org-presence"
                    rows={2}
                    value={orgPresence}
                    onChange={(event) => setOrgPresence(event.target.value)}
                  />
                </FormField>
                <FormField label="Квалификация и допуск" htmlFor="org-qualification">
                  <Textarea
                    id="org-qualification"
                    rows={2}
                    value={orgQualification}
                    onChange={(event) => setOrgQualification(event.target.value)}
                  />
                </FormField>
                <FormField label="Процедуры и взаимодействие" htmlFor="org-procedures">
                  <Textarea
                    id="org-procedures"
                    rows={2}
                    value={orgProcedures}
                    onChange={(event) => setOrgProcedures(event.target.value)}
                  />
                </FormField>
                <FormField label="Документы, журналы и отчётность" htmlFor="org-documents">
                  <Textarea
                    id="org-documents"
                    rows={2}
                    value={orgDocuments}
                    onChange={(event) => setOrgDocuments(event.target.value)}
                  />
                </FormField>
                <FormField label="Ответственность" htmlFor="org-responsibility">
                  <Textarea
                    id="org-responsibility"
                    rows={2}
                    value={orgResponsibility}
                    onChange={(event) => setOrgResponsibility(event.target.value)}
                  />
                </FormField>
              </div>
            </div>
          ) : null}

          {requirementType === 'condition' ? (
            <FormField
              label="Кандидаты в атрибуты"
              htmlFor="requirement-candidates"
              hint="Коды или названия параметров через запятую. Используются для добавления параметра в классификацию."
            >
              <Input
                id="requirement-candidates"
                value={candidatesText}
                onChange={(event) => setCandidatesText(event.target.value)}
                placeholder="C1.visibility_m, C1.wind_ms"
              />
            </FormField>
          ) : null}

          <FormField label="Примечания" htmlFor="requirement-notes">
            <Textarea
              id="requirement-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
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
              Сохранить требование
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
