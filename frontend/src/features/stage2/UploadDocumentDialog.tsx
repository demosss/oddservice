import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Upload } from 'lucide-react'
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
import { api, ApiError } from '@/lib/api'
import type { NormativeDocument } from '@/types'

export const DOCUMENT_FILE_ACCEPT =
  '.docx,.doc,.pdf,.txt,.md,.html,.htm,.rtf,.odt,.csv,.json,.xml'
export const DOCUMENT_FILE_FORMATS =
  'docx, doc, pdf, txt, md, html, htm, rtf, odt, csv, json, xml'

interface UploadDocumentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  llmConfigured: boolean
  onUploaded?: (document: NormativeDocument) => void
}

export function UploadDocumentDialog({
  open,
  onOpenChange,
  projectId,
  llmConfigured,
  onUploaded,
}: UploadDocumentDialogProps) {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [included, setIncluded] = useState(true)
  const [autoAnalyze, setAutoAnalyze] = useState(llmConfigured)
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setFile(null)
    setTitle('')
    setIncluded(true)
    setAutoAnalyze(llmConfigured)
    setErrors([])
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [open, llmConfigured])

  const uploadMutation = useMutation({
    mutationFn: (formData: FormData) =>
      api.upload<NormativeDocument>(
        `/projects/${projectId}/stage2/documents/upload`,
        formData,
      ),
    onSuccess: (document) => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId, 'stage2'] })
      onUploaded?.(document)
      if (document.analysis_status === 'pending') {
        toast.success('Документ загружен, запущен автоматический анализ')
      } else if (document.processing_status === 'pending') {
        toast.success('Документ загружен, файл обрабатывается')
      } else {
        toast.success('Документ загружен из файла')
      }
      onOpenChange(false)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError ? error.message : 'Не удалось загрузить документ'
      setErrors([message])
      toast.error(message)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!file) {
      setErrors(['Выберите файл документа'])
      return
    }
    setErrors([])
    const formData = new FormData()
    formData.append('file', file)
    formData.append('title', title.trim())
    formData.append('included', included ? 'true' : 'false')
    formData.append('auto_analyze', autoAnalyze && llmConfigured ? 'true' : 'false')
    uploadMutation.mutate(formData)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Загрузка документа из файла</DialogTitle>
          <DialogDescription>
            Файл сохраняется на сервере в каталоге загрузок проекта. Автоматический анализ
            с помощью LLM определит реквизиты документа и заполнит реестры этапа 2.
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

          <FormField
            label="Файл документа"
            htmlFor="document-upload-file"
            required
            hint={`Допустимые форматы: ${DOCUMENT_FILE_FORMATS}.`}
          >
            <div className="space-y-2">
              <Input
                ref={fileInputRef}
                id="document-upload-file"
                type="file"
                accept={DOCUMENT_FILE_ACCEPT}
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null
                  setFile(selected)
                  if (selected && !title.trim()) {
                    setTitle(selected.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' '))
                  }
                }}
              />
              {file ? (
                <p className="text-xs text-muted-foreground">
                  Выбран файл: {file.name} ({Math.max(1, Math.round(file.size / 1024))} КБ).
                </p>
              ) : null}
            </div>
          </FormField>

          <FormField
            label="Наименование документа"
            htmlFor="document-upload-title"
            hint="Необязательно. Если не указать, LLM определит наименование при анализе."
          >
            <Input
              id="document-upload-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Например, Правила плавания"
            />
          </FormField>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={included}
                onChange={(event) => setIncluded(event.target.checked)}
              />
              <span>Документ включён в корпус</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={autoAnalyze && llmConfigured}
                disabled={!llmConfigured}
                onChange={(event) => setAutoAnalyze(event.target.checked)}
              />
              <span>Запустить автоматический анализ LLM</span>
            </label>
          </div>

          {!llmConfigured ? (
            <Alert>
              <AlertTitle>LLM не настроена</AlertTitle>
              <AlertDescription>
                Документ будет сохранён без автоматического анализа. Задайте параметры
                LLM_ENDPOINT, LLM_MODEL и LLM_API_KEY в файле .env и перезапустите приложение,
                затем запустите анализ из корпуса документов.
              </AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={uploadMutation.isPending}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={uploadMutation.isPending}>
              {uploadMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Загрузить документ
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
