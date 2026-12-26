import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/AuthProvider'
import { ApiError } from '@/lib/api'

export function RequireAuth() {
  const { user, isLoading, error, retry } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : 'Проверьте соединение с сервером и повторите попытку.'
    return (
      <div className="container max-w-lg py-16">
        <Alert variant="destructive">
          <AlertTitle>Не удалось подключиться к серверу</AlertTitle>
          <AlertDescription>
            <p>{message}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={retry}>
              Повторить
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  return <Outlet />
}
