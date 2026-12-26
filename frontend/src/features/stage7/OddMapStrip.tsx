import { MAP_MODES, MAP_MODE_LABELS, formatWhole, mapModeColor } from './stage7'

interface StripCell {
  id?: number
  start_pos: number
  end_pos: number
  mode: string
  request_point?: number | null
  phase_code?: string
  section_code?: string | null
}

interface OddMapStripProps {
  cells: StripCell[]
  title?: string
}

/** Горизонтальная полоса карты ОЭП: ширина сегмента пропорциональна длине ячейки. */
export function OddMapStrip({ cells, title }: OddMapStripProps) {
  const start = cells.length > 0 ? cells[0].start_pos : 0
  const end = cells.length > 0 ? cells[cells.length - 1].end_pos : 0
  const total = end - start
  const usedModes = new Set(cells.map((cell) => cell.mode))
  const requestPoints = cells.filter(
    (cell) => cell.request_point !== null && cell.request_point !== undefined,
  )

  return (
    <div className="space-y-2" data-testid="odd-map-strip">
      {title ? <p className="text-sm font-medium">{title}</p> : null}
      <div className="relative">
        <div
          role="img"
          aria-label={`Карта ОЭП маршрута, ${cells.length} ячеек`}
          className="flex h-8 w-full overflow-hidden rounded-md border"
        >
          {cells.map((cell, index) => {
            const length = cell.end_pos - cell.start_pos
            const width = total > 0 ? (length / total) * 100 : 0
            return (
              <div
                key={cell.id ?? index}
                data-testid="odd-map-segment"
                data-mode={cell.mode}
                title={`${formatWhole(cell.start_pos)}–${formatWhole(cell.end_pos)}: ${
                  MAP_MODE_LABELS[cell.mode] ?? cell.mode
                }${cell.phase_code ? `, ${cell.phase_code}` : ''}`}
                style={{ width: `${width}%`, backgroundColor: mapModeColor(cell.mode) }}
              />
            )
          })}
        </div>
        {total > 0
          ? requestPoints.map((cell) => (
              <div
                key={`rp-${cell.id ?? cell.start_pos}`}
                data-testid="odd-map-request-point"
                title={`Точка запроса: ${formatWhole(cell.request_point)}`}
                className="absolute -top-1 h-3 w-0.5 bg-foreground"
                style={{
                  left: `${(((cell.request_point as number) - start) / total) * 100}%`,
                }}
              />
            ))
          : null}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{formatWhole(start)}</span>
        <span>{formatWhole(end)}</span>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Легенда режимов карты">
        {MAP_MODES.map((mode) => (
          <li
            key={mode}
            data-testid="odd-map-legend-item"
            className={usedModes.has(mode) ? 'flex items-center gap-1.5' : 'flex items-center gap-1.5 opacity-60'}
          >
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 rounded-sm border"
              style={{ backgroundColor: mapModeColor(mode) }}
            />
            {MAP_MODE_LABELS[mode]}
          </li>
        ))}
      </ul>
    </div>
  )
}
