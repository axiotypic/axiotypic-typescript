import { scaledExp } from './special-functions.ts'

// The smallest number that has all its digits.
const SMALLEST_NORMAL = 2 ** -1022

/**
 * The probability on one side of a value, which is `exp(exponent) factor`. The two parts keep all the digits of a probability
 * that is too small for a number.
 */
export interface Tail {
  readonly isUpper: boolean
  readonly exponent: number
  readonly factor: number
}

/** The probability on one side of a positive value. */
export interface PositiveTail extends Tail {
  /** How fast the logarithm of the probability changes with that of the value, without its sign. */
  readonly slope: number
}

/** The tail at or below the smallest value, which is 0. */
export const NOTHING_BELOW: PositiveTail = { isUpper: false, exponent: 0, factor: 0, slope: 0 }

/** The tail at or above the largest value, which is 0. */
export const NOTHING_ABOVE: PositiveTail = { isUpper: true, exponent: 0, factor: 0, slope: 0 }

/** The two ends of a range. */
export interface Interval {
  readonly lower: number
  readonly upper: number
}

/**
 * A continuous probability distribution.
 *
 * Any argument that is `NaN` gives `NaN`, except the level of an interval.
 */
export abstract class ContinuousDistribution {
  /** The mean, or `NaN` if the distribution has none. */
  abstract readonly mean: number

  /** The variance, which is infinite for some distributions with a mean, and `NaN` for one without. */
  abstract readonly variance: number

  /** The square root of the variance. */
  abstract readonly standardDeviation: number

  /** The lower limit of the values, which is `-Infinity` if they have none. */
  abstract readonly minimum: number

  /** The upper limit of the values, which is `Infinity` if they have none. */
  abstract readonly maximum: number

  /** Gets the probability density at `x`. It is probability per unit of `x`, so it can be more than 1. */
  abstract density(x: number): number

  /** Gets the natural logarithm of the density at `x`, also where the density is too small or too large for a number. */
  abstract logDensity(x: number): number

  /** Gets the probability on one side of `x`, which isn't `NaN`. @internal */
  protected abstract getTail(x: number): Tail

  /** Gets the value with a probability from 0 to 0.5 on one side of it. @internal */
  protected abstract getQuantile(probability: number, isUpper: boolean): number

  /** Gets the probability of a value of `x` or less. */
  cumulativeProbability(x: number): number {
    return this.#getProbability(x, false)
  }

  /** Gets the probability of a value above `x`. A small one keeps the digits that `1 - cumulativeProbability(x)` loses. */
  upperProbability(x: number): number {
    return this.#getProbability(x, true)
  }

  /** Gets the natural logarithm of `cumulativeProbability(x)`, also where that is too small for a number. */
  logCumulativeProbability(x: number): number {
    return this.#getLogProbability(x, false)
  }

  /** Gets the natural logarithm of `upperProbability(x)`, also where that is too small for a number. */
  logUpperProbability(x: number): number {
    return this.#getLogProbability(x, true)
  }

  /**
   * Gets the probability of a value between two others. In either tail this keeps the digits that a difference between two
   * probabilities close to 1 loses.
   *
   * @throws RangeError - `upper` is below `lower`.
   */
  probabilityBetween(lower: number, upper: number): number {
    if (upper < lower) throw new RangeError('The upper value must not be below the lower one.')
    if (Number.isNaN(lower) || Number.isNaN(upper)) return NaN
    if (lower === upper) return 0
    const [below, notBelow] = probabilities(this.getTail(lower))
    const [notAbove, above] = probabilities(this.getTail(upper))
    const probability = notBelow < below ? notBelow - above : notAbove < above ? notAbove - below : 1 - below - above
    // Rounding can put two tails that are nearly equal in the wrong order.
    return Math.max(probability, 0)
  }

  /**
   * Gets the value with this probability of a value at or below it. For example, the median is `quantile(0.5)`.
   *
   * It is 0 or infinite where the value is too small or too large for a number.
   *
   * @throws RangeError - The probability is outside 0 to 1.
   */
  quantile(probability: number): number {
    return this.#getAnyQuantile(probability, false)
  }

  /**
   * Gets the value with this probability of a value above it. For a small probability this keeps the digits that
   * `quantile(1 - probability)` loses.
   *
   * It is 0 or infinite where the value is too small or too large for a number.
   *
   * @throws RangeError - The probability is outside 0 to 1.
   */
  upperQuantile(probability: number): number {
    return this.#getAnyQuantile(probability, true)
  }

  /**
   * Gets the range that holds a value with a probability, and leaves out the same probability on each side.
   *
   * @param level - The probability, such as 0.9 for a range with 5% below it and 5% above it.
   * @throws RangeError - The level isn't between 0 and 1, or is one of them.
   */
  getInterval(level: number): Interval {
    return this.getCentralInterval(requireLevel(level))
  }

  /** Gets the range for a level that is valid. @internal */
  protected getCentralInterval(level: number): Interval {
    const tail = (1 - level) / 2
    const [lower, upper] = [this.getQuantile(tail, false), this.getQuantile(tail, true)]
    if (lower < upper) return { lower, upper }
    // The range is narrower than the rounding of its ends, which can put them in the wrong order.
    const median = this.getQuantile(0.5, false)
    return { lower: median, upper: median }
  }

