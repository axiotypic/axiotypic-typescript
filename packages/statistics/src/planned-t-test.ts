import { type ContinuousDistribution, requireFinite, requirePositive } from './continuous-distribution.ts'
import { averageProbability } from './gauss-kronrod.ts'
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
export type PlannedSize<T extends number | ContinuousDistribution = number> = {
  readonly test: string
  readonly target: number
  /** Power or assurance at the selected size, or at the search limit if the search found no size. */
  readonly probability: number
  /** An upper bound on the probability for any size. For assurance this is the chance of a relevant effect. */
  readonly ceiling: number
  readonly largestSize: number
} & (T extends number
  ? { readonly effect: number; readonly effects: null; readonly relevant: null }
  : { readonly effect: null; readonly effects: T; readonly relevant: number }) &
  (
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

  /**
   * Gets assurance, the chance that the effect is beyond `relevant` in the intended direction and the
   * test is significant. The threshold defaults to zero. It must be finite and nonnegative for Greater
   * or nonpositive for Less. For a gain in a two-sided test, use Greater at half the level.
   */
  getProbabilityOfSuccess(size: number, effects: ContinuousDistribution, relevant = 0): number {
    requireSize(size, 'size')
    return this.#assurance(effects, relevant).probabilityAt(size)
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
    // Search in standard errors, but test the rounded effect that the caller will pass to getPower.
    // Rounding only after the search could put the power just below the target.
    const shift = brent((x) => rule.tails(this.#shift(size, this.#effect(size, x))).power - target)
    return this.#effect(size, shift)
  }

  /**
   * Finds the first size that reaches the target power for a fixed effect. The target must be above the level
   * and below 1. The search considers up to one million observations, pairs or observations per group by default.
   */
  findSize(target: number, effect: number, largestSize?: number): PlannedSize
  /**
   * Finds the first size that reaches the target assurance for a one-sided test. The target must be
   * between 0 and 1, exclusive. The search limit defaults to one million. The threshold for a relevant
   * effect is the same as in `getProbabilityOfSuccess`.
   */
  findSize<T extends ContinuousDistribution>(
    target: number,
    effects: T,
    largestSize?: number,
    relevant?: number,
  ): PlannedSize<T>
  findSize(
    target: number,
    effect: number | ContinuousDistribution,
    largestSize = 1_000_000,
    relevant = 0,
  ): PlannedSize<number | ContinuousDistribution> {
    requireSize(largestSize, 'largest size')
    const result = { test: this.toString(), target, largestSize }
    if (typeof effect === 'number') {
      requireTarget(target, this.level)
      requireFinite(effect, 'effect')
      const ceiling = this.#oriented(effect) > 0 ? 1 : this.level
      const search = firstSize(target, largestSize, ceiling, (n) => this.getPower(n, effect))
      return { ...result, effect, effects: null, relevant: null, ceiling, ...search }
    }
    requireTarget(target, 0)
    const { ceiling, probabilityAt } = this.#assurance(effect, relevant)
    const search = firstSize(target, largestSize, ceiling, probabilityAt)
    return { ...result, effect: null, effects: effect, relevant, ceiling, ...search }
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

  #effect(size: number, shift: number): number {
    const signed = this.alternative === 'Less' ? -shift : shift
    return (signed / Math.sqrt(size / this.#groups)) * this.standardDeviation
  }

  #assurance(effects: ContinuousDistribution, relevant: number) {
    if (effects === null || effects === undefined) throw new TypeError('A distribution of effects is required.')
    if (this.alternative === 'TwoSided') {
      throw new RangeError(
        'A two-sided test can be significant in the wrong direction. Use a one-sided test at half the level.',
      )
    }
    if (!Number.isFinite(relevant) || this.#oriented(relevant) < 0) {
      throw new RangeError('The relevant effect must be finite and in the direction of the test.')
    }
    const greater = this.alternative === 'Greater'
    const beyond = (x: number) => (greater ? effects.upperProbability(x) : effects.cumulativeProbability(x))
    const ceiling = beyond(relevant)
    const probabilityAt = (size: number) => {
      if (ceiling === 0) return 0
      const rule = this.#rule(size)
      // For a large study, power can rise from near zero to near one over a very narrow range.
      // Sample both sides of the critical value so that the integration cannot miss that rise.
      const spread = Math.sqrt(1 + (0.5 * rule.cutoff * rule.cutoff) / rule.degrees)
      const points = [-8, -4, -2, 0, 2, 4, 8].map(
        (distance) => beyond(this.#effect(size, rule.cutoff + distance * spread)) / ceiling,
      )
      // With few degrees of freedom the cutoff can be hundreds of standard errors away.
      // Near zero the chance of a positive estimate still changes within a few standard errors.
      if (rule.cutoff > 8) points.push(beyond(this.#effect(size, 8)) / ceiling)

      // A quantile can vary sharply near zero. Set the share of the relevant tail to x⁴. Its
      // derivative 4x³ gives that end less weight, so the integral needs fewer subdivisions.
      const average = averageProbability(
        (x) => {
          const p = x ** 4 * ceiling
          const effect = greater ? effects.upperQuantile(p) : effects.quantile(p)
          return 4 * x ** 3 * rule.tails(this.#shift(size, effect)).power
        },
        points.map((point) => point ** 0.25),
      )
      return ceiling * Math.min(average, 1)
    }
    return { ceiling, probabilityAt }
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
    throw new RangeError(`The target must be above ${level === 0 ? '0' : 'the level'} and below 1.`)
  }
}

// Double the size until it suffices, then keep the first sufficient size between low (excluded) and high (included).
function firstSize(target: number, limit: number, ceiling: number, probabilityAt: (size: number) => number) {
  if (target >= ceiling) return { status: 'OutOfReach', size: null, probability: probabilityAt(limit) } as const
  let low = 1
  let high = 2
  let probability = probabilityAt(high)
  while (probability < target && high < limit) {
    low = high
    high = Math.min(2 * high, limit)
    probability = probabilityAt(high)
  }
  if (probability < target) return { status: 'LargestSizeTooSmall', size: null, probability } as const
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    const candidate = probabilityAt(middle)
    if (candidate >= target) {
      high = middle
      probability = candidate
    } else low = middle
  }
  return { status: 'Found', size: high, probability } as const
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
