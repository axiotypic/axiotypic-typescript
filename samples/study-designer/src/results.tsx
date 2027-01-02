import { SizeTable } from './comparison.tsx'
import type { StudyPlan } from './planner.ts'
import { describePlan, count, points, percent } from './summary.ts'

const power = '#00796f'
const assurance = '#6c50ba'
const muted = '#728291'
const contrast = '#b45c1a'

interface Point {
  x: number
  y: number
}
interface Series {
  label: string
  color: string
  data: Point[]
  fill?: boolean | Point[]
  dash?: boolean
}
interface PlotProps {
  title: string
  description: string
  axis: string
  series: Series[]
  limits?: number[]
  target?: number
  markers?: (Point & { color: string })[]
  shaded?: Point[][]
  whole?: boolean
  sizes?: number[]
}

export function Plot({
  title,
  description,
  axis,
  series,
  limits = [],
  target,
  markers = [],
  shaded = [],
  whole = false,
  sizes,
}: PlotProps) {
  const data = series.flatMap((line) => line.data)
  const first = whole ? 0 : Math.min(...data.map((p) => p.x), ...limits)
  const last = Math.max(...data.map((p) => p.x), ...limits, ...(sizes ?? []))
  const top = target === undefined ? Math.max(...data.map((p) => p.y)) * 1.04 : 1
  const x = (value: number) => (100 * (value - first)) / (last - first)
  const y = (value: number) => 100 * (1 - value / top)
  const coords = (line: Point[]) => line.map((p) => x(p.x) + ',' + y(p.y)).join(' ')
  function area(line: Point[], baseline?: boolean | Point[]) {
    if (Array.isArray(baseline)) return coords(line) + ' ' + coords(baseline.toReversed())
    const start = line[0]
    const end = line.at(-1)
    return start && end ? x(start.x) + ',100 ' + coords(line) + ' ' + x(end.x) + ',100' : ''
  }
  // Label the simulated sizes directly. Leave space for both endpoints when sizes cluster.
  const ticks =
    sizes?.filter((n, i) => {
      const previous = sizes[i - 1]
      return previous === undefined || n === last || (x(n) - x(previous) >= 16 && x(n) <= 84)
    }) ?? Array.from({ length: 5 }, (_, i) => first + ((last - first) * i) / 4)
  const axisLabel = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: whole || sizes ? 0 : Math.max(0, 1 - Math.floor(Math.log10((last - first) / 4))),
  })
  return (
    <section className="panel figure">
      <h2>{title}</h2>
      <p>{description}</p>
      <div className="legend">
        {series.map((line) => (
          <span key={line.label}>
            <i style={{ backgroundColor: line.color }} />
            {line.label}
          </span>
        ))}
        {target !== undefined && (
          <span>
            <i className="dashed" />
            Target {percent(target)}
          </span>
        )}
      </div>
      <div
        className={target === undefined ? 'plot density' : 'plot'}
        role="img"
        aria-label={title + '. ' + description}
      >
        {(target === undefined ? [0] : [0, 25, 50, 75, 100]).map((value) => (
          <div className="rule" key={value} style={{ bottom: value + '%' }}>
            {target !== undefined && <span>{value}%</span>}
          </div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {series.map((line) => (
            <g key={line.label}>
              {line.fill && <polygon points={area(line.data, line.fill)} fill={line.color} opacity=".23" />}
              <polyline
                points={coords(line.data)}
                fill="none"
                stroke={line.color}
                strokeWidth="2.5"
                strokeDasharray={line.dash ? '5 4' : undefined}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
          {shaded.map((line) => (
            <polygon key={line[0]?.x} points={area(line)} fill={power} opacity=".26" />
          ))}
          <g stroke="#475968" strokeWidth="1.5" strokeDasharray="5 4">
            {limits.map((value) => (
              <line key={value} x1={x(value)} y1="0" x2={x(value)} y2="100" vectorEffect="non-scaling-stroke" />
            ))}
            {target !== undefined && (
              <line x1="0" x2="100" y1={y(target)} y2={y(target)} vectorEffect="non-scaling-stroke" />
            )}
          </g>
        </svg>
        {markers.map((p) => (
          <i
            key={p.color + ':' + p.x}
            className="dot"
            style={{ left: x(p.x) + '%', top: y(p.y) + '%', background: p.color }}
          />
        ))}
        {ticks.map((n) => (
          <span className="tick" key={n} style={{ left: x(n) + '%' }}>
            {axisLabel.format(n)}
          </span>
        ))}
      </div>
      <div className="axis">{axis}</div>
    </section>
  )
}

export function Results({ plan }: { plan: StudyPlan }) {
  const { input, bySize, byGain, planned, sizes, cutoff, expected, plausible } = plan
  const { size, gain, target, standardDeviation } = input
  const positive = plausible.filter((p) => p.gain >= plan.matters)
  const found = positive.map((p) => ({ x: p.gain, y: p.found }))
  const { metrics, goals, notices, descriptions, headings, table, unit } = describePlan(plan)
  const chances: Series[] = [{ label: 'Power', color: power, data: bySize.map((p) => ({ x: p.size, y: p.power })) }]
  const markers = [{ x: size, y: planned.power, color: power }]
  if (plan.assurance !== null) {
    chances.push({
      label: 'Assurance',
      color: assurance,
      data: bySize.map((p) => ({ x: p.size, y: p.assurance ?? 0 })),
    })
    markers.push({ x: size, y: plan.assurance, color: assurance })
  }

  const limits = [cutoff]
  const shaded = [expected.filter((p) => p.x >= cutoff)]
  if (input.claim === 'GainOrLoss') {
    limits.push(-cutoff)
    shaded.push(expected.filter((p) => p.x <= -cutoff))
  }
  return (
    <>
      <div className="overview">
        <section className="panel headline" aria-label="Results" aria-live="polite">
          <h2>
            At {count(size)} {unit.toLowerCase()}
          </h2>
          <div className="metrics">
            {metrics.map((metric) => (
              <div key={metric.name}>
                <h3>{metric.name}</h3>
                <strong>{metric.value}</strong>
                <p>{metric.note}</p>
              </div>
            ))}
          </div>
          <div className="goals">
            {goals.map((goal) => (
              <div key={goal.name}>
                <span>{goal.name}</span>
                <strong>{goal.value}</strong>
              </div>
            ))}
            {sizes.assurance && (
              <div>
                <span>Assurance ceiling</span>
                <strong>{percent(sizes.assurance.ceiling)}</strong>
              </div>
            )}
          </div>
          {notices.map((notice) => (
            <p className="notice" key={notice}>
              {notice}
            </p>
          ))}
        </section>
        <Plot
          title="Chances by size"
          description={descriptions.chances}
          axis={unit}
          whole
          series={chances}
          target={target}
          limits={[size]}
          markers={markers}
        />
      </div>
      <div className="figures">
        {plan.narrow !== null && (
          <Plot
            title="Chance of a narrow interval"
            description={descriptions.precision}
            axis={unit}
            whole
            target={target}
            limits={[size]}
            series={[{ label: 'Narrow interval', color: contrast, data: plan.precisionCurve }]}
            markers={plan.precisionCurve
              .filter((p) => p.x === size || p.x === sizes.narrow?.size)
              .map(({ x, y }) => ({ x, y, color: contrast }))}
          />
        )}
        <Plot
          title="Estimates and cutoff"
          description={descriptions.estimates}
          axis="Estimated gain at the planned spread (points)"
          limits={limits}
          shaded={shaded}
          series={[
            { label: 'No gain', color: muted, data: plan.noGain, dash: true },
            { label: 'Expected gain', color: power, data: expected },
          ]}
        />
        {plan.assurance !== null && (
          <Plot
            title="Plausible gains"
            description={descriptions.plausible}
            axis="True gain (points)"
            limits={positive.length && positive.length < plausible.length ? [plan.matters] : []}
            series={[
              {
                label: plan.matters ? 'Below minimum' : 'Loss',
                color: muted,
                fill: true,
                data: plausible.filter((p) => p.gain <= plan.matters).map((p) => ({ x: p.gain, y: p.density })),
              },
              {
                label: 'Gain missed',
                color: contrast,
                fill: found,
                data: positive.map((p) => ({ x: p.gain, y: p.density })),
              },
              {
                label: 'Gain found',
                color: assurance,
                fill: true,
                data: found,
              },
            ]}
          />
        )}
        <Plot
          title="Power at different spreads"
          description={descriptions.sensitivity}
          axis="True gain (points)"
          target={target}
          limits={[gain]}
          markers={[{ x: gain, y: planned.power, color: power }]}
          series={[
            { label: '20% less', color: assurance, dash: true, data: byGain.map((p) => ({ x: p.gain, y: p.smaller })) },
            {
              label: 'Planned (' + points(standardDeviation) + ')',
              color: power,
              data: byGain.map((p) => ({ x: p.gain, y: p.planned })),
            },
            { label: '20% more', color: contrast, dash: true, data: byGain.map((p) => ({ x: p.gain, y: p.larger })) },
          ]}
        />
      </div>
      <SizeTable title="Compare sample sizes" headings={headings} rows={table} size={size} />
    </>
  )
}
