import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { AnalysisProgressPanel } from '@/features/stage2/DocumentAnalysisProgress'
import type { DocumentAnalysisRun } from '@/types'

const runningAnalysis: DocumentAnalysisRun = {
  id: 7,
  project_id: 1,
  document_id: 2,
  status: 'running',
  options: {
    metadata: true,
    requirements: true,
    double_coding: true,
    statements: true,
    gaps: true,
  },
  current_step: 'requirements',
  progress_message: 'Выделение требований: группа 3 из 5...',
  result: {
    progress: {
      percent: 30,
      enabled_steps: ['metadata', 'requirements', 'double_coding', 'statements', 'gaps'],
      completed_steps: ['metadata'],
      current_item: 2,
      total_items: 5,
    },
  },
  error: '',
  created_at: '2026-12-22T10:00:00',
  started_at: '2026-12-22T10:00:01',
  finished_at: null,
  updated_at: '2026-12-22T10:01:00',
}

describe('AnalysisProgressPanel', () => {
  it('показывает общий процент, операцию, счётчик и состояние этапов', () => {
    render(<AnalysisProgressPanel run={runningAnalysis} />)

    expect(screen.getByRole('progressbar', { name: 'Общий прогресс анализа' })).toHaveAttribute(
      'aria-valuenow',
      '30',
    )
    expect(screen.getByText('30%')).toBeInTheDocument()
    expect(screen.getByText('Выделение требований: группа 3 из 5...')).toBeInTheDocument()
    expect(screen.getByText('Обработано на текущем этапе: 2 из 5')).toBeInTheDocument()
    expect(screen.getByText('Реквизиты документа')).toBeInTheDocument()
    expect(screen.getByText('Извлечение требований')).toBeInTheDocument()
    expect(screen.getByText('Пробелы и допущения')).toBeInTheDocument()
  })

  it('показывает подготовку документа для запуска без сохранённых счётчиков', () => {
    render(
      <AnalysisProgressPanel
        run={{
          ...runningAnalysis,
          current_step: 'processing',
          progress_message: 'Подготовка текста документа...',
          result: {},
        }}
      />,
    )

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByText('Подготовка документа')).toBeInTheDocument()
    expect(screen.getByText('Подготовка текста документа...')).toBeInTheDocument()
  })
})
