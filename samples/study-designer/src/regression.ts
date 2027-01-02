import { type AlternativeHypothesis, type ContinuousDistribution, StudentTDistribution } from '@axiotypic/statistics'
import { coefficientStatistic, quadrature } from './coefficient-statistic.ts'

const coarse = quadrature(12)
const fine = quadrature(24)

// With few people and a strict significance level, the rise in power can be steep
// even within one interval. Split it until the two estimates agree.
function integrate(f: (x: number) => number, start: number, end: number, depth = 0): number {
  function estimate(rule: typeof fine) {
    let sum = 0
    for (const { point, weight } of rule) sum += weight * f(start + (end - start) * point)
    return (end - start) * sum
  }
  const value = estimate(fine)
  if (depth >= 16 || Math.abs(value - estimate(coarse)) < 1e-11) return value
  const middle = (start + end) / 2
  return integrate(f, start, middle, depth + 1) + integrate(f, middle, end, depth + 1)
}

/** A graph describes the coefficient for one standard deviation more of the cause. */
export interface RegressionDesign {
  cause: string
  outcome: string
  adjusted: readonly string[]
  /** Ratio of the remaining outcome and cause spreads after adjustment, in standardized units. */
  spread: number
  lowersOutcome?: boolean
}

// Keep single letters, initials and names such as "IQ" or "T2" intact.
function inSentence(name: string) {
  return name.replace(/^\p{Lu}(?=[^\p{Lu}\p{Nd} ])/u, (letter) => letter.toLowerCase())
}

export function formula({ cause, outcome, adjusted }: RegressionDesign) {
  return inSentence(outcome) + ' ~ ' + [cause, ...adjusted].map(inSentence).join(' + ')
}

export function meaning({ cause, outcome, adjusted, lowersOutcome }: RegressionDesign) {
  const direction = lowersOutcome ? 'decrease' : 'increase'
  const change = `The gain is the ${direction} in ${inSentence(outcome)} for one standard deviation more ${inSentence(cause)}`
  const others = new Intl.ListFormat('en-US').format(adjusted.map(inSentence))
  return change + (others ? ' among people with the same ' + others : '') + '.'
}

export function minimumSize(adjusted: number) {
  return adjusted + 4
}

