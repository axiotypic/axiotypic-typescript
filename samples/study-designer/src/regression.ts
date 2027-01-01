import { type AlternativeHypothesis, type ContinuousDistribution, PlannedTTest } from '@axiotypic/statistics'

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

export function formula({ cause, outcome, adjusted }: Pick<RegressionDesign, 'cause' | 'outcome' | 'adjusted'>) {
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
  const first = minimumSize(adjusted)

  function at(size: number) {
    if (!Number.isSafeInteger(size) || size < first) throw new RangeError('Too few people for this regression.')
    // A sample of m = n - k - 1 has the required n - k - 2 degrees of freedom.
    // Its standard error is deviation / sqrt(m), which must equal spread / sqrt(n - k - 3).
    const m = size - adjusted - 1
    const deviation = spread * Math.sqrt(m / (m - 2))
    return { test: PlannedTTest.oneSample(deviation, alternative, level), m }
  }

  function getPower(size: number, effect: number) {
    const { test, m } = at(size)
    return test.getPower(m, effect)
  }

  function getResult(size: number, effect: number) {
    const { test, m } = at(size)
    return { ...test.getResult(m, effect), size, test: 'Test of a regression coefficient' }
  }

  function findEffect(size: number, target: number) {
    const { test, m } = at(size)
    return test.findEffect(m, target)
  }

  function getProbabilityOfSuccess(size: number, effects: ContinuousDistribution) {
    const { test, m } = at(size)
    return test.getProbabilityOfSuccess(m, effects)
  }

  // The equivalent one-sample deviation changes with size, so search over actual people and rebuild the test each time.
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
