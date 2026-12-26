import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export function MlCheckTab() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Проверка функций МО (шаг 9.8)</CardTitle>
        <CardDescription>
          Достаточность данных, независимость теста, качество по ячейке, согласование с монитором и сдвиг
          распределения.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Alert data-testid="ml-check-placeholder">
          <AlertTitle>Раздел 2.11 реализуется отдельной задачей разработки</AlertTitle>
          <AlertDescription>
            Проверка функций машинного обучения будет реализована вместе с разделом 2.11. Пока функции МО в
            проекте не зарегистрированы, критерий К5 считается выполненным.
          </AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  )
}
