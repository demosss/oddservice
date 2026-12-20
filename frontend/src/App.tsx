import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { ProjectLayout } from '@/components/layout/ProjectLayout'
import { Toaster } from '@/components/ui/sonner'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { RegisterPage } from '@/features/auth/RegisterPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { ClassificationPage } from '@/features/classification/ClassificationPage'
import { ParameterEditorPage } from '@/features/classification/ParameterEditorPage'
import { FeedbackPage } from '@/features/feedback/FeedbackPage'
import { ProjectOverviewPage } from '@/features/project/ProjectOverviewPage'
import { ProjectSettingsPage } from '@/features/project/ProjectSettingsPage'
import { StagePage } from '@/features/project/StagePage'
import { NewProjectPage } from '@/features/projects/NewProjectPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { TransportProfilesPage } from '@/features/transport-profiles/TransportProfilesPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
})

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/projects/new" element={<NewProjectPage />} />
              <Route path="/transport-profiles" element={<TransportProfilesPage />} />
              <Route path="/projects/:projectId" element={<ProjectLayout />}>
                <Route index element={<ProjectOverviewPage />} />
                <Route path="classification" element={<ClassificationPage />} />
                <Route
                  path="classification/parameters/:parameterId"
                  element={<ParameterEditorPage />}
                />
                <Route path="feedback" element={<FeedbackPage />} />
                <Route path="settings" element={<ProjectSettingsPage />} />
                <Route path="stages/:stageNumber" element={<StagePage />} />
              </Route>
            </Route>
            <Route path="/" element={<Navigate to="/projects" replace />} />
            <Route path="*" element={<Navigate to="/projects" replace />} />
          </Routes>
          <Toaster position="top-right" richColors />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
