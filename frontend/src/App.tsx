import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { ErrorBoundary } from '@/components/layout/ErrorBoundary'
import { NotFoundPage } from '@/components/layout/NotFoundPage'
import { ProjectLayout } from '@/components/layout/ProjectLayout'
import { Toaster } from '@/components/ui/sonner'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { ClassificationPage } from '@/features/classification/ClassificationPage'
import { WorkflowDatasetPage } from '@/features/dataset/WorkflowDatasetPage'
import { WorkflowParameterEditorPage } from '@/features/workflow/WorkflowParameterEditorPage'
import { ProjectOverviewPage } from '@/features/project/ProjectOverviewPage'
import { ProjectSettingsPage } from '@/features/project/ProjectSettingsPage'
import { NewProjectPage } from '@/features/projects/NewProjectPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { TransportProfilesPage } from '@/features/transport-profiles/TransportProfilesPage'
import { UsersPage } from '@/features/users/UsersPage'
import { WorkflowBoundariesPage } from '@/features/workflow/WorkflowBoundariesPage'
import { WorkflowExportPage } from '@/features/workflow/WorkflowExportPage'
import { WorkflowPhasesPage } from '@/features/workflow/WorkflowPhasesPage'
import { WorkflowSystemsPage } from '@/features/workflow/WorkflowSystemsPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
})

function LegacyStageRedirect() {
  const { projectId } = useParams()
  return <Navigate to={`/projects/${projectId}`} replace />
}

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
                  <Route path="classification/parameters/:parameterId" element={<WorkflowParameterEditorPage />} />
                  <Route path="phases" element={<WorkflowPhasesPage />} />
                  <Route path="systems" element={<WorkflowSystemsPage />} />
                  <Route path="boundaries" element={<WorkflowBoundariesPage />} />
                  <Route path="dataset" element={<WorkflowDatasetPage />} />
                  <Route path="export" element={<WorkflowExportPage />} />
                  <Route path="settings" element={<ProjectSettingsPage />} />
                  <Route path="stages/*" element={<LegacyStageRedirect />} />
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
