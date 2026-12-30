import {
  addDistance,
  ContinuousDistribution,
  type Interval,
  requireFinite,
  requirePositive,
  standardize,
  type Tail,
} from './continuous-distribution.ts'
import {
  getNormalDensity,
  getNormalDistance,
  getNormalExponent,
  getNormalTail,
  getUpperNormalQuantile,
} from './normal-functions.ts'
import { LOG_SQRT_TWO_PI } from './special-functions.ts'

/**
 * The normal distribution.
 *
 * @example
 * ```ts
 * const time = new NormalDistribution(50, 10)
 * time.probabilityBetween(40, 60) // About 0.683
 * time.upperProbability(70) // About 0.023
 * time.quantile(0.95) // About 66.45
 * ```
 */
export class NormalDistribution extends ContinuousDistribution {
  readonly mean: number
  readonly variance: number
  readonly standardDeviation: number
  readonly minimum: number = -Infinity
  readonly maximum: number = Infinity

  /**
   * @param mean - The mean, which is a finite number.
   * @param standardDeviation - The standard deviation, which is a positive finite number.
   * @throws RangeError - A parameter isn't valid.
   */
  constructor(mean = 0, standardDeviation = 1) {
    super()
    this.mean = requireFinite(mean, 'mean')
    this.standardDeviation = requirePositive(standardDeviation, 'standard deviation')
    this.variance = standardDeviation * standardDeviation
  }

  density(x: number): number {
    return getNormalDensity(Math.abs(standardize(x, this.mean, this.standardDeviation)), this.standardDeviation)
  }

  logDensity(x: number): number {
    const z = standardize(x, this.mean, this.standardDeviation)
    return getNormalExponent(z) - Math.log(this.standardDeviation) - LOG_SQRT_TWO_PI
  }

  /** @internal */
  protected getTail(x: number): Tail {
    const z = standardize(x, this.mean, this.standardDeviation)
    const [exponent, factor] = getNormalTail(Math.abs(z))
    return { isUpper: z > 0, exponent, factor }
  }

  /** @internal */
  protected getQuantile(probability: number, isUpper: boolean): number {
    const z = getUpperNormalQuantile(probability)
    return this.#getValue(isUpper ? z : -z)
  }

  /** @internal */
  protected override getCentralInterval(level: number): Interval {
    const z = getNormalDistance(level)
    return { lower: this.#getValue(-z), upper: this.#getValue(z) }
  }

  /** Gets the value that is `z` standard deviations above the mean. */
  #getValue(z: number): number {
    return addDistance(this.mean, this.standardDeviation, (scale) => scale * z)
  }
}
