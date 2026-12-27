import type { DatasetMatrixField, DatasetRequirement } from './types'

function buildDatasetMatrix(requirements: DatasetRequirement[]) {
  const classes = [...new Set(requirements.map((row) => row.object_class_code))]
  const rows = [...new Map(requirements.map((row) => [row.situation_code, row.situation_code])).values()]
  return { classes, rows }
}

export function DatasetMatrix({
  requirements,
  field,
}: {
  requirements: DatasetRequirement[]
  field: DatasetMatrixField
}) {
  const { classes, rows } = buildDatasetMatrix(requirements)
  const valueByCell = new Map(
    requirements.map((row) => [`${row.situation_code}:${row.object_class_code}`, row[field]]),
  )
  const totals = new Map(
    classes.map((objectClass) => [
      objectClass,
      requirements
        .filter((row) => row.object_class_code === objectClass)
        .reduce((sum, row) => sum + row[field], 0),
    ]),
  )
  if (requirements.length === 0) {
    return <p className="text-sm text-muted-foreground">Расчёт ещё не выполнен.</p>
  }
  return (
    <div className="overflow-auto rounded-lg border" style={{ maxHeight: '65vh' }}>
      <table className="w-full min-w-[1300px] text-sm" data-testid={`dataset-matrix-${field}`}>
        <thead className="sticky top-0 z-10 bg-muted text-left text-xs">
          <tr>
            <th className="bg-muted px-3 py-2 font-medium">Код ситуации</th>
            {classes.map((code) => <th key={code} className="bg-muted px-3 py-2 font-medium">{code}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((situation) => (
            <tr key={situation} className="border-t">
              <th scope="row" className="sticky left-0 bg-background px-3 py-2 text-left font-mono text-xs font-medium">{situation}</th>
              {classes.map((objectClass) => (
                <td key={objectClass} className="px-3 py-2 text-center">
                  {valueByCell.get(`${situation}:${objectClass}`) ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot className="sticky bottom-0 bg-muted font-semibold">
          <tr className="border-t" data-testid={`dataset-matrix-total-${field}`}>
            <th scope="row" className="sticky left-0 bg-muted px-3 py-2 text-left">Итого по всем ситуациям</th>
            {classes.map((objectClass) => (
              <td key={objectClass} className="px-3 py-2 text-center" data-testid={`dataset-total-${field}-${objectClass}`}>
                {totals.get(objectClass)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
