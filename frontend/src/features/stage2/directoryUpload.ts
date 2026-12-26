import { DOCUMENT_FILE_ACCEPT } from './UploadDocumentDialog'

const SUPPORTED_EXTENSIONS = new Set(DOCUMENT_FILE_ACCEPT.split(','))

export function directoryFilePath(file: File): string {
  return file.webkitRelativePath || file.name
}

export function filterDirectoryFiles(files: File[]): { documents: File[]; ignored: number } {
  const documents = files.filter((file) => {
    const name = file.name.toLowerCase()
    const extension = name.includes('.') ? `.${name.split('.').pop()}` : ''
    return (
      SUPPORTED_EXTENSIONS.has(extension) &&
      !file.name.startsWith('~$') &&
      !name.endsWith('.extracted.txt') &&
      !name.endsWith('.extracted.json')
    )
  })
  documents.sort((left, right) =>
    directoryFilePath(left).localeCompare(directoryFilePath(right), 'ru'),
  )
  return { documents, ignored: files.length - documents.length }
}
