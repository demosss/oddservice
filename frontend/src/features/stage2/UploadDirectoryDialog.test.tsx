import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { filterDirectoryFiles } from '@/features/stage2/directoryUpload'
import { UploadDirectoryDialog } from '@/features/stage2/UploadDirectoryDialog'
import { ApiError } from '@/lib/api'

const apiMocks = vi.hoisted(() => ({ upload: vi.fn() }))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: apiMocks }
})

function directoryFile(name: string, relativePath: string): File {
  const file = new File(['document'], name)
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath })
  return file
}

function renderDialog() {
  const onOpenChange = vi.fn()
  const onUploaded = vi.fn()
  render(
    <UploadDirectoryDialog
      open
      onOpenChange={onOpenChange}
      projectId={1}
      llmConfigured
      onUploaded={onUploaded}
    />,
  )
  return { onOpenChange, onUploaded }
}

describe('Загрузка каталога', () => {
  beforeEach(() => {
    apiMocks.upload.mockReset()
  })

  it('рекурсивно отбирает поддерживаемые файлы и пропускает служебные', () => {
    const rules = directoryFile('rules.pdf', 'root/nested/rules.pdf')
    const local = directoryFile('local.DOCX', 'root/local.DOCX')
    const unsupported = directoryFile('notes.exe', 'root/notes.exe')
    const temporary = directoryFile('~$rules.docx', 'root/~$rules.docx')
    const cache = directoryFile('rules.pdf.extracted.txt', 'root/rules.pdf.extracted.txt')

    const result = filterDirectoryFiles([rules, unsupported, local, temporary, cache])

    expect(result.documents).toEqual([local, rules])
    expect(result.ignored).toBe(3)
  })

  it('загружает все выбранные документы с автоматическим анализом', async () => {
    const user = userEvent.setup()
    const { onOpenChange, onUploaded } = renderDialog()
    apiMocks.upload.mockResolvedValue({ analysis_status: 'pending' })
    const input = screen.getByLabelText(/Каталог документов/)
    expect(input).toHaveAttribute('webkitdirectory')

    fireEvent.change(input, {
      target: {
        files: [
          directoryFile('one.pdf', 'root/one.pdf'),
          directoryFile('two.pdf', 'root/nested/two.pdf'),
        ],
      },
    })
    await user.click(screen.getByRole('button', { name: 'Загрузить каталог' }))

    await waitFor(() => expect(apiMocks.upload).toHaveBeenCalledTimes(2))
    const requests = apiMocks.upload.mock.calls
    expect(requests.map(([, formData]) => (formData.get('file') as File).name)).toEqual([
      'two.pdf',
      'one.pdf',
    ])
    for (const [url, formData] of requests) {
      expect(url).toBe('/projects/1/stage2/documents/upload')
      expect(formData.get('auto_analyze')).toBe('true')
      expect(formData.get('included')).toBe('true')
    }
    expect(onUploaded).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('продолжает после ошибки и повторяет только неудачный файл', async () => {
    const user = userEvent.setup()
    renderDialog()
    apiMocks.upload
      .mockRejectedValueOnce(new ApiError(500, 'Ошибка загрузки'))
      .mockResolvedValueOnce({ analysis_status: 'pending' })
      .mockResolvedValueOnce({ analysis_status: 'pending' })

    fireEvent.change(screen.getByLabelText(/Каталог документов/), {
      target: {
        files: [
          directoryFile('one.pdf', 'root/one.pdf'),
          directoryFile('two.pdf', 'root/two.pdf'),
        ],
      },
    })
    await user.click(screen.getByRole('button', { name: 'Загрузить каталог' }))

    await screen.findByText('Некоторые документы не загружены')
    expect(apiMocks.upload).toHaveBeenCalledTimes(2)
    expect(screen.getByText(/root\/one.pdf: Ошибка загрузки/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Повторить неудачные' }))
    await waitFor(() => expect(apiMocks.upload).toHaveBeenCalledTimes(3))
    const retryFormData = apiMocks.upload.mock.calls[2][1]
    expect((retryFormData.get('file') as File).name).toBe('one.pdf')
  })
})
