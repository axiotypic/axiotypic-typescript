import { requireFinite, requirePositive } from './continuous-distribution.ts'
import { getMeanAbove, getPartialMean, NoncentralStudentTDistribution } from './noncentral-student-t-distribution.ts'
import { StudentTDistribution } from './student-t-distribution.ts'

/** The test looks for a positive difference, a negative difference or a difference in either direction. */
export type AlternativeHypothesis = 'Greater' | 'Less' | 'TwoSided'

/** What a planned t-test can detect, given the true difference and population standard deviation. */
export interface PlannedTTestResult {
  /** A description of the test and its assumptions. */
  readonly test: string
  /** The number of values, pairs or people per group. */
  readonly size: number
  /** The assumed difference in the units of the data. */
  readonly effect: number
  /** The standard deviation of the estimated difference across repeated studies. */
  readonly standardError: number
  /** Size less one for a single sample or pairs, twice that for two samples. */
  readonly degreesOfFreedom: number
  /** Which directions count as significant. */
  readonly alternative: AlternativeHypothesis
  /** Probability of a significant result under zero effect. */
  readonly level: number
  /** The probability of a significant result, including either sign for a two-sided test. */
  readonly power: number
  /** The chance that a significant estimate has the wrong sign. It is NaN for a zero effect. */
  readonly wrongSignRate: number
  /** The mean absolute significant estimate divided by the absolute true effect. It is NaN for a zero effect. */
  readonly exaggeration: number
}

/**
 * The first whole size that reaches the target. The size is null if the search limit was too small
 * (`LargestSizeTooSmall`) or if the target is impossible at any size (`OutOfReach`).
 */
export type PlannedSize = {
  readonly test: string
  readonly target: number
  readonly effect: number
  /** Power at the selected size, or at the search limit if the search found no size. */
  readonly probability: number
  /** An upper bound on the power for any size. */
  readonly ceiling: number
  readonly largestSize: number
} & (
  | { readonly status: 'Found'; readonly size: number }
  | { readonly status: 'LargestSizeTooSmall' | 'OutOfReach'; readonly size: null }
)

// The largest shift the noncentral t accepts. At the smallest allowed level even a test with one degree
// of freedom detects an effect this large with probability indistinguishable from one.
const MAX_SHIFT = 1e15

/**
 * A t-test of a mean or a difference between means, planned before collecting the data. Each observation
 * (or paired difference) is independent and normally distributed. The effect is in the units of the data.
 *
 * Plans default to a two-sided test at level 0.05. The standard deviation must be positive and finite.
 * The level must be at least 1e-12 and below 0.5. Sizes are integers from 2 to 2,147,483,647.
 */
export class PlannedTTest {
  /** The assumed population standard deviation, for the differences in a paired test. */
  readonly standardDeviation: number
  /** Which directions count as significant. */
  readonly alternative: AlternativeHypothesis
  /** The probability of a significant result when the true effect is zero. */
  readonly level: number
  readonly #design: string
  readonly #groups: number

  private constructor(
    design: 'One-sample' | 'Paired' | 'Two-sample',
    standardDeviation: number,
    alternative: AlternativeHypothesis,
    level: number,
  ) {
    this.standardDeviation = requirePositive(standardDeviation, 'standard deviation')
    if (alternative !== 'Greater' && alternative !== 'Less' && alternative !== 'TwoSided') {
      throw new RangeError('The alternative must be Greater, Less or TwoSided.')
    }
    if (!Number.isFinite(level) || level < 1e-12 || level >= 0.5) {
      throw new RangeError('The level must be at least 1e-12 and below 0.5.')
    }
    this.alternative = alternative
    this.level = level
    this.#design = design
    this.#groups = design === 'Two-sample' ? 2 : 1
  }

  /** Compares a population mean with a fixed value. Size counts observations. */
  static oneSample(
    standardDeviation: number,
    alternative: AlternativeHypothesis = 'TwoSided',
    level = 0.05,
  ): PlannedTTest {
    return new PlannedTTest('One-sample', standardDeviation, alternative, level)
  }

