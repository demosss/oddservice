import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StakeholderClassBadge } from '@/features/stage2/StakeholderClassBadge'
import { stakeholderClassFromScores } from '@/features/stage2/stage2'

describe('StakeholderClassBadge', () => {
  it('показывает классы ключевой, значимой и фоновой стороны', () => {
    render(
      <div>
        <StakeholderClassBadge stakeholderClass="key" />
        <StakeholderClassBadge stakeholderClass="significant" />
        <StakeholderClassBadge stakeholderClass="background" />
      </div>,
    )

    const key = screen.getByText('Ключевая')
    expect(key).toBeInTheDocument()
    expect(key).toHaveAttribute('data-stakeholder-class', 'key')
    expect(key).toHaveClass('bg-destructive')
    const significant = screen.getByText('Значимая')
    expect(significant).toHaveAttribute('data-stakeholder-class', 'significant')
    expect(significant).toHaveClass('bg-blue-600')
    const background = screen.getByText('Фоновая')
    expect(background).toHaveAttribute('data-stakeholder-class', 'background')
    expect(background).toHaveClass('bg-muted')
  })

  it('вычисляет класс по числу выраженных признаков, а не по сумме', () => {
    const key = stakeholderClassFromScores(3, 3, 3)
    expect(key.stakeholderClass).toBe('key')
    expect(key.expressed).toBe(3)
    expect(key.significance).toBe(1)

    const significant = stakeholderClassFromScores(3, 2, 0)
    expect(significant.stakeholderClass).toBe('significant')
    expect(significant.expressed).toBe(2)
    expect(significant.significance).toBeCloseTo(5 / 9)

    const background = stakeholderClassFromScores(1, 0, 3)
    expect(background.stakeholderClass).toBe('background')
    expect(background.expressed).toBe(1)
    expect(background.significance).toBeCloseTo(4 / 9)
  })
})
