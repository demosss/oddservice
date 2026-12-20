import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { CriteriaPanel } from '@/components/common/CriteriaPanel'
import type { StageCriterion } from '@/types'

const failedCriteria: StageCriterion[] = [
  {
    code: 'К1',
    title: 'Слои условий и корректный слой у каждого параметра',
    passed: true,
    message: 'Слои условий представлены',
  },
  {
    code: 'К5',
    title: 'Контрольные списки пройдены, κ = 1',
    passed: false,
    message: 'Принято 1 из 2 пунктов, κ = 0.500. Требуется κ = 1',
  },
]

const passedCriteria: StageCriterion[] = [
  { ...failedCriteria[0] },
  {
    code: 'К5',
    title: 'Контрольные списки пройдены, κ = 1',
    passed: true,
    message: 'Принято пунктов: 2 из 2, κ = 1',
  },
]

describe('CriteriaPanel', () => {
  it('блокирует кнопку утверждения при непройденных критериях', async () => {
    const onApprove = vi.fn()
    const user = userEvent.setup()
    render(
      <CriteriaPanel
        criteria={failedCriteria}
        canApprove
        onApprove={onApprove}
      />,
    )

    expect(screen.getByText('Выполнено критериев: 1 из 2. Этап утверждается только после выполнения всех критериев К1–К7.')).toBeInTheDocument()
    expect(screen.getByText('Принято 1 из 2 пунктов, κ = 0.500. Требуется κ = 1')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Утвердить этап' })
    expect(button).toBeDisabled()
    await user.click(button)
    expect(onApprove).not.toHaveBeenCalled()
  })

  it('разрешает утверждение после выполнения всех критериев', async () => {
    const onApprove = vi.fn()
    const user = userEvent.setup()
    render(
      <CriteriaPanel
        criteria={passedCriteria}
        canApprove
        onApprove={onApprove}
      />,
    )

    const button = screen.getByRole('button', { name: 'Утвердить этап' })
    expect(button).toBeEnabled()
    await user.click(button)
    expect(onApprove).toHaveBeenCalledTimes(1)
  })

  it('блокирует утверждение без прав владельца или руководителя', () => {
    render(
      <CriteriaPanel
        criteria={passedCriteria}
        canApprove={false}
        onApprove={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Утвердить этап' })).toBeDisabled()
    expect(screen.getByText('Утверждать этап могут владелец и руководитель проекта.')).toBeInTheDocument()
  })

  it('показывает утверждённый этап и блокирует повторное утверждение', () => {
    render(
      <CriteriaPanel
        criteria={passedCriteria}
        canApprove
        approved
        approvedAt="2026-01-02T10:00:00"
        onApprove={vi.fn()}
      />,
    )

    expect(screen.getByText('Этап утверждён')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Утвердить этап' })).toBeDisabled()
  })
})
