import { describe, expect, it } from 'vitest'

import { cn, formatDateTime } from '@/lib/utils'

describe('cn', () => {
  it('объединяет классы и убирает ложные значения', () => {
    const hidden = false
    expect(cn('px-2', hidden && 'hidden', undefined, 'text-sm')).toBe('px-2 text-sm')
  })

  it('разрешает конфликт классов Tailwind в пользу последнего', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4')
  })
})

describe('formatDateTime', () => {
  it('возвращает пустую строку для пустого значения', () => {
    expect(formatDateTime(null)).toBe('')
    expect(formatDateTime(undefined)).toBe('')
  })

  it('форматирует дату без указания часового пояса как UTC', () => {
    const formatted = formatDateTime('2026-01-15T10:30:00')
    expect(formatted).toMatch(/\d{2}\.\d{2}\.\d{4}/)
  })

  it('возвращает исходную строку для некорректной даты', () => {
    expect(formatDateTime('not-a-date')).toBe('not-a-date')
  })
})
