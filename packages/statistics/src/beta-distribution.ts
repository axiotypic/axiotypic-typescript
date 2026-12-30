import { BetaFunction } from './beta-function.ts'
import {
  ContinuousDistribution,
  NOTHING_ABOVE,
  NOTHING_BELOW,
  requireBetween,
  type PositiveTail,
  solvePositive,
  type Tail,
} from './continuous-distribution.ts'
import { getUpperNormalQuantile } from './normal-functions.ts'

/**
 * The beta distribution, for a share or a probability from 0 to 1.
 *
 * The mean is `alpha / (alpha + beta)`. The larger the two shapes, the closer the values are to it. The density at 0 is
 * infinite for an `alpha` below 1, `beta` for an `alpha` of 1, and otherwise 0. At 1 the two shapes swap.
 */
export class BetaDistribution extends ContinuousDistribution {
  readonly alpha: number
  readonly beta: number
  readonly mean: number
  readonly variance: number
  readonly standardDeviation: number
  readonly minimum: number = 0
  readonly maximum: number = 1
  readonly #function: BetaFunction

  /**
   * @param alpha - The first shape, from 0.005 to 5e14. The larger it is, the closer the values are to 1.
   * @param beta - The second shape, from 0.005 to 5e14. The larger it is, the closer the values are to 0.
   * @throws RangeError - A parameter isn't valid.
   */
  constructor(alpha: number, beta: number) {
    super()
    this.alpha = requireBetween(alpha, 'first shape', 0.005, 5e14)
    this.beta = requireBetween(beta, 'second shape', 0.005, 5e14)
    const total = alpha + beta
    this.mean = alpha / total
    this.variance = (this.mean * (beta / total)) / (total + 1)
    this.standardDeviation = Math.sqrt(this.variance)
    this.#function = new BetaFunction(alpha, beta)
  }

  density(x: number): number {
    if (x > 0 && x < 1) {
      const exponent = this.#function.getExponent(x, 1 - x, this.#function.getExcess(x))
      if (exponent > -700) return (Math.exp(exponent) * this.#function.scale) / x / (1 - x)
    }
    return Math.exp(this.logDensity(x))
  }

  logDensity(x: number): number {
    if (x < 0 || x > 1) return -Infinity
    const rest = 1 - x
    const [share, shape, other] = x < rest ? [x, this.alpha, this.beta] : [rest, this.beta, this.alpha]
    if (share === 0) return shape > 1 ? -Infinity : shape === 1 ? Math.log(other) : Infinity

    const logScale = Math.log(this.#function.scale)
    if (shape < 4 && share < 0.1) {
      // The exponent below is a multiple of the logarithm of the share. For a small shape, dividing by the share cancels
      // most of it.
      return (
        logScale +
        shape * Math.log1p(other / shape) +
        other * Math.log1p(shape / other) +
        (shape - 1) * Math.log(share) +
        (other - 1) * Math.log1p(-share)
      )
    }
    const exponent = this.#function.getExponent(x, rest, this.#function.getExcess(x))
    return logScale + exponent - Math.log(x) - Math.log1p(-x)
  }

  /** @internal */
  protected getTail(x: number): Tail {
    return x <= 0
      ? NOTHING_BELOW
      : x >= 1
        ? NOTHING_ABOVE
        : this.#function.getTail(x, 1 - x, this.#function.getExcess(x))
  }

  /** @internal */
  protected getQuantile(probability: number, isUpper: boolean): number {
    if (probability === 0) return isUpper ? 1 : 0

    // Close to 1, the distance from 1 has more digits than the value. Find the smaller of the two.
    const isAboveHalf = isUpper
      ? probability < this.upperProbability(0.5)
      : probability > this.cumulativeProbability(0.5)
    if (isAboveHalf) return 1 - new BetaDistribution(this.beta, this.alpha).#getSmallQuantile(probability, !isUpper)
    return this.#getSmallQuantile(probability, isUpper)
  }

  /** Gets a quantile that isn't above a half. */
  #getSmallQuantile(probability: number, isUpper: boolean): number {
    // For large shapes the log odds are close to normal.
    const [p, q] = [0.5 / this.alpha, 0.5 / this.beta]
    const z = getUpperNormalQuantile(probability)
    const logit = Math.log(this.alpha / this.beta) + q - p + (isUpper ? z : -z) * Math.sqrt(2 * (p + q))
    return solvePositive(
      probability,
      isUpper,
      Math.min(logit, 0) - Math.log1p(Math.exp(-Math.abs(logit))),
      (x): PositiveTail => {
        const tail = this.#function.getTail(x, 1 - x, this.#function.getExcess(x))
        return { ...tail, slope: tail.slope / (1 - x) }
      },
      0.5,
    )
  }
}
