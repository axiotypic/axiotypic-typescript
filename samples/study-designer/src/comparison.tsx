import { createColumnHelper, FlexRender, tableFeatures, useTable } from '@tanstack/react-table'
import type { Comparison } from './precision.ts'
import { Icon } from './icon.tsx'

interface Props {
  comparison: Comparison
  size: number
  unit: string
}

const count = new Intl.NumberFormat('en-US')
const points = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 })
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})

export function Chart({ comparison: { curve, rows }, size, unit }: Props) {
  const selected = rows.find((row) => row.size === size)
  const first = curve[0]
  const last = curve.at(-1)
  if (!first || !last || !selected) throw new Error('Missing values for the comparison.')

  // Round the vertical scale up to four equal steps.
  const scale = 10 ** Math.floor(Math.log10(first.standardError / 4))
  const step = Math.ceil(first.standardError / 4 / scale) * scale
  const x = (n: number) => (100 * (n - first.size)) / (last.size - first.size)
  const y = (error: number) => 100 * (1 - error / (4 * step))
  const line = curve.map((p) => `${x(p.size)},${y(p.standardError)}`).join(' ')
  const ticks = new Set([first.size, size, Math.round(size * 1.5), last.size])
  return (
    <section className="panel chart">
      <div className="heading">
        <h2>
          <Icon name="chart" />
          Standard error
        </h2>
        <div className="metric" aria-live="polite">
          <strong>{points.format(selected.standardError)}</strong> points
        </div>
      </div>
      <p>A smaller standard error means a more precise estimate.</p>
      <div
        className="plot"
        role="img"
        aria-label={`Standard error falls from ${points.format(first.standardError)} to ${points.format(last.standardError)} points as the size increases from ${first.size} to ${last.size}.`}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="rule" style={{ bottom: i * 25 + '%' }}>
            <span>{points.format(step * i)}</span>
          </div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="area" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".19" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
            </linearGradient>
          </defs>
          <polygon points={'0,100 ' + line + ' 100,100'} fill="url(#area)" />
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        </svg>
        <div className="marker" style={{ left: x(size) + '%', top: y(selected.standardError) + '%' }}>
          <span>
            {count.format(size)} <small>{unit.toLowerCase()}</small>
          </span>
        </div>
        {[...ticks].map((n) => (
          <span className="tick" key={n} style={{ left: x(n) + '%' }}>
            {count.format(n)}
          </span>
        ))}
      </div>
      <div className="axis">{unit}</div>
    </section>
  )
}

const features = tableFeatures({})
const column = createColumnHelper<typeof features, string[]>()

export function Sizes({ comparison, size, unit, twoGroups }: Props & { twoGroups: boolean }) {
  const headings = [unit, ...(twoGroups ? ['Total participants'] : []), 'Standard error (points)', 'Change in error']
  const rows = comparison.rows.map((row) => {
    const cells = [count.format(row.size)]
    if (twoGroups) cells.push(count.format(row.people))
    cells.push(points.format(row.standardError), row.change === 0 ? 'Planned' : percent.format(row.change))
    return cells
  })
  return <SizeTable title="Compare sample sizes" headings={headings} rows={rows} size={size} />
}

interface TableProps {
  title: string
  headings: string[]
  rows: string[][]
  size?: number
}

export function SizeTable({ title, headings, rows, size }: TableProps) {
  const columns = column.columns(
    headings.map((header, index) => column.accessor((row) => row[index], { id: header, header })),
  )
  const table = useTable({ features, columns, data: rows })
  return (
    <section className="panel sizes">
      <h2 id="comparison">
        <Icon name="table" />
        {title}
      </h2>
      <table aria-labelledby="comparison">
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th key={header.id} scope="col">
                  <FlexRender header={header} />
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              className={size !== undefined && row.original[0] === count.format(size) ? 'current' : undefined}
            >
              {row.getAllCells().map((cell) => (
                <td key={cell.id}>
                  <FlexRender cell={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
