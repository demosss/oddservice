import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Compass className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold leading-none tracking-tight">Страница не найдена</h1>
          <CardDescription>
            Запрошенный адрес не существует или был перемещён. Перейдите к списку проектов.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link to="/projects">К списку проектов</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
