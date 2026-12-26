import { createContext, useContext, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, ApiError } from '@/lib/api'
import type { User } from '@/types'

export interface ChangePasswordPayload {
  current_password: string
  new_password: string
}

interface AuthContextValue {
  user: User | null
  isLoading: boolean
  error: unknown
  retry: () => void
  login: (email: string, password: string) => Promise<User>
  changePassword: (payload: ChangePasswordPayload) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()

  const meQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: async (): Promise<User | null> => {
      try {
        return await api.get<User>('/auth/me')
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          return null
        }
        throw error
      }
    },
    retry: false,
    staleTime: 60_000,
  })

  const loginMutation = useMutation({
    mutationFn: (vars: { email: string; password: string }) => api.post<User>('/auth/login', vars),
    onSuccess: (user) => {
      queryClient.setQueryData(['auth', 'me'], user)
    },
  })

  const changePasswordMutation = useMutation({
    mutationFn: (payload: ChangePasswordPayload) => api.post<void>('/auth/change-password', payload),
  })

  const logoutMutation = useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSuccess: () => {
      queryClient.clear()
      queryClient.setQueryData(['auth', 'me'], null)
    },
  })

  const value: AuthContextValue = {
    user: meQuery.data ?? null,
    isLoading: meQuery.isLoading,
    error: meQuery.isError ? meQuery.error : null,
    retry: () => {
      void meQuery.refetch()
    },
    login: (email, password) => loginMutation.mutateAsync({ email, password }),
    changePassword: (payload) => changePasswordMutation.mutateAsync(payload),
    logout: () => logoutMutation.mutateAsync(),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth должен использоваться внутри AuthProvider')
  }
  return context
}
