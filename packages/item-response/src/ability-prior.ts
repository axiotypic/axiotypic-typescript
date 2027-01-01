import type { BentNormal } from './bent-normal.ts'

const MAXIMUM_MEAN = 1000
const MINIMUM_DEVIATION = 0.01
const MAXIMUM_DEVIATION = 10

export const MEAN_LIMITS = 'from -1,000 to 1,000'
export const DEVIATION_LIMITS = 'from 0.01 to 10'

/** One normal curve of a prior. */
export interface Curve {
  /** The logarithm of the weight. Even a weight too small for a number matters if the answers favor its curve. */
  readonly logWeight: number

  /** The share of the whole, which is 0 if it's too small for a number. */
  readonly weight: number

  readonly mean: number
  readonly standardDeviation: number
}

/**
 * The spread of ability that a score starts from. It is a normal curve, a mix of several, or the estimated shape in a
 * bank that .NET saved.
 */
export class AbilityPrior {
  /** A normal curve with a mean of 0 and a standard deviation of 1. A new bank starts with it. */
  static readonly standardNormal: AbilityPrior = new AbilityPrior([toCurve(0, 1)])

  /** The mean ability. */
  readonly mean: number

  /** The standard deviation of ability. */
  readonly standardDeviation: number

  readonly #curves: readonly Curve[]
  readonly #shape: BentNormal | undefined

  private constructor(curves: readonly Curve[], shape?: BentNormal) {
    this.#curves = curves
    this.#shape = shape
    const [first] = curves
    if (first !== undefined && curves.length === 1) {
      // Without a shape, this is the curve itself.
      this.mean = first.mean + first.standardDeviation * (shape?.mean ?? 0)
      this.standardDeviation = first.standardDeviation * (shape?.standardDeviation ?? 1)
      return
    }
    const mean = curves.reduce((total, curve) => total + curve.weight * curve.mean, 0)
    const variance = curves.reduce(
      (total, curve) => total + curve.weight * (curve.standardDeviation ** 2 + (curve.mean - mean) ** 2),
      0,
    )
    this.mean = mean
    this.standardDeviation = Math.sqrt(variance)
  }

  /** The normal curves that the prior mixes. @internal */
  get curves(): readonly Curve[] {
    return this.#curves
  }

  /**
   * The shape that bends the only curve. It applies to the distance from the mean of that curve, in its standard
   * deviations.
   *
   * @internal
   */
  get shape(): BentNormal | undefined {
    return this.#shape
  }

  /**
   * Creates a normal curve, such as the curve of one group of people.
   *
   * @param mean - The mean, from -1,000 to 1,000.
   * @param standardDeviation - The standard deviation, from 0.01 to 10.
   * @throws RangeError - A value is outside its limits.
   */
  static normal(mean: number, standardDeviation: number): AbilityPrior {
    if (!isMean(mean)) throw new RangeError(`The mean must be ${MEAN_LIMITS}.`)
    if (!isDeviation(standardDeviation)) throw new RangeError(`The standard deviation must be ${DEVIATION_LIMITS}.`)
    return new AbilityPrior([toCurve(mean, standardDeviation)])
  }

  /**
   * Mixes normal curves, such as one for each group of people.
   *
   * @param weights - The weight of each curve, such as the number of people in each group. They need not add up to 1.
   * @param means - The mean of each curve, from -1,000 to 1,000.
   * @param standardDeviations - The standard deviation of each curve, from 0.01 to 10.
   * @throws RangeError - There are no curves, the lists differ in length, a weight isn't positive and finite, or
   * another value is outside its limits.
   */
  static mixture(
    weights: Iterable<number>,
    means: Iterable<number>,
    standardDeviations: Iterable<number>,
  ): AbilityPrior {
    const [sizes, centers, deviations] = [Array.from(weights), Array.from(means), Array.from(standardDeviations)]
    if (sizes.length === 0) throw new RangeError('A mixture needs at least one curve.')
    if (centers.length !== sizes.length) throw new RangeError('There must be as many means as weights.')
    if (deviations.length !== sizes.length) {
      throw new RangeError('There must be as many standard deviations as weights.')
    }
    requireEach(sizes, (weight) => weight > 0 && weight < Infinity, 'weight', 'positive and finite')
    requireEach(centers, isMean, 'mean', MEAN_LIMITS)
    requireEach(deviations, isDeviation, 'standard deviation', DEVIATION_LIMITS)

    // Dividing by the largest weight first keeps the sum in range.
    const largest = sizes.reduce((a, b) => Math.max(a, b))
    const total = sizes.reduce((sum, weight) => sum + weight / largest, 0)
    return new AbilityPrior(
      sizes.map((weight, i) => ({
        weight: weight / largest / total,
        logWeight: Math.log(weight) - Math.log(largest) - Math.log(total),
        mean: centers[i] ?? NaN,
        standardDeviation: deviations[i] ?? NaN,
      })),
    )
  }

  /** Creates a prior from curves that are valid and have weights that add up to 1. @internal */
  static fromCurves(curves: readonly Curve[]): AbilityPrior {
    return new AbilityPrior(curves)
  }

  /**
   * Creates a prior from a shape, which ability has after it is divided by the scale and moved by the center.
   *
   * @internal
   */
  static fromShape(shape: BentNormal, center: number, scale: number): AbilityPrior {
    return new AbilityPrior([toCurve(center, scale)], shape)
  }
}

export function isMean(value: number): boolean {
  return Math.abs(value) <= MAXIMUM_MEAN
}

export function isDeviation(value: number): boolean {
  return value >= MINIMUM_DEVIATION && value <= MAXIMUM_DEVIATION
}

function toCurve(mean: number, standardDeviation: number): Curve {
  return { weight: 1, logWeight: 0, mean, standardDeviation }
}

function requireEach(
  values: readonly number[],
  isValid: (value: number) => boolean,
  name: string,
  limits: string,
): void {
  const index = values.findIndex((value) => !isValid(value))
  if (index >= 0) throw new RangeError(`The ${name} at index ${index} must be ${limits}.`)
}
