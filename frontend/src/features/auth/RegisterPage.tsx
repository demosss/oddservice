import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/features/auth/AuthProvider'
import { ApiError } from '@/lib/api'

const schema = z
  .object({
    full_name: z.string().trim().min(2, 'Укажите имя (не менее 2 символов)').max(255),
    email: z.string().min(1, 'Введите email').email('Введите корректный email'),
    password: z.string().min(8, 'Пароль должен содержать не менее 8 символов').max(72),
    passwordConfirm: z.string().min(1, 'Повторите пароль'),
  })
  .refine((values) => values.password === values.passwordConfirm, {
    message: 'Пароли не совпадают',
    path: ['passwordConfirm'],
  })

type FormValues = z.infer<typeof schema>

export function RegisterPage() {
  const { user, register: registerUser } = useAuth()
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { full_name: '', email: '', password: '', passwordConfirm: '' },
  })

  if (user) {
    return <Navigate to="/projects" replace />
  }

  const onSubmit = async (values: FormValues) => {
    setFormError(null)
    try {
      await registerUser({
        email: values.email,
        full_name: values.full_name,
        password: values.password,
      })
      navigate('/projects', { replace: true })
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Не удалось зарегистрироваться')
    }
  }

  return (
    <AuthLayout title="Регистрация" description="Создайте учётную запись для работы с проектами методики.">
      <Card>
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <CardHeader>
            <CardTitle className="text-lg">Новая учётная запись</CardTitle>
            <CardDescription>Первый зарегистрированный пользователь получает права администратора.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {formError ? (
              <Alert variant="destructive">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="full_name">Имя и фамилия</Label>
              <Input id="full_name" autoComplete="name" placeholder="Иван Иванов" {...register('full_name')} />
              {errors.full_name ? <p className="text-sm text-destructive">{errors.full_name.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" autoComplete="email" placeholder="name@example.com" {...register('email')} />
              {errors.email ? <p className="text-sm text-destructive">{errors.email.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Пароль</Label>
              <Input id="password" type="password" autoComplete="new-password" {...register('password')} />
              {errors.password ? <p className="text-sm text-destructive">{errors.password.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="passwordConfirm">Повторите пароль</Label>
              <Input id="passwordConfirm" type="password" autoComplete="new-password" {...register('passwordConfirm')} />
              {errors.passwordConfirm ? (
                <p className="text-sm text-destructive">{errors.passwordConfirm.message}</p>
              ) : null}
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={isSubmitting} className="w-full">
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Зарегистрироваться
            </Button>
          </CardFooter>
        </form>
      </Card>
      <p className="text-center text-sm text-muted-foreground">
        Уже есть учётная запись?{' '}
        <Link to="/login" className="font-medium text-primary hover:underline">
          Войти
        </Link>
      </p>
    </AuthLayout>
  )
}