/** Use the same units for the spread and effect. The graph uses standard deviations, the planner uses points. */
export function regressionTest(spread: number, adjusted: number, alternative: AlternativeHypothesis, level: number) {
  if (!Number.isFinite(spread) || spread <= 0)
    throw new RangeError('The regression spread must be positive and finite.')
  if (!Number.isInteger(adjusted) || adjusted < 0) throw new RangeError('Invalid number of adjustment variables.')
  if (!(level >= 1e-12 && level < 0.5)) throw new RangeError('The level must be at least 1e-12 and below 0.5.')
  if (alternative !== 'Greater' && alternative !== 'Less' && alternative !== 'TwoSided')
    throw new RangeError('Invalid alternative hypothesis.')
  const first = minimumSize(adjusted)
  const direction = alternative === 'Less' ? -1 : 1
  const both = alternative === 'TwoSided'
  // The planner asks about many gains at the same size. Retain only the last distribution.
  let last: ReturnType<typeof create> | undefined
  function create(size: number) {
    if (!Number.isSafeInteger(size) || size < first) throw new RangeError('Too few people for this regression.')
    const degreesOfFreedom = size - adjusted - 2
    const limit = new StudentTDistribution(degreesOfFreedom).upperQuantile(both ? level / 2 : level)
    const statistic = coefficientStatistic(degreesOfFreedom)
    const standardError = spread / Math.sqrt(degreesOfFreedom - 1)
    function power(effect: number) {
      const shift = (direction * effect) / spread
      return statistic.above(limit, shift) + (both ? statistic.above(limit, -shift) : 0)
    }
    return { size, degreesOfFreedom, standardError, limit, statistic, power }
  }

  function at(size: number) {
    if (last?.size !== size) last = create(size)
    return last
  }

  function getPower(size: number, effect: number) {
    if (!Number.isFinite(effect)) throw new RangeError('The effect must be finite.')
    return at(size).power(effect)
  }

  function getResult(size: number, effect: number) {
    const { degreesOfFreedom, standardError, statistic, limit } = at(size)
    const shift = (direction * effect) / spread
    const power = getPower(size, effect)
    const wrong = both ? statistic.above(limit, -Math.abs(shift)) : shift < 0 ? power : 0
    const estimates = statistic.partialMean(limit, shift) + (both ? statistic.partialMean(limit, -shift) : 0)
    return {
      test: 'Test of a regression coefficient',
      size,
      effect,
      standardError,
      degreesOfFreedom,
      alternative,
      level,
      power,
      wrongSignRate: effect === 0 ? NaN : wrong / power,
      exaggeration: effect === 0 ? NaN : estimates / power / Math.abs(shift),
    }
  }

  function findEffect(size: number, target: number) {
    if (!(target > level && target < 1)) throw new RangeError('Invalid target.')
    const { standardError, power } = at(size)
    let low = 0
    let high = standardError
    if (high === 0) throw new RangeError('The standard error is too small to represent.')
    while (power(direction * high) < target) {
      high *= 2
      if (!Number.isFinite(high)) throw new RangeError('The detectable effect is too large to represent.')
    }
    for (let i = 0; i < 54; i++) {
      const middle = low + (high - low) / 2
      if (power(direction * middle) < target) low = middle
      else high = middle
    }
    return direction * high
  }

  function getProbabilityOfSuccess(size: number, effects: ContinuousDistribution) {
    if (both) throw new RangeError('Use a one-sided test at half the level for assurance.')
    const { standardError, limit, power } = at(size)
    const beyond = (x: number) => (direction > 0 ? effects.upperProbability(x) : effects.cumulativeProbability(-x))
    const ceiling = beyond(0)
    if (!ceiling) return 0
    // Near either end the quantile can change rapidly. Integrate each half of the
    // probability range from its outside edge using p = x⁴ / 2 and dp = 2x³ dx.
    // Split at the rise in power too, which can be narrow for a large study.
    const cuts = [6, 0, -6].map((offset) => beyond(Math.max(0, limit + offset) * standardError) / ceiling)
    function half(upper: boolean) {
      const points = upper ? cuts : cuts.map((p) => 1 - p).toReversed()
      function weightedPower(x: number) {
        const share = x ** 4 / 2
        const p = ceiling * (upper ? share : 1 - share)
        const effect = direction > 0 ? effects.upperQuantile(p) : effects.quantile(p)
        return 2 * x ** 3 * power(effect)
      }
      let start = 0
      let sum = 0
      for (const bound of [...points, 0.5]) {
        const end = Math.min(1, 2 * bound) ** 0.25
        if (end > start) sum += integrate(weightedPower, start, end)
        start = end
      }
      return sum
    }
    return ceiling * Math.min(1, half(true) + half(false))
  }

  function findSize(target: number, effect: number | ContinuousDistribution, limit: number) {
    if (!Number.isSafeInteger(limit) || limit < first)
      throw new RangeError('The search limit is below the minimum size.')
    if (!(target > (typeof effect === 'number' ? level : 0) && target < 1)) throw new RangeError('Invalid target.')
    if (typeof effect === 'number') {
      const reachable = alternative === 'Greater' ? effect > 0 : alternative === 'Less' ? effect < 0 : effect !== 0
      return search(first, limit, target, reachable ? 1 : level, (n) => getPower(n, effect))
    }
    const ceiling = alternative === 'Less' ? effect.cumulativeProbability(0) : effect.upperProbability(0)
    return search(first, limit, target, ceiling, (n) => getProbabilityOfSuccess(n, effect))
  }

  return { getPower, getResult, findEffect, getProbabilityOfSuccess, findSize }
}

function search(first: number, limit: number, target: number, ceiling: number, probabilityAt: (n: number) => number) {
  if (target >= ceiling)
    return { status: 'OutOfReach', size: null, ceiling, probability: probabilityAt(limit) } as const
  let low = first - 1
  let high = first
  let probability = probabilityAt(high)
  while (probability < target && high < limit) {
    low = high
    high = Math.min(limit, 2 * high)
    probability = probabilityAt(high)
  }
  if (probability < target) return { status: 'LargestSizeTooSmall', size: null, ceiling, probability } as const
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    const candidate = probabilityAt(middle)
    if (candidate >= target) {
      high = middle
      probability = candidate
    } else low = middle
  }
  return { status: 'Found', size: high, ceiling, probability } as const
}