  #getProbability(x: number, isUpper: boolean): number {
    if (Number.isNaN(x)) return NaN
    const tail = this.getTail(x)
    const probability = scaledExp(tail.exponent, tail.factor)
    return tail.isUpper === isUpper ? probability : 1 - probability
  }

  #getLogProbability(x: number, isUpper: boolean): number {
    return Number.isNaN(x) ? NaN : getLogOfTail(this.getTail(x), isUpper)
  }

  #getAnyQuantile(probability: number, isUpper: boolean): number {
    if (Number.isNaN(probability)) return NaN
    requireProbability(probability)
    if (probability === 0) return isUpper ? this.maximum : this.minimum
    if (probability === 1) return isUpper ? this.minimum : this.maximum
    // 1 - p is exact for a p over 0.5.
    return probability <= 0.5 ? this.getQuantile(probability, isUpper) : this.getQuantile(1 - probability, !isUpper)
  }
}

/** Both sides of a value from a single evaluation of the tail. */
function probabilities({ isUpper, exponent, factor }: Tail): readonly [lower: number, upper: number] {
  const p = scaledExp(exponent, factor)
  return isUpper ? [1 - p, p] : [p, 1 - p]
}

/** Gets the natural logarithm of the probability on one side of a value, from the tail on either side. */
function getLogOfTail({ isUpper, exponent, factor }: Tail, ofUpper: boolean): number {
  return isUpper === ofUpper ? exponent + Math.log(factor) : Math.log1p(-scaledExp(exponent, factor))
}

/**
 * Finds the positive value with a probability on one side, by Newton's method on the logarithms of both, between limits that
 * each step tightens. Far from the center a tail is close to a power of the value, so the logarithms are close to a straight
 * line.
 *
 * @param probability - The probability, from 0 to 0.5.
 * @param isUpper - Whether it's the probability above the value.
 * @param start - An estimate of the natural logarithm of the value.
 * @param getTail - Gets the probability on either side of a value.
 * @param highest - A number that the value isn't above.
 * @returns The value, which is 0 or infinite where it's out of range.
 */
export function solvePositive(
  probability: number,
  isUpper: boolean,
  start: number,
  getTail: (x: number) => PositiveTail,
  highest: number = Number.MAX_VALUE,
): number {
  if (probability === 0) return isUpper ? Infinity : 0

  const target = Math.log(probability)
  let low = SMALLEST_NORMAL
  let high = highest
  let x = Math.min(Math.max(Math.exp(start), low), high)

  for (;;) {
    const tail = getTail(x)
    const excess = getLogOfTail(tail, isUpper) - target
    if (isUpper ? excess < 0 : excess > 0) high = x
    else low = x

    // The step adds to the logarithm of the value.
    const other = scaledExp(tail.exponent, tail.factor)
    const slope = tail.isUpper === isUpper ? tail.slope : (tail.slope * other) / (1 - other)
    const step = isUpper ? excess / slope : -excess / slope

    // Newton's method squares both errors, so from here one step reaches the last digit. In a very narrow distribution the
    // rounding of the value alone can change the probability by more than this. Then the step is too small to matter.
    if (Math.abs(step) < 1e-8 && (Math.abs(excess) < 1e-8 || Math.abs(step) < 2 ** -52)) {
      const value = x + x * step * (1 + step / 2)
      return value < SMALLEST_NORMAL ? 0 : value
    }
    if (high <= low * (1 + 1e-15)) {
      return high <= SMALLEST_NORMAL * (1 + 1e-9) ? 0 : low >= Number.MAX_VALUE * (1 - 1e-9) ? Infinity : x
    }

    x *= Math.exp(step)
    if (!(x > low && x < high)) x = Math.sqrt(low) * Math.sqrt(high)
  }
}

/** Validates a sample or distribution probability before interpolation or iteration. */
export function requireProbability(probability: number): void {
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new RangeError('The probability must be from 0 to 1.')
  }
}

/** Gets the level of an interval that is valid. */
export function requireLevel(level: number): number {
  if (Number.isFinite(level) && level > 0 && level < 1) return level
  throw new RangeError('The level must be between 0 and 1, and neither of them.')
}

/** Gets a parameter that is in range. */
export function requireBetween(value: number, name: string, lowest: number, highest: number): number {
  if (Number.isFinite(value) && value >= lowest && value <= highest) return value
  throw new RangeError(`The ${name} must be from ${lowest} to ${highest}.`)
}

/** Gets a parameter that is finite. */
export function requireFinite(value: number, name: string): number {
  if (Number.isFinite(value)) return value
  throw new RangeError(`The ${name} must be a finite number.`)
}

/** Gets a parameter that is positive and finite. */
export function requirePositive(value: number, name: string): number {
  if (Number.isFinite(value) && value > 0) return value
  throw new RangeError(`The ${name} must be a positive finite number.`)
}

/**
 * Adds a distance to a center. The distance alone can be too large for a number when the sum isn't.
 *
 * @param getDistance - Gets the distance for a scale.
 */
export function addDistance(center: number, scale: number, getDistance: (scale: number) => number): number {
  const distance = getDistance(scale)
  return Number.isFinite(distance) ? center + distance : (center / 2 + getDistance(scale / 2)) * 2
}

/** Gets how far a value is above a center, in units of a scale. The difference alone can be too large for a number. */
export function standardize(x: number, center: number, scale: number): number {
  const difference = x - center
  return Number.isFinite(difference) ? difference / scale : ((x / 2 - center / 2) / scale) * 2
}
