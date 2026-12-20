import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ChangePasswordDialog } from '@/features/auth/ChangePasswordDialog'
import { ApiError } from '@/lib/api'

const changePasswordMock = vi.hoisted(() => vi.fn())

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: null,
    isLoading: false,
    login: vi.fn(),
    changePassword: changePasswordMock,
    logout: vi.fn(),
  }),
}))

function renderDialog(onOpenChange = vi.fn()) {
  return render(<ChangePasswordDialog open onOpenChange={onOpenChange} />)
}

describe('ChangePasswordDialog', () => {
  beforeEach(() => {
    changePasswordMock.mockReset()
    changePasswordMock.mockResolvedValue(undefined)
  })

  it('меняет пароль и закрывает диалог', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    await user.type(screen.getByLabelText('Текущий пароль'), 'old-password')
    await user.type(screen.getByLabelText('Новый пароль'), 'new-password-123')
    await user.type(screen.getByLabelText('Повторите новый пароль'), 'new-password-123')
    await user.click(screen.getByRole('button', { name: 'Сохранить новый пароль' }))

    await waitFor(() =>
      expect(changePasswordMock).toHaveBeenCalledWith({
        current_password: 'old-password',
        new_password: 'new-password-123',
      }),
    )
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('не отправляет несовпадающие пароли', async () => {
    const user = userEvent.setup()
    renderDialog()

    await user.type(screen.getByLabelText('Текущий пароль'), 'old-password')
    await user.type(screen.getByLabelText('Новый пароль'), 'new-password-123')
    await user.type(screen.getByLabelText('Повторите новый пароль'), 'another-password-123')
    await user.click(screen.getByRole('button', { name: 'Сохранить новый пароль' }))

    expect(await screen.findByText('Пароли не совпадают')).toBeInTheDocument()
    expect(changePasswordMock).not.toHaveBeenCalled()
  })

  it('не принимает новый пароль, совпадающий с текущим', async () => {
    const user = userEvent.setup()
    renderDialog()

    await user.type(screen.getByLabelText('Текущий пароль'), 'same-password-123')
    await user.type(screen.getByLabelText('Новый пароль'), 'same-password-123')
    await user.type(screen.getByLabelText('Повторите новый пароль'), 'same-password-123')
    await user.click(screen.getByRole('button', { name: 'Сохранить новый пароль' }))

    expect(await screen.findByText('Новый пароль должен отличаться от текущего')).toBeInTheDocument()
    expect(changePasswordMock).not.toHaveBeenCalled()
  })

  it('показывает ошибку сервера при неверном текущем пароле', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    changePasswordMock.mockRejectedValue(new ApiError(400, 'Неверный текущий пароль'))
    renderDialog(onOpenChange)

    await user.type(screen.getByLabelText('Текущий пароль'), 'wrong-password')
    await user.type(screen.getByLabelText('Новый пароль'), 'new-password-123')
    await user.type(screen.getByLabelText('Повторите новый пароль'), 'new-password-123')
    await user.click(screen.getByRole('button', { name: 'Сохранить новый пароль' }))

    expect(await screen.findByText('Неверный текущий пароль')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })
})
