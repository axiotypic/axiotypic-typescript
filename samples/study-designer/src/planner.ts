import {
  type AlternativeHypothesis,
  NoncentralStudentTDistribution,
  NormalDistribution,
  type PlannedSize,
  PlannedTTest,
  type PlannedTTestResult,
  StudentTDistribution,
} from '@axiotypic/statistics'
import { coefficientStatistic } from './coefficient-statistic.ts'
import { defaults, problems, smallestSize, type StudyInputs } from './inputs.ts'
import { intervalCurve, intervalPrecision } from './interval.ts'
import { regressionTest } from './regression.ts'

export const factories = { TwoSample: 'twoSample', OneSample: 'oneSample', Paired: 'paired' } as const
export const searchLimit = 1_000_000

// Keep the worker message to plain data. Distribution instances cannot cross the worker boundary.
function describe({
  status,
  size,
  ceiling,
  probability,
}: Pick<PlannedSize, 'status' | 'size' | 'ceiling' | 'probability'>) {
  return { status, size, ceiling, probability }
}

interface Chances {
  size: number
  power: number
  assurance: number | null
  narrow: number | null
}

export interface Search {
  key: string
  power: ReturnType<typeof describe>
  assurance: ReturnType<typeof describe> | null
  narrow: ReturnType<typeof describe> | null
}

export interface SavedWork {
  sizes: Search
  bySize: Chances[]
}

function grid(first: number, last: number, count: number) {
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? last : first + ((last - first) * i) / (count - 1)))
}

// Keep the axes stable across small edits, as in Study Designer's NiceNumber.
function roundUp(value: number) {
  const scale = 10 ** Math.floor(Math.log10(value))
  const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8].find((x) => x * scale >= value * (1 - 1e-9))
  return (step ?? 10) * scale
}

function largestShown(size: number, sizes: Search) {
  let largest = size
  for (const needed of [sizes.power.size, sizes.assurance?.size, sizes.narrow?.size]) {
    if (needed && needed <= 10 * largest) largest = Math.max(needed, largest)
  }
  return roundUp(Math.max(10, 1.35 * largest))
}

function regressionCurve(degrees: number, effect: number) {
  const statistic = coefficientStatistic(degrees)
  const logDensity = (value: number) => statistic.logDensity(value, effect)
  return { density: (value: number) => Math.exp(logDensity(value)), logDensity }
}

// Scale each estimate to the planned spread. The area beyond the cutoff then gives the rejection probability.
function estimates(
  { degreesOfFreedom, standardError }: PlannedTTestResult,
  gain: number,
  cutoff: number,
  spread: number | null,
) {
  const statistic =
    spread === null || gain === 0
      ? new NoncentralStudentTDistribution(degreesOfFreedom, gain / standardError)
      : regressionCurve(degreesOfFreedom, gain / spread)
  // Each unit on the t axis spans one standard error in points. Keep the area unchanged.
  const density = (x: number) => statistic.density(x / standardError) / standardError
  // Between the two peaks both densities can round to zero for large studies.
  // Compare their logarithms while locating the peak, then plot the densities.
  const logDensity = (x: number) => statistic.logDensity(x / standardError)
  let low = 0
  let high = spread === null ? gain : 2 * gain
  for (let i = 0; i < 40; i++) {
    const third = (high - low) / 3
    if (logDensity(low + third) < logDensity(high - third)) low += third
    else high -= third
  }
  const peak = (low + high) / 2
  const floor = 0.001 * density(peak)
  function end(direction: number) {
    let near = 0
    let far = standardError
    const visible = (d: number) => density(peak + direction * d) > floor
    while (visible(far)) {
      near = far
      far *= 2
    }
    for (let i = 0; i < 20; i++) {
      const middle = (near + far) / 2
      if (visible(middle)) near = middle
      else far = middle
    }
    return peak + direction * far
  }
  const first = end(-1)
  const last = end(1)
  const values = grid(first, last, 361)
  for (const x of [-cutoff, cutoff]) if (x > first && x < last) values.push(x)
  return values.toSorted((a, b) => a - b).map((x) => ({ x, y: density(x) }))
}

function plausibleGains(
  size: number,
  test: Pick<PlannedTTest, 'getPower'>,
  beliefs: NormalDistribution,
  powerRange: number,
  matters: number,
) {
  const reach = 3.4 * beliefs.standardDeviation
  const values = grid(beliefs.mean - reach, beliefs.mean + reach, 121)
  if (Math.abs(beliefs.mean - matters) <= reach) {
    // Include both sides of the step where gains start to count.
    values.push(matters, matters + Number.EPSILON * Math.max(matters, Math.min(reach, powerRange)))
    // Power can rise almost to one before the next point on a wide range of plausible gains.
    if (matters < powerRange && powerRange < reach) values.push(...grid(matters, powerRange, 61))
  }
  return [...new Set(values)]
    .toSorted((a, b) => a - b)
    .map((gain) => {
      const density = beliefs.density(gain)
      return { gain, density, found: gain <= matters ? 0 : density * test.getPower(size, gain) }
    })
}

