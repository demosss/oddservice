import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FolderOpen, Loader2 } from 'lucide-react'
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

import { DOCUMENT_FILE_ACCEPT, DOCUMENT_FILE_FORMATS } from './UploadDocumentDialog'
import { directoryFilePath, filterDirectoryFiles } from './directoryUpload'

interface UploadFailure {
  file: File
  message: string
}

interface UploadDirectoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: number
  llmConfigured: boolean
  onUploaded: () => void
}

export function UploadDirectoryDialog({
  open,
  onOpenChange,
  projectId,
  llmConfigured,
  onUploaded,
}: UploadDirectoryDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [ignored, setIgnored] = useState(0)
  const [autoAnalyze, setAutoAnalyze] = useState(llmConfigured)
  const [errors, setErrors] = useState<string[]>([])
  const [failures, setFailures] = useState<string[]>([])
  const [resultMessage, setResultMessage] = useState('')
  const [uploading, setUploading] = useState(false)
  const [completed, setCompleted] = useState(0)
  const [currentFile, setCurrentFile] = useState('')

  useEffect(() => {
    if (!open) return
    setFiles([])
    setIgnored(0)
    setAutoAnalyze(llmConfigured)
    setErrors([])
    setFailures([])
    setResultMessage('')
    setCompleted(0)
    setCurrentFile('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [open, llmConfigured])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!files.length) {
      setErrors(['Выберите каталог с поддерживаемыми документами'])
      return
    }
    setUploading(true)
    setErrors([])
    setFailures([])
    setResultMessage('')
    setCompleted(0)
    const failedFiles: UploadFailure[] = []
    let uploaded = 0

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]
      setCurrentFile(directoryFilePath(file))
      const formData = new FormData()
      formData.append('file', file)
      formData.append('included', 'true')
      formData.append('auto_analyze', autoAnalyze && llmConfigured ? 'true' : 'false')
      try {
        await api.upload<NormativeDocument>(
          `/projects/${projectId}/stage2/documents/upload`,
          formData,
        )
        uploaded += 1
      } catch (error) {
        failedFiles.push({
          file,
          message:
            error instanceof ApiError ? error.message : 'Не удалось загрузить документ',
        })
      }
      setCompleted(index + 1)
    }

    setUploading(false)
    setCurrentFile('')
    if (uploaded > 0) {
      onUploaded()
      toast.success(`Загружено документов: ${uploaded}`)
    }
    if (failedFiles.length) {
      setResultMessage(`Загружено документов: ${uploaded}. Ошибок: ${failedFiles.length}.`)
      setFailures(
        failedFiles.map((failure) => `${directoryFilePath(failure.file)}: ${failure.message}`),
      )
      setFiles(failedFiles.map((failure) => failure.file))
      setIgnored(0)
      setCompleted(0)
    } else {
      onOpenChange(false)
    }
  }

  const progress = files.length ? Math.round((completed / files.length) * 100) : 0
  const directoryName = files.length ? directoryFilePath(files[0]).split('/')[0] : ''

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!uploading) onOpenChange(nextOpen)
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Загрузка документов из каталога</DialogTitle>
          <DialogDescription>
            Выберите папку. Приложение найдёт поддерживаемые документы во всех вложенных
            папках, загрузит их в корпус и поставит в очередь на обработку.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errors.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>Проверьте форму</AlertTitle>
              <AlertDescription>{errors.join(' ')}</AlertDescription>
            </Alert>
          ) : null}

          <FormField
            label="Каталог документов"
            htmlFor="document-upload-directory"
            required
            hint={`Допустимые форматы: ${DOCUMENT_FILE_FORMATS}.`}
          >
            <Input
              ref={fileInputRef}
              id="document-upload-directory"
              type="file"
              accept={DOCUMENT_FILE_ACCEPT}
              multiple
              {...{ webkitdirectory: '' }}
              disabled={uploading}
              onChange={(event) => {
                const selected = filterDirectoryFiles(Array.from(event.target.files ?? []))
                setFiles(selected.documents)
                setIgnored(selected.ignored)
                setFailures([])
                setResultMessage('')
                setCompleted(0)
              }}
            />
          </FormField>

          {files.length ? (
            <div className="space-y-2 rounded-md border bg-muted/20 p-3 text-sm">
              <p>
                Каталог: <span className="font-medium">{directoryName}</span>
              </p>
              <p>
                Найдено документов: {files.length}
                {ignored ? `; других файлов пропущено: ${ignored}` : ''}
              </p>
              <ul className="max-h-32 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                {files.slice(0, 8).map((file) => (
                  <li key={directoryFilePath(file)}>{directoryFilePath(file)}</li>
                ))}
                {files.length > 8 ? <li>и ещё {files.length - 8}…</li> : null}
              </ul>
            </div>
          ) : null}

          <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={autoAnalyze && llmConfigured}
              disabled={!llmConfigured || uploading}
              onChange={(event) => setAutoAnalyze(event.target.checked)}
            />
            <span>Запустить автоматический анализ LLM для всех документов</span>
          </label>

          {!llmConfigured ? (
            <Alert>
              <AlertTitle>LLM не настроена</AlertTitle>
              <AlertDescription>
                Документы будут сохранены и обработаны без автоматического LLM-анализа.
              </AlertDescription>
            </Alert>
          ) : null}

          {uploading ? (
            <div className="space-y-2" aria-live="polite">
              <div className="flex justify-between gap-3 text-sm">
                <span>Загружено {completed} из {files.length}</span>
                <span>{progress}%</span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Прогресс загрузки каталога"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
              >
                <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
              </div>
              <p className="break-all text-xs text-muted-foreground">{currentFile}</p>
            </div>
          ) : null}

          {resultMessage ? (
            <Alert>
              <AlertDescription>{resultMessage}</AlertDescription>
            </Alert>
          ) : null}
          {failures.length ? (
            <Alert variant="destructive">
              <AlertTitle>Некоторые документы не загружены</AlertTitle>
              <AlertDescription>
                <ul className="max-h-36 list-inside list-disc space-y-1 overflow-y-auto">
                  {failures.map((failure) => (
                    <li key={failure}>{failure}</li>
                  ))}
                </ul>
                <p className="mt-2">При повторе будут отправлены только неудачные файлы.</p>
              </AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={uploading}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={uploading || !files.length}>
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FolderOpen className="h-4 w-4" />
              )}
              {failures.length ? 'Повторить неудачные' : 'Загрузить каталог'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
