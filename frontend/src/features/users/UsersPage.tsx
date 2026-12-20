import { useState } from 'react'
import { Link } from 'react-router-dom'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Plus, UserPlus, Users } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'
import { FormField } from '@/components/common/FormField'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { UserMenu } from '@/components/layout/UserMenu'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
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
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import type { User } from '@/types'

const createSchema = z.object({
  full_name: z.string().trim().min(2, 'Укажите имя (не менее 2 символов)').max(255),
  email: z.string().min(1, 'Введите email').email('Введите корректный email'),
})

type CreateValues = z.infer<typeof createSchema>

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

function UsersHeader() {
  return (
    <header className="border-b bg-card">
      <div className="container flex h-16 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/projects">
              <ArrowLeft className="h-4 w-4" />
              Проекты
            </Link>
          </Button>
          <span className="text-sm text-muted-foreground">/</span>
          <span className="truncate text-sm font-medium">Пользователи</span>
        </div>
        <UserMenu />
      </div>
    </header>
  )
}

function roleLabel(role: string): string {
  return role === 'admin' ? 'Администратор' : 'Пользователь'
}

export function UsersPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get<User[]>('/users'),
    enabled: user?.global_role === 'admin',
  })

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { full_name: '', email: '' },
  })

  const createMutation = useMutation({
    mutationFn: (payload: CreateValues) => api.post<User>('/users', payload),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      setCreateOpen(false)
      toast.success(
        `Пользователь ${created.full_name} добавлен. Регистрационные данные отправлены на ${created.email}.`,
      )
    },
  })

  if (!user) return null

  const openCreate = () => {
    reset({ full_name: '', email: '' })
    createMutation.reset()
    setCreateOpen(true)
  }

  const onSubmit = (values: CreateValues) => {
    createMutation.mutate(values)
  }

  const columns: DataTableColumn<User>[] = [
    {
      key: 'full_name',
      header: 'Имя',
      render: (item) => <span className="font-medium">{item.full_name}</span>,
      sortValue: (item) => item.full_name,
    },
    {
      key: 'email',
      header: 'Email',
      render: (item) => item.email,
      sortValue: (item) => item.email,
    },
    {
      key: 'global_role',
      header: 'Роль',
      render: (item) => (
        <Badge variant={item.global_role === 'admin' ? 'default' : 'secondary'}>
          {roleLabel(item.global_role)}
        </Badge>
      ),
      sortValue: (item) => roleLabel(item.global_role),
    },
    {
      key: 'created_at',
      header: 'Создан',
      render: (item) => formatDateTime(item.created_at),
      sortValue: (item) => item.created_at,
    },
  ]

  return (
    <div className="min-h-screen bg-background">
      <UsersHeader />
      <main className="container max-w-6xl py-8">
        {user.global_role !== 'admin' ? (
          <Alert variant="destructive">
            <AlertTitle>Недостаточно прав</AlertTitle>
            <AlertDescription>
              Управлять пользователями может только глобальный администратор.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-6">
            <PageHeader
              title="Пользователи"
              description="Новый пользователь создаётся администратором: укажите имя и email. Надёжный пароль генерируется автоматически и отправляется на указанную почту."
            >
              <Button type="button" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Добавить пользователя
              </Button>
            </PageHeader>

            {usersQuery.isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((item) => (
                  <Skeleton key={item} className="h-12 w-full" />
                ))}
              </div>
            ) : null}

            {usersQuery.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Не удалось загрузить пользователей</AlertTitle>
                <AlertDescription>
                  <p>Проверьте соединение с сервером и повторите попытку.</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => usersQuery.refetch()}
                  >
                    Повторить
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}

            {usersQuery.data && usersQuery.data.length === 0 ? (
              <EmptyState
                icon={Users}
                title="Пользователей пока нет"
                description="Добавьте первого пользователя. Регистрационные данные придут на указанную электронную почту."
                action={
                  <Button type="button" onClick={openCreate}>
                    <UserPlus className="h-4 w-4" />
                    Добавить пользователя
                  </Button>
                }
              />
            ) : null}

            {usersQuery.data && usersQuery.data.length > 0 ? (
              <DataTable
                data={usersQuery.data}
                columns={columns}
                getRowKey={(item) => item.id}
                searchPlaceholder="Поиск по имени или email"
                searchValue={(item) => `${item.full_name} ${item.email}`}
                initialSort={{ key: 'full_name', direction: 'asc' }}
                minWidthClassName="min-w-[640px]"
              />
            ) : null}
          </div>
        )}
      </main>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новый пользователь</DialogTitle>
            <DialogDescription>
              Укажите имя и электронную почту. Надёжный пароль будет сгенерирован автоматически и
              отправлен на указанный адрес вместе с именем. Позже пользователь сможет сменить пароль.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            {createMutation.isError ? (
              <Alert variant="destructive">
                <AlertDescription>
                  {errorMessage(createMutation.error, 'Не удалось добавить пользователя')}
                </AlertDescription>
              </Alert>
            ) : null}
            <FormField
              label="Имя и фамилия"
              htmlFor="new-user-full-name"
              error={errors.full_name?.message}
              required
            >
              <Input
                id="new-user-full-name"
                autoComplete="off"
                placeholder="Иван Иванов"
                {...register('full_name')}
              />
            </FormField>
            <FormField label="Email" htmlFor="new-user-email" error={errors.email?.message} required>
              <Input
                id="new-user-email"
                type="email"
                autoComplete="off"
                placeholder="name@example.com"
                {...register('email')}
              />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Создать пользователя
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
