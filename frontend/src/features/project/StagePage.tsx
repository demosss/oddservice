import { Link, useParams } from 'react-router-dom'

import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Stage1Page } from '@/features/stage1/Stage1Page'
import { Stage2Page } from '@/features/stage2/Stage2Page'
import { Stage3Page } from '@/features/stage3/Stage3Page'
import { Stage4Page } from '@/features/stage4/Stage4Page'
import { Stage5Page } from '@/features/stage5/Stage5Page'
import { Stage6Page } from '@/features/stage6/Stage6Page'
import { Stage7Page } from '@/features/stage7/Stage7Page'
import { Stage8Page } from '@/features/stage8/Stage8Page'
import { Stage9Page } from '@/features/stage9/Stage9Page'
import { Stage10Page } from '@/features/stage10/Stage10Page'
import { findStage } from '@/lib/stages'

export function StagePage() {
  const { stageNumber } = useParams()
  const project = useProject()
  const stage = findStage(Number(stageNumber))

  if (!stage) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          Этап не найден. <Link to={`/projects/${project.id}`} className="font-medium underline">К обзору проекта</Link>
        </AlertDescription>
      </Alert>
    )
  }

  if (stage.number === 1) {
    return <Stage1Page />
  }

  if (stage.number === 2) {
    return <Stage2Page />
  }

  if (stage.number === 3) {
    return <Stage3Page />
  }

  if (stage.number === 4) {
    return <Stage4Page />
  }

  if (stage.number === 5) {
    return <Stage5Page />
  }

  if (stage.number === 6) {
    return <Stage6Page />
  }

  if (stage.number === 7) {
    return <Stage7Page />
  }

  if (stage.number === 8) {
    return <Stage8Page />
  }

  if (stage.number === 9) {
    return <Stage9Page />
  }

  if (stage.number === 10) {
    return <Stage10Page />
  }

  return (
    <div className="space-y-6">
      <PageHeader title={`Этап ${stage.number}. ${stage.title}`} description={stage.description}>
        <Badge variant="muted">Не начат</Badge>
      </PageHeader>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Раздел в разработке</CardTitle>
          <CardDescription>
            Функциональность этапа будет реализована в одном из следующих шагов разработки. Инструкция для разработчика:
            {' '}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">docs/dev-plan/{stage.stepFile}</code>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          <p>
            Порядок работы в приложении: заполните исходные данные, выполните шаги этапа, пройдите проверки и зафиксируйте
            критерии завершения. Пока раздел не реализован, используйте описание этапа в методике:
            {' '}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">Методика/ОЭП</code>.
          </p>
          <Button asChild variant="outline">
            <Link to={`/projects/${project.id}`}>К обзору проекта</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