export function planStudy(input: StudyInputs, saved?: SavedWork) {
  if (input.design === 'Regression' && (!input.regression || input.analysis !== 'PValue'))
    throw new RangeError('Choose a regression from the graph and use a p-value test.')
  if (Object.values(problems(input)).some(Boolean)) throw new RangeError('Check the study inputs.')
  const { design, size, standardDeviation, gain, gainStandardDeviation, claim, level, target } = input
  const regression = input.design === 'Regression' ? input.regression : null
  // The planner measures improvement as a positive gain even when a lower score is better.
  function create(deviation: number, direction: AlternativeHypothesis, alpha: number) {
    if (input.design === 'Regression') {
      const { spread, adjusted } = input.regression
      return regressionTest(deviation * spread, adjusted.length, direction, alpha)
    }
    return PlannedTTest[factories[input.design]](deviation, direction, alpha)
  }
  const both = claim === 'GainOrLoss'
  const alternative = both ? 'TwoSided' : 'Greater'
  const test = create(standardDeviation, alternative, level)
  // A significant loss counts for two-sided power. Only a true gain and a significant gain count for assurance.
  const gainLevel = both ? level / 2 : level
  const success = both ? create(standardDeviation, 'Greater', gainLevel) : test
  const beliefs = gainStandardDeviation === null ? null : new NormalDistribution(gain, gainStandardDeviation)
  const matters = beliefs ? (input.gainThatMatters ?? 0) : 0
  const width = both ? (input.narrowWidth ?? Number(defaults.narrowWidth)) : null
  const precision =
    width === null
      ? null
      : intervalPrecision(
          input.design === 'Regression' ? { adjusted: input.regression.adjusted.length } : input.design,
          standardDeviation * (regression?.spread ?? 1),
          level,
          width,
        )
  const assuranceAt = (n: number) => (beliefs ? success.getProbabilityOfSuccess(n, beliefs, matters) : null)

  const key = JSON.stringify([
    design,
    regression,
    standardDeviation,
    gain,
    gainStandardDeviation,
    claim,
    level,
    target,
    matters,
    width,
  ])
  const known = saved?.sizes.key === key ? saved : undefined
  const sizes = known?.sizes ?? {
    key,
    power: describe(test.findSize(target, gain, searchLimit)),
    assurance: beliefs ? describe(success.findSize(target, beliefs, searchLimit, matters)) : null,
    narrow: precision?.findSize(target, searchLimit) ?? null,
  }
  const largest = largestShown(size, sizes)
  const first = smallestSize(input)
  function chances(n: number) {
    return {
      size: n,
      power: test.getPower(n, gain),
      assurance: assuranceAt(n),
      narrow: precision?.probabilityAt(n) ?? null,
    }
  }
  // More samples near the small sizes, where the curves bend most.
  const bySize =
    known?.bySize.at(-1)?.size === largest
      ? known.bySize
      : Array.from(
          new Set(grid(0, 1, 80).map((share) => first + Math.round((largest - first) * share ** 1.7))),
          chances,
        )

  const planned = test.getResult(size, gain)
  const assurance = bySize.find((p) => p.size === size)?.assurance ?? assuranceAt(size)
  const narrow = precision?.probabilityAt(size) ?? null
  const highlights = [{ size, power: planned.power, assurance, narrow }]
  for (const n of [sizes.power.size, sizes.assurance?.size, sizes.narrow?.size]) {
    if (!n || highlights.some((p) => p.size === n)) continue
    highlights.push(bySize.find((p) => p.size === n) ?? chances(n))
  }
  const precisionCurve = precision
    ? intervalCurve(precision.probabilityAt, [
        ...bySize,
        ...highlights.filter((p) => p.size <= largest || p.size === sizes.narrow?.size),
      ])
    : []
  const spread = regression ? standardDeviation * regression.spread : null
  const cutoff = planned.standardError * new StudentTDistribution(planned.degreesOfFreedom).upperQuantile(gainLevel)
  const smaller = create(standardDeviation * 0.8, alternative, level)
  const larger = create(standardDeviation * 1.2, alternative, level)
  const powerRange = 1.5 * larger.findEffect(size, 0.95)
  const largestGain = roundUp(Math.max(1.4 * gain, powerRange))
  const byGain = grid(0, largestGain, 61).map((x) => ({
    gain: x,
    smaller: smaller.getPower(size, x),
    planned: test.getPower(size, x),
    larger: larger.getPower(size, x),
  }))

  return {
    input,
    planned,
    sizes,
    cutoff,
    bySize,
    byGain,
    highlights,
    assurance,
    matters,
    width,
    narrow,
    precisionCurve,
    shareTooSmall: beliefs?.cumulativeProbability(matters) ?? 0,
    smallestGain: test.findEffect(size, target),
    powerWithSmallerSpread: smaller.getPower(size, gain),
    powerWithLargerSpread: larger.getPower(size, gain),
    plausible: beliefs ? plausibleGains(size, success, beliefs, powerRange, matters) : [],
    noGain: estimates(planned, 0, cutoff, spread),
    expected: estimates(planned, gain, cutoff, spread),
  }
}

export type StudyPlan = ReturnType<typeof planStudy>
