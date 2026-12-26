import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { ErrorBoundary } from '@/components/layout/ErrorBoundary'
import { NotFoundPage } from '@/components/layout/NotFoundPage'
import { ProjectLayout } from '@/components/layout/ProjectLayout'
import { Toaster } from '@/components/ui/sonner'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { ClassificationPage } from '@/features/classification/ClassificationPage'
import { ParameterEditorPage } from '@/features/classification/ParameterEditorPage'
import { FeedbackPage } from '@/features/feedback/FeedbackPage'
import { ChangelogPage } from '@/features/project/ChangelogPage'
import { ExportPage } from '@/features/project/ExportPage'
import { ProjectOverviewPage } from '@/features/project/ProjectOverviewPage'
import { ProjectSettingsPage } from '@/features/project/ProjectSettingsPage'
import { TraceabilityPage } from '@/features/project/TraceabilityPage'
import { StagePage } from '@/features/project/StagePage'
import { NewProjectPage } from '@/features/projects/NewProjectPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { TransportProfilesPage } from '@/features/transport-profiles/TransportProfilesPage'
import { UsersPage } from '@/features/users/UsersPage'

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
          <ErrorBoundary>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/projects/new" element={<NewProjectPage />} />
              <Route path="/transport-profiles" element={<TransportProfilesPage />} />
              <Route path="/users" element={<UsersPage />} />
              <Route path="/projects/:projectId" element={<ProjectLayout />}>
                <Route index element={<ProjectOverviewPage />} />
                <Route path="classification" element={<ClassificationPage />} />
                <Route
                  path="classification/parameters/:parameterId"
                  element={<ParameterEditorPage />}
                />
                <Route path="feedback" element={<FeedbackPage />} />
                <Route path="changelog" element={<ChangelogPage />} />
                <Route path="traceability" element={<TraceabilityPage />} />
                <Route path="export" element={<ExportPage />} />
                <Route path="settings" element={<ProjectSettingsPage />} />
                <Route path="stages/:stageNumber" element={<StagePage />} />
              </Route>
            </Route>
              <Route path="/" element={<Navigate to="/projects" replace />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </ErrorBoundary>
          <Toaster position="top-right" richColors />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
