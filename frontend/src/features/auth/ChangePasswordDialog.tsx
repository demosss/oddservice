import { useEffect, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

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
import { Label } from '@/components/ui/label'
import { useAuth } from '@/features/auth/AuthProvider'
import { ApiError } from '@/lib/api'

const schema = z
  .object({
    current_password: z.string().min(1, 'Введите текущий пароль').max(72),
    new_password: z.string().min(8, 'Пароль должен содержать не менее 8 символов').max(72),
    new_password_confirm: z.string().min(1, 'Повторите новый пароль'),
  })
  .refine((values) => values.new_password === values.new_password_confirm, {
    message: 'Пароли не совпадают',
    path: ['new_password_confirm'],
  })
  .refine((values) => values.new_password !== values.current_password, {
    message: 'Новый пароль должен отличаться от текущего',
    path: ['new_password'],
  })

type FormValues = z.infer<typeof schema>

interface ChangePasswordDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ChangePasswordDialog({ open, onOpenChange }: ChangePasswordDialogProps) {
  const { changePassword } = useAuth()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { current_password: '', new_password: '', new_password_confirm: '' },
  })

  useEffect(() => {
    if (open) {
      reset({ current_password: '', new_password: '', new_password_confirm: '' })
      setFormError(null)
    }
  }, [open, reset])

  const onSubmit = async (values: FormValues) => {
    setFormError(null)
    try {
      await changePassword({
        current_password: values.current_password,
        new_password: values.new_password,
      })
      toast.success('Пароль изменён')
      onOpenChange(false)
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Не удалось изменить пароль')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Изменение пароля</DialogTitle>
          <DialogDescription>
            Введите текущий пароль и новый пароль. После смены пароля остальные сеансы будут завершены.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {formError ? (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="current-password">Текущий пароль</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              {...register('current_password')}
            />
            {errors.current_password ? (
              <p className="text-sm text-destructive">{errors.current_password.message}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">Новый пароль</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              {...register('new_password')}
            />
            {errors.new_password ? (
              <p className="text-sm text-destructive">{errors.new_password.message}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password-confirm">Повторите новый пароль</Label>
            <Input
              id="new-password-confirm"
              type="password"
              autoComplete="new-password"
              {...register('new_password_confirm')}
            />
            {errors.new_password_confirm ? (
              <p className="text-sm text-destructive">{errors.new_password_confirm.message}</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить новый пароль
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
