import { Fragment } from 'react'
import { Link } from 'react-router-dom'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn, formatDateTime } from '@/lib/utils'
import type { Stage8CheckReport } from '@/types'

import { formatKappa, groupViolations } from './stage8'

interface CheckReportTableProps {
  report: Stage8CheckReport
  projectId: number
  canEdit: boolean
  onFixStatement?: (code: string) => void
}

const HEADERS = [
  '№',
  'Группа проверки',
  'Объём',
  'Нарушение',
  'Вид ошибки',
  'Решение',
  'Этап возврата',
  'Новая версия',
]

export function CheckReportTable({
  report,
  projectId,
  canEdit,
  onFixStatement,
}: CheckReportTableProps) {
  const { summary } = report
  const groups = groupViolations(report.results, summary.groups)
  const summaryByGroup = new Map(summary.groups.map((item) => [item.group, item]))
  const kappaFull = summary.kappa_spec !== null && summary.kappa_spec >= 1

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant={report.passed ? 'default' : 'destructive'}
          data-testid="checks-status"
        >
          {report.passed ? 'Пройдено' : 'Есть ошибки'}
        </Badge>
        <Badge variant={kappaFull ? 'secondary' : 'destructive'} data-testid="checks-kappa">
          κ_spec = {formatKappa(summary.kappa_spec)}
          {summary.kappa_required > 0
            ? ` (${summary.kappa_covered} из ${summary.kappa_required})`
            : ''}
        </Badge>
        <Badge variant="outline">Нарушений: {summary.open_count}</Badge>
        {summary.fixed_count > 0 ? (
          <Badge variant="outline">Исправлено: {summary.fixed_count}</Badge>
        ) : null}
        <span className="text-sm text-muted-foreground">
          Версия спецификации {summary.specification_version}, онтологии {summary.ontology_version},
          проверено {formatDateTime(report.run_at)}
        </span>
      </div>

      {!report.is_current ? (
        <Alert>
          <AlertTitle>Отчёт устарел</AlertTitle>
          <AlertDescription>
            После последней проверки спецификация изменилась. Повторите автоматические проверки.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[1100px] text-sm" aria-label="Отчёт автоматических проверок">
          <thead className="bg-muted/50 text-left">
            <tr>
              {HEADERS.map((title) => (
                <th key={title} className="px-3 py-2 font-medium">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => {
              const info = summaryByGroup.get(group.group)
              const open = group.items.filter((item) => item.status === 'open').length
              return (
                <Fragment key={group.group}>
                  <tr className="border-t bg-muted/30" data-testid={`group-${group.group}`}>
                    <th colSpan={HEADERS.length} scope="colgroup" className="px-3 py-2 text-left">
                      <span className="font-medium">{group.label}</span>
                      <span className="ml-3 text-xs font-normal text-muted-foreground">
                        объём: {info ? info.scope : '–'}; нарушений: {open}
                      </span>
                      {open === 0 ? (
                        <Badge variant="secondary" className="ml-3">
                          Пройдено
                        </Badge>
                      ) : null}
                    </th>
                  </tr>
                  {group.items.map((item) => (
                    <tr
                      key={`${item.number}-${item.object}-${item.error_kind}`}
                      className={cn('border-t align-top', item.status === 'fixed' && 'text-muted-foreground')}
                      data-testid={`violation-${item.number}`}
                    >
                      <td className="px-3 py-2">{item.number}</td>
                      <td className="px-3 py-2">{item.group_label}</td>
                      <td className="px-3 py-2">{item.scope}</td>
                      <td className="px-3 py-2">
                        <p className="font-medium">{item.object}</p>
                        <p>{item.violation}</p>
                      </td>
                      <td className="px-3 py-2">{item.error_kind_label}</td>
                      <td className="px-3 py-2">{item.decision}</td>
                      <td className="px-3 py-2">
                        {item.return_stage !== null ? (
                          <Link
                            to={`/projects/${projectId}/stages/${item.return_stage}`}
                            className="font-medium text-primary underline"
                          >
                            Перейти на этап {item.return_stage}
                          </Link>
                        ) : item.status === 'open' && canEdit && item.statement_codes.length > 0 ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onFixStatement?.(item.statement_codes[0])}
                          >
                            Исправить в спецификации
                          </Button>
                        ) : (
                          <span>Шаг 8.2</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {item.status === 'fixed' ? (
                          <span>
                            {item.new_version ?? '–'} <Badge variant="outline">Исправлено</Badge>
                          </span>
                        ) : (
                          '–'
                        )}
                      </td>
                    </tr>
                  ))}
                  {group.items.length === 0 ? (
                    <tr className="border-t text-muted-foreground">
                      <td colSpan={HEADERS.length} className="px-3 py-2">
                        Нарушений нет.
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>

      {summary.kappa_pairs.some((item) => item.missing.length > 0) ? (
        <Alert variant="destructive">
          <AlertTitle>Значимые параметры без ограничения</AlertTitle>
          <AlertDescription>
            <ul className="list-inside list-disc space-y-0.5">
              {summary.kappa_pairs
                .filter((item) => item.missing.length > 0)
                .map((item) => (
                  <li key={item.pair}>
                    {item.pair}: {item.missing.join(', ')}
                  </li>
                ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {summary.warnings.length > 0 ? (
        <Alert>
          <AlertTitle>Замечания без нарушений</AlertTitle>
          <AlertDescription>
            <ul className="list-inside list-disc space-y-0.5">
              {summary.warnings.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
