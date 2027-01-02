import { designs, units } from './inputs.ts'
import { reportWriter } from './report.ts'
import type { SimulationState } from './simulation.ts'
import type { SimulationRequest } from './simulation-inputs.ts'
import { count, percent } from './summary.ts'

type Completed = SimulationState['finished'][number]
type Rate = Completed['claims']

const goals = [
  ['claims', 'Claim at the expected gain'],
  ['narrow', 'Narrow interval at the expected gain'],
  ['narrowClaims', 'Both at the expected gain'],
  ['falseClaims', 'Claim when the gain is zero'],
  ['success', 'True gain and claim across plausible gains'],
  ['uncertainNarrowClaims', 'Narrow interval and claim across plausible gains'],
] as const

// At the limit of 10,000 studies, one missing answer changes a rate by 0.01 percentage points.
const ratePercent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 })

function rateText({ lowest, highest }: Rate) {
  const low = ratePercent.format(lowest)
  return lowest === highest ? low : low + ' to ' + ratePercent.format(highest)
}

function cell(row: Completed, key: (typeof goals)[number][0] | 'withoutAnswer') {
  if (key === 'withoutAnswer') return count(row.withoutAnswer) + ' of ' + count(row.studies)
  const rate = row[key]
  return rate ? rateText(rate) + ' (' + percent(rate.lower) + ' to ' + percent(rate.upper) + ')' : ''
}

export function describeSimulation({ plan, sizes }: SimulationRequest, state: SimulationState) {
  const { finished, running, isStopped } = state
  const latest = finished.at(-1)
  const metrics = latest
    ? [
        ['Claims', rateText(latest.claims)],
        latest.success
          ? ['True gain and claim', rateText(latest.success)]
          : ['Narrow and claimed', rateText(latest.narrowClaims)],
        ['False claims', rateText(latest.falseClaims)],
        ['Narrow intervals', rateText(latest.narrow)],
      ]
    : []
  const uncertain = plan.gainStandardDeviation !== null
  const rows = goals.filter(([key]) => uncertain || (key !== 'success' && key !== 'uncertainNarrowClaims'))
  const labels = [units[plan.design], ...sizes.map(count)]
  const missing = finished.some((row) => row.withoutAnswer > 0)
  const note =
    'Parentheses show 95% Wilson intervals for the simulated rates.' +
    (missing
      ? ' A study without an answer stays in the total. The range shows what is possible if none or all of the missing answers meet the goal. The chart uses the midpoint.'
      : '')
  return {
    latest,
    metrics,
    labels,
    note,
    rows: [...rows, ['withoutAnswer', 'Studies without an answer'] as const].map(([key, label]) => {
      const cells = sizes.map((size) => {
        const row = finished.find((item) => item.size === size)
        if (row) return cell(row, key)
        if (size === running) return 'Running'
        return isStopped ? 'Not run' : 'Waiting'
      })
      cells.unshift(label)
      return cells
    }),
  }
}

export function simulationReport(request: SimulationRequest, state: SimulationState) {
  const { plan, target } = request
  const { heading, paragraph, addTable, finish } = reportWriter()
  const { labels, rows, note } = describeSimulation(request, state)
  heading(1, 'Bayesian study plan')
  addTable(
    ['Assumption', 'Value'],
    [
      ['Study design', designs[plan.design]],
      ['Expected gain', count(plan.gain) + ' points'],
      [
        'Standard deviation of plausible gains',
        plan.gainStandardDeviation === null ? 'Fixed gain' : count(plan.gainStandardDeviation) + ' points',
      ],
      [
        plan.design === 'Paired' ? 'Standard deviation of changes' : 'Score standard deviation',
        count(plan.standardDeviation) + ' points',
      ],
      [
        'Prior for the gain',
        'Normal with mean ' +
          count(plan.priorMean) +
          ' and standard deviation ' +
          count(plan.priorStandardDeviation) +
          ' points',
      ],
      ['Claim a gain', 'Posterior probability of a positive gain above ' + count(plan.claimAbove)],
      ['Narrow interval', '95% interval at most ' + count(plan.narrowWidth) + ' points wide'],
      ['Target', percent(target)],
      ['Studies per assumption', count(plan.studies)],
      ['Seed', String(plan.seed)],
    ],
  )
  heading(2, 'Results by size')
  if (state.isStopped) paragraph('Stopped early. Only completed sizes have results.')
  paragraph(note)
  addTable(labels, rows)
  return finish()
}

export function simulationCode({ plan, sizes }: SimulationRequest) {
  return `import { runStudy, type Replicate } from './src/bayesian/fit.ts'
import { summarizeSize } from './src/bayesian/rates.ts'

const input = ${JSON.stringify(plan, null, 2)} as const

for (const size of ${JSON.stringify(sizes)}) {
  const run = (assumption: Replicate['assumption']) =>
    Array.from({ length: input.studies }, (_, index) =>
      runStudy({ input, size, index, assumption }))
  const result = summarizeSize(size, input, {
    zero: run('zero'),
    fixed: run('fixed'),
    uncertain: input.gainStandardDeviation === null ? null : run('uncertain'),
  })
  console.log(JSON.stringify(result))
}`
}
