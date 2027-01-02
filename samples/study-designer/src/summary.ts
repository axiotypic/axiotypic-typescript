import { claims, designs, units } from './inputs.ts'
import { searchLimit, type StudyPlan } from './planner.ts'
import { formula, meaning } from './regression.ts'

const formatter = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 })
const chance = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
const precise = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 17 })
export const count = (value: number) => precise.format(value)
export const points = (value: number) => formatter.format(value)
export function percent(value: number) {
  if (value > 0 && value < 0.0005) return '<0.1%'
  if (value >= 0.9995 && value < 1) return '>99.9%'
  return chance.format(value)
}

export function describePlan(plan: StudyPlan) {
  const { input, planned, sizes, assurance, bySize, matters, width, narrow } = plan
  const { design, size, gain, gainStandardDeviation, standardDeviation, claim, level } = input
  const unit = units[design]
  const sizeLabel = unit.toLowerCase()
  const target = input.target.toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 12 })
  const spreadLabel = design === 'Paired' ? 'Standard deviation of changes' : 'Score standard deviation'
  const minimum = count(matters) + (matters === 1 ? ' point' : ' points')
  const meaningful = matters > 0 ? `gains of at least ${minimum}` : 'gains'
  const confidence = (1 - level).toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 10 })
  const maximum = width === null ? '' : count(width) + (width === 1 ? ' point' : ' points')
  const interval = `a ${confidence} confidence interval at most ${maximum} wide`
  const assumptions = [
    ['Study design', designs[design]],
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
  if (assurance !== null) assumptions.push(['Smallest gain that matters', matters ? minimum : 'Every gain counts.'])
  if (width !== null) assumptions.push(['Maximum width of the ' + confidence + ' confidence interval', maximum])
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
          note: matters
            ? `Chance of finding a true gain of at least ${minimum}.`
            : 'Chance of finding a real gain, averaged over plausible effects.',
        },
    {
      name: 'Exaggeration',
      value: planned.exaggeration.toFixed(2) + '×',
      note: 'Mean size of a significant estimate relative to the true gain.',
    },
  ]
  if (narrow !== null) {
    metrics.push(
      { name: 'Narrow interval', value: percent(narrow), note: `Chance of ${interval}.` },
      {
        name: 'Wrong direction',
        value: percent(planned.wrongSignRate),
        note: 'Share of significant results that indicate a loss if the expected gain is true.',
      },
    )
  }
  const goals: { name: string; value: string }[] = []
  const notices: string[] = []
  const beyondLimit: string[] = []
  for (const [name, search] of [
    ['power', sizes.power],
    ['assurance', sizes.assurance],
    ['chance of a narrow interval', sizes.narrow],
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
        `No size reaches ${target} assurance. Only ${percent(search.ceiling)} of plausible effects are ${meaningful}.`,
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

  const headings = [
    unit,
    'Power',
    ...(assurance === null ? [] : ['Assurance']),
    ...(width === null ? [] : ['Narrow interval']),
  ]
  const step = Math.max(1, Math.floor(bySize.length / 10))
  const rows = bySize.filter((_, i) => i % step === 0 || i === bySize.length - 1)
  // Include exact calculations for the plan and all target sizes, even between points on the curve.
  for (const point of plan.highlights) {
    if (!rows.some((row) => row.size === point.size)) rows.push(point)
  }
  const table = rows
    .toSorted((a, b) => a.size - b.size)
    .map((row) => {
      const cells = [count(row.size), percent(row.power)]
      if (row.assurance !== null) cells.push(percent(row.assurance))
      if (row.narrow !== null) cells.push(percent(row.narrow))
      return cells
    })

  const cutoff = points(plan.cutoff)
  const descriptions = {
    chances:
      (claim === 'GainOnly'
        ? 'A one-sided test counts only a significant gain.'
        : 'A two-sided test counts significant gains or losses for power.') +
      (assurance === null
        ? ''
        : ` For assurance, the test must find a significant gain and the true gain must ${matters ? 'be at least ' + minimum : 'be positive'}.`),
    precision:
      width === null ? '' : `The chance of ${interval} depends on size and spread. The true gain does not affect it.`,
    ceiling: matters ? `Chance of a true gain of at least ${minimum}.` : 'Chance of a true gain.',
    estimates:
      `At the planned spread, a gain must exceed ${cutoff} points` +
      (claim === 'GainOrLoss' ? ` or a loss must fall below −${cutoff} points` : '') +
      `. The standard error is ${points(planned.standardError)} points.`,
    plausible: `${percent(plan.shareTooSmall)} of plausible effects ${matters ? 'fall below ' + minimum : 'are losses'}. The shaded area for gains found is the assurance.`,
    sensitivity: `With 20% less spread, power is ${percent(plan.powerWithSmallerSpread)}. With 20% more, it is ${percent(plan.powerWithLargerSpread)}.`,
  }
  return { assumptions, metrics, goals, notices, headings, table, descriptions, unit, target }
}
