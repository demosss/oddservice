import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
import { useAuth } from '@/features/auth/AuthProvider'
import { api, ApiError } from '@/lib/api'
import type { User } from '@/types'

interface EditUserDialogProps {
  user: User | null
  onOpenChange: (open: boolean) => void
}

export function EditUserDialog({ user, onOpenChange }: EditUserDialogProps) {
  const { user: currentUser } = useAuth()
  const queryClient = useQueryClient()
  const [fullName, setFullName] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    setFullName(user?.full_name ?? '')
    setValidationError(null)
  }, [user])

  const editMutation = useMutation({
    mutationFn: ({ id, full_name }: { id: number; full_name: string }) =>
      api.patch<User>(`/users/${id}`, { full_name }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      if (updated.id === currentUser?.id) {
        queryClient.setQueryData(['auth', 'me'], updated)
      }
      onOpenChange(false)
      toast.success('Имя пользователя обновлено')
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!user) return
    const normalized = fullName.trim()
    if (normalized.length < 2) {
      setValidationError('Укажите имя (не менее 2 символов)')
      return
    }
    setValidationError(null)
    editMutation.mutate({ id: user.id, full_name: normalized })
  }

  const serverError = editMutation.isError
    ? editMutation.error instanceof ApiError
      ? editMutation.error.message
      : 'Не удалось изменить пользователя'
    : null

  return (
    <Dialog open={user !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Редактирование пользователя</DialogTitle>
          <DialogDescription>{user?.email}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {validationError || serverError ? (
            <Alert variant="destructive">
              <AlertDescription>{validationError ?? serverError}</AlertDescription>
            </Alert>
          ) : null}
          <FormField label="Имя и фамилия" htmlFor="edit-user-full-name" required>
            <Input
              id="edit-user-full-name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              autoComplete="off"
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={editMutation.isPending}>
              {editMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