  /** Tests the mean difference within pairs. Give the standard deviation of those differences. Size counts pairs. */
  static paired(
    standardDeviation: number,
    alternative: AlternativeHypothesis = 'TwoSided',
    level = 0.05,
  ): PlannedTTest {
    return new PlannedTTest('Paired', standardDeviation, alternative, level)
  }

  /**
   * Compares two independent groups with the same size and standard deviation.
   * The effect is the first mean minus the second. Size counts observations in each group.
   */
  static twoSample(
    standardDeviation: number,
    alternative: AlternativeHypothesis = 'TwoSided',
    level = 0.05,
  ): PlannedTTest {
    return new PlannedTTest('Two-sample', standardDeviation, alternative, level)
  }

  /** Gets the probability of a significant result for a finite effect. */
  getPower(size: number, effect: number): number {
    requireFinite(effect, 'effect')
    const rule = this.#rule(size)
    return rule.tails(this.#shift(size, effect)).power
  }

  /** Gets the power and the sign and size errors among significant estimates. */
  getResult(size: number, effect: number): PlannedTTestResult {
    requireFinite(effect, 'effect')
    const rule = this.#rule(size)
    const shift = this.#shift(size, effect)
    const { statistic, power, opposite } = rule.tails(shift)
    let wrongSignRate = NaN
    let exaggeration = NaN
    if (effect !== 0) {
      if (this.#oriented(effect) < 0) {
        // A one-sided test looking the wrong way can have power that rounds to zero.
        wrongSignRate = 1
        exaggeration = getMeanAbove(statistic, rule.cutoff) / Math.abs(shift)
      } else {
        wrongSignRate = opposite / power
        let total = getPartialMean(statistic, rule.cutoff)
        if (opposite > 0) {
          const mirror = new NoncentralStudentTDistribution(rule.degrees, -statistic.noncentrality)
          total += getPartialMean(mirror, rule.cutoff)
        }
        exaggeration = total / power / statistic.noncentrality
      }
    }
    return {
      test: this.toString(),
      size,
      effect,
      standardError: this.standardDeviation * Math.sqrt(this.#groups / size),
      degreesOfFreedom: rule.degrees,
      alternative: this.alternative,
      level: this.level,
      power,
      wrongSignRate,
      exaggeration,
    }
  }

  /**
   * Finds the smallest effect detectable with the target power, in the units of the data.
   * The result is negative for Less and positive otherwise. The target must be above the level and below 1.
   */
  findEffect(size: number, target: number): number {
    requireTarget(target, this.level)
    const rule = this.#rule(size)
    const scale = Math.sqrt(size / this.#groups)
    const sign = this.alternative === 'Less' ? -1 : 1
    const effect = (shift: number): number => ((sign * shift) / scale) * this.standardDeviation
    // Search in standard errors, but test the rounded effect that the caller will pass to getPower.
    // Rounding only after the search could put the power just below the target.
    return effect(brent((x) => rule.tails(this.#shift(size, effect(x))).power - target))
  }

  /**
   * Finds the first size that reaches the target power for a fixed effect. The target must be above the level
   * and below 1. The search considers up to one million observations, pairs or observations per group by default.
   */
  findSize(target: number, effect: number, largestSize = 1_000_000): PlannedSize {
    requireTarget(target, this.level)
    requireFinite(effect, 'effect')
    requireSize(largestSize, 'largest size')
    const ceiling = this.#oriented(effect) > 0 ? 1 : this.level
    const result = { test: this.toString(), target, effect, ceiling, largestSize }
    if (target >= ceiling) {
      return { ...result, status: 'OutOfReach', size: null, probability: this.getPower(largestSize, effect) }
    }
    const { size, probability } = firstSize(target, largestSize, (n) => this.getPower(n, effect))
    return size === null
      ? { ...result, status: 'LargestSizeTooSmall', size, probability }
      : { ...result, status: 'Found', size, probability }
  }

  /** Describes the test, its direction, level and assumed standard deviation. */
  toString(): string {
    const direction = this.alternative === 'TwoSided' ? 'two-sided' : `one-sided (${this.alternative.toLowerCase()})`
    return `${this.#design} t-test, ${direction}, level ${this.level}, standard deviation ${this.standardDeviation}`
  }

  // Reflect a lower-tail test or a negative two-sided effect. Only a one-sided test can now have a negative shift.
  #oriented(effect: number): number {
    return this.alternative === 'TwoSided' ? Math.abs(effect) : this.alternative === 'Less' ? -effect : effect
  }

  #shift(size: number, effect: number): number {
    // Even the standard error can round to zero in very small units.
    return (this.#oriented(effect) / this.standardDeviation) * Math.sqrt(size / this.#groups)
  }

  #rule(size: number) {
    requireSize(size, 'size')
    const degrees = this.#groups * (size - 1)
    const both = this.alternative === 'TwoSided'
    const cutoff = new StudentTDistribution(degrees).upperQuantile(both ? this.level / 2 : this.level)
    const tails = (shift: number) => {
      const statistic = new NoncentralStudentTDistribution(degrees, Math.max(-MAX_SHIFT, Math.min(shift, MAX_SHIFT)))
      const opposite = both ? statistic.cumulativeProbability(-cutoff) : 0
      const power = shift === 0 ? this.level : statistic.upperProbability(cutoff) + opposite
      return { statistic, power, opposite }
    }
    return { degrees, cutoff, tails }
  }
}

function requireSize(size: number, name: string): void {
  if (!Number.isInteger(size) || size < 2 || size > 2_147_483_647) {
    throw new RangeError(`The ${name} must be a whole number from 2 to 2147483647.`)
  }
}

function requireTarget(target: number, level: number): void {
  if (!Number.isFinite(target) || target <= level || target >= 1) {
    throw new RangeError('The target must be above the level and below 1.')
  }
}

// Double the size until it suffices, then keep the first sufficient size between low (excluded) and high (included).
function firstSize(target: number, limit: number, probabilityAt: (size: number) => number) {
  let low = 1
  let high = 2
  let probability = probabilityAt(high)
  while (probability < target && high < limit) {
    low = high
    high = Math.min(2 * high, limit)
    probability = probabilityAt(high)
  }
  if (probability < target) return { size: null, probability }
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    const candidate = probabilityAt(middle)
    if (candidate >= target) {
      high = middle
      probability = candidate
    } else low = middle
  }
  return { size: high, probability }
}

interface Point {
  readonly x: number
  readonly y: number
}

// Brent's method for power minus target. The level is below the target at zero, and power rises with the shift.
// Use the endpoint that reaches the target when the interval is narrower than the tolerance.
function brent(residual: (shift: number) => number): number {
  const at = (x: number): Point => ({ x, y: residual(x) })
  let low = at(0)
  let high = at(1)
  while (high.y < 0 && high.x < MAX_SHIFT) {
    low = high
    high = at(Math.min(2 * high.x, MAX_SHIFT))
  }

  let previous = low
  let previousDistance = high.x - low.x
  let bisected = true
  for (;;) {
    // b has the smaller error in power.
    const [a, b] = -low.y < high.y ? [high, low] : [low, high]
    const width = high.x - low.x
    const tolerance = 1e-13 * (1 + b.x)
    if (high.y === 0 || width <= tolerance) return high.x

    // Reject a step that leaves the interval or makes too little progress compared with the last bisection
    // or the previous two interpolation steps. Halving the interval always makes progress.
    const distance = Math.abs(b.x - previous.x)
    const limit: number = bisected ? distance : previousDistance
    const step = interpolate(a, b, previous)
    const trial = b.x + step
    bisected = !(trial > low.x && trial < high.x && Math.abs(step) < Math.min(0.75 * width, limit / 2))
    const next = at(bisected ? (low.x + high.x) / 2 : trial)
    previous = b
    previousDistance = distance
    if (next.y < 0) low = next
    else high = next
  }
}

// Estimate the step from b to zero residual by inverse quadratic interpolation. With only two distinct
// residuals, use the secant through a and b.
function interpolate(a: Point, b: Point, c: Point): number {
  const secant = ((b.x - a.x) * b.y) / (a.y - b.y)
  if (a.y === c.y || b.y === c.y) return secant
  return secant * (c.y / (c.y - a.y)) + (c.x - b.x) * (b.y / (b.y - c.y)) * (a.y / (a.y - c.y))
}
