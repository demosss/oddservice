import { Link } from 'react-router-dom'
import { ListTree } from 'lucide-react'

import { useProject } from '@/components/layout/ProjectLayout'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export function ClassificationPlaceholderPage() {
  const project = useProject()

  return (
    <div className="space-y-6">
      <PageHeader
        title="Классификация параметров"
        description="Единый язык описания условий эксплуатации: дерево параметров, паспорта, расчётные модели и версии."
      >
        <Badge variant="muted">Не создана</Badge>
      </PageHeader>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ListTree className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">Создание и наполнение классификации</CardTitle>
          </div>
          <CardDescription>
            Раздел находится в разработке. Инструкция для разработчика:
            {' '}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">docs/dev-plan/step-05-classification-editor.md</code>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          <ul className="list-disc space-y-1 pl-5">
            <li>Создание классификации: пустая, из шаблона выбранного вида транспорта, импорт из JSON или копия существующей.</li>
            <li>Дерево и таблица параметров, паспорт параметра, расчётные модели, семантические версии и журнал изменений.</li>
            <li>Пополнение классификации по мере прохождения нормативного, динамического, технического и риск-ориентированного критериев.</li>
          </ul>
          <Button asChild variant="outline">
            <Link to={`/projects/${project.id}`}>К обзору проекта</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
