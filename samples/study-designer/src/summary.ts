import { claims, designs, units } from './inputs.ts'
import { searchLimit, type StudyPlan } from './planner.ts'
import { formula, meaning } from './regression.ts'

const formatter = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 })
const chance = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
export const count = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 17 })
export const points = (value: number) => formatter.format(value)
export function percent(value: number) {
  if (value > 0 && value < 0.0005) return '<0.1%'
  if (value >= 0.9995 && value < 1) return '>99.9%'
  return chance.format(value)
}

export function describePlan(plan: StudyPlan) {
  const { input, planned, sizes, assurance, bySize } = plan
  const { design, size, gain, gainStandardDeviation, standardDeviation, claim, level } = input
  const unit = design === 'Regression' ? 'People' : units[design]
  const sizeLabel = unit.toLowerCase()
  const target = input.target.toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 12 })
  const spreadLabel = design === 'Paired' ? 'Standard deviation of changes' : 'Score standard deviation'
  const assumptions = [
    ['Study design', design === 'Regression' ? 'From the causal graph' : designs[design]],
    ...(input.design === 'Regression'
      ? [
          ['Regression', formula(input.regression)],
          ['Meaning of the gain', meaning(input.regression)],
          ['Spread factor', count(input.regression.spread)],
        ]
      : []),
    [unit, count(size)],
    ['Expected gain', count(gain) + ' points'],
    [spreadLabel, count(standardDeviation) + ' points'],
    [
      'Plausible gains',
      gainStandardDeviation === null
        ? 'Fixed gain'
        : 'Normal, standard deviation ' + count(gainStandardDeviation) + ' points',
    ],
    ['Claim', claims[claim]],
    ['Significance level', String(level)],
    ['Target', target],
  ]
  const metrics = [
    {
      name: 'Power',
      value: percent(planned.power),
      note: `Chance of a significant result if the true gain is ${count(gain)} ${gain === 1 ? 'point' : 'points'}.`,
    },
    assurance === null
      ? { name: 'Smallest detectable gain', value: points(plan.smallestGain) + ' points', note: `At ${target} power.` }
      : {
          name: 'Assurance',
          value: percent(assurance),
          note: 'Chance of finding a real gain, averaged over plausible effects.',
        },
    {
      name: 'Exaggeration',
      value: planned.exaggeration.toFixed(2) + '×',
      note: 'Mean size of a significant estimate relative to the true gain.',
    },
  ]
  const goals: { name: string; value: string }[] = []
  const notices: string[] = []
  const beyondLimit: string[] = []
  for (const [name, search] of [
    ['power', sizes.power],
    ['assurance', sizes.assurance],
  ] as const) {
    if (!search) continue
    goals.push({
      name: `Size for ${target} ${name}`,
      value:
        search.size !== null
          ? count(search.size) + ' ' + sizeLabel
          : search.status === 'OutOfReach'
            ? 'Out of reach'
            : 'Over ' + count(searchLimit) + ' ' + sizeLabel,
    })
    if (search.status === 'OutOfReach') {
      notices.push(
        `No size reaches ${target} assurance. Only ${percent(search.ceiling)} of plausible effects are gains.`,
      )
    } else if (search.status === 'LargestSizeTooSmall') {
      beyondLimit.push(name)
    }
  }
  if (beyondLimit.length) {
    notices.push(
      `The search stopped at ${count(searchLimit)} ${sizeLabel}. A larger study could reach ${target} ${beyondLimit.join(' and ')}.`,
    )
  }

  const headings = [unit, 'Power', ...(assurance === null ? [] : ['Assurance'])]
  const step = Math.max(1, Math.floor(bySize.length / 10))
  const rows = bySize.filter((_, i) => i % step === 0 || i === bySize.length - 1)
  // Include exact calculations for the plan and both target sizes, even between points on the curve.
  for (const point of plan.highlights) {
    if (!rows.some((row) => row.size === point.size)) rows.push(point)
  }
  const table = rows
    .toSorted((a, b) => a.size - b.size)
    .map((row) => [count(row.size), percent(row.power)].concat(row.assurance === null ? [] : [percent(row.assurance)]))

  const cutoff = points(plan.cutoff)
  const descriptions = {
    chances:
      claim === 'GainOnly'
        ? 'A one-sided test counts only a significant gain.'
        : 'Power counts significant gains or losses.' +
          (assurance === null ? '' : ' Only a real gain counts for assurance.'),
    estimates:
      `At the planned spread, a gain must exceed ${cutoff} points` +
      (claim === 'GainOrLoss' ? ` or a loss must fall below −${cutoff} points` : '') +
      `. The standard error is ${points(planned.standardError)} points.`,
    plausible: `${percent(plan.shareBelowZero)} of plausible effects are losses. The shaded area for gains found is the assurance.`,
    sensitivity: `With 20% less spread, power is ${percent(plan.powerWithSmallerSpread)}. With 20% more, it is ${percent(plan.powerWithLargerSpread)}.`,
  }
  return { assumptions, metrics, goals, notices, headings, table, descriptions, unit, target }
}
