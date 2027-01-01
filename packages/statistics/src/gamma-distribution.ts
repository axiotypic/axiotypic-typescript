import {
  ContinuousDistribution,
  NOTHING_ABOVE,
  NOTHING_BELOW,
  requireBetween,
  requirePositive,
  type PositiveTail,
  solvePositive,
} from './continuous-distribution.ts'
import { getUpperNormalQuantile } from './normal-functions.ts'
import {
  continuedFraction,
  deviance,
  integrateTail,
  LOG_SQRT_TWO_PI,
  logRatio,
  roundingOfProduct,
  SMALLEST_CURVATURE,
  SQRT_TWO_PI,
  stirlingError,
  sumSeries,
} from './special-functions.ts'

/**
 * The gamma distribution, for a positive amount such as a waiting time or a rate.
 *
 * The mean is the shape over the rate, and the variance is the mean over the rate. For a scale, give 1 over it as the rate.
 * The density at 0 is infinite for a shape below 1, the rate for a shape of 1, and otherwise 0.
 */
export class GammaDistribution extends ContinuousDistribution {
  readonly shape: number
  readonly rate: number
  readonly mean: number
  readonly variance: number
  readonly standardDeviation: number
  readonly minimum: number = 0
  readonly maximum: number = Infinity
  readonly #stirlingError: number

  /**
   * @param shape - The shape, from 0.005 to 5e14.
   * @param rate - The rate, which is a positive finite number.
   * @throws RangeError - A parameter isn't valid.
   */
  constructor(shape: number, rate: number) {
    super()
    this.shape = requireBetween(shape, 'shape', 0.005, 5e14)
    this.rate = requirePositive(rate, 'rate')
    this.mean = shape / rate
    this.variance = shape / rate / rate
    this.standardDeviation = Math.sqrt(shape) / rate
    this.#stirlingError = stirlingError(shape)
  }

  density(x: number): number {
    if (x > 0 && x < Infinity) {
      const exponent = this.#getExponent(x, this.#getExcess(x))
      if (exponent > -700) return (Math.exp(exponent) * Math.sqrt(this.shape)) / SQRT_TWO_PI / x
    }
    return Math.exp(this.logDensity(x))
  }

  logDensity(x: number): number {
    const { shape, rate } = this
    if (x < 0 || x === Infinity) return -Infinity
    if (x === 0) return shape > 1 ? -Infinity : shape === 1 ? Math.log(rate) : Infinity
    if (shape < 4) {
      // The exponent below is a multiple of ln(x) near zero. For a small shape, dividing by x cancels most of it.
      const rest = Math.log(rate) - rate * x - roundingOfProduct(rate, x) - this.#logGamma()
      return (shape - 1) * logRatio(rate, x, 1) + rest
    }
    return this.#getExponent(x, this.#getExcess(x)) - LOG_SQRT_TWO_PI + Math.log(shape) / 2 - Math.log(x)
  }

  /** @internal */
  protected getTail(x: number): PositiveTail {
    const { shape, rate } = this
    const events = rate * x
    if (x <= 0) return NOTHING_BELOW
    if (events === Infinity) return NOTHING_ABOVE

    const excess = this.#getExcess(x)
    const exponent = this.#getExponent(x, excess)
    if (shape < 0.5 && events <= 0.25) {
      const upper = this.#getUpperNearZero(x)
      if (upper < 0.5) {
        const slope = (Math.exp(exponent) * Math.sqrt(shape)) / SQRT_TWO_PI / upper
        return { isUpper: true, exponent: 0, factor: upper, slope }
      }
    }

    // The fraction is slow near zero.
    const isUpper = shape >= SMALLEST_CURVATURE ? excess > 0 : events > Math.max(shape, shape < 0.5 ? 0.25 : 1)

    const integral = gammaIntegral(shape, events, excess, isUpper)
    return { isUpper, exponent, factor: (Math.sqrt(shape) / SQRT_TWO_PI) * integral, slope: 1 / integral }
  }

  /** @internal */
  protected getQuantile(probability: number, isUpper: boolean): number {
    return solvePositive(
      probability,
      isUpper,
      this.#estimateLogQuantile(probability, isUpper) - Math.log(this.rate),
      (x) => this.getTail(x),
    )
  }

  /**
   * Gets the upper tail for a shape under a half and up to 0.25 events. It can be small there, and 1 minus the lower tail
   * would lose digits.
   */
  #getUpperNearZero(x: number): number {
    const { shape, rate } = this
    // The lower tail is xᵃ / Γ(a + 1) (1 - a (x / (a + 1) - x² / (2 (a + 2)) + …)). ln Γ(a + 1) is close to zero, and
    // so is each part of this.
    const logGamma = (shape + 0.5) * Math.log1p(shape) - shape + (stirlingError(shape + 1) - stirlingError(1))
    const logPower = shape * logRatio(rate, x, 1) - logGamma
    let term = -1
    let sum = 0
    for (let n = 1; n < 15; n++) {
      term *= (-rate * x) / n
      sum += term / (shape + n)
    }
    return shape * sum * Math.exp(logPower) - Math.expm1(logPower)
  }

  /** Estimates the natural logarithm of a quantile times the rate. */
  #estimateLogQuantile(probability: number, isUpper: boolean): number {
    const { shape } = this
    // The cube of a normal value is close, unless it is near or below zero. This is Wilson and Hilferty's method.
    const z = getUpperNormalQuantile(probability)
    const spread = 1 / (9 * shape)
    const root = 1 - spread + (isUpper ? z : -z) * Math.sqrt(spread)
    if (root > 0.3) return Math.log(shape) + 3 * Math.log(root)
    // Near zero the lower tail is xᵃ / Γ(a + 1).
    return isUpper ? 0 : (Math.log(probability) + this.#logGamma() + Math.log(shape)) / shape
  }

  /** Gets the natural logarithm of `Γ(shape)`. */
  #logGamma(): number {
    const { shape } = this
    return shape * (Math.log(shape) - 1) - Math.log(shape) / 2 + LOG_SQRT_TWO_PI + this.#stirlingError
  }

  /** Gets the rate times `x`, less the shape. Rounding the product first would lose digits near the mean. */
  #getExcess(x: number): number {
    return this.rate * x - this.shape + roundingOfProduct(this.rate, x)
  }

  /** Gets the natural logarithm of `zᵃ exp(-z) / Γ(a)` over `√(a / 2π)`, where `z` is the rate times `x`. */
  #getExponent(x: number, excess: number): number {
    const { shape, rate } = this
    const ratio = excess / shape
    const logarithm = logRatio(rate, x, shape)
    // The ratio can be too large for a number when the excess isn't.
    const exponent = ratio < Infinity ? -shape * deviance(ratio, logarithm) : shape * logarithm - excess
    return exponent - this.#stirlingError
  }
}

/**
 * Gets the gamma tail divided by the density times the argument, where `events` is the argument times the rate
 * and `excess` is its difference from the shape. The noncentral t also needs this ratio when both round to zero.
 * Use the lower tail below the shape and the upper above it, except near zero where the fraction is slow.
 */
export function gammaIntegral(shape: number, events: number, excess: number, isUpper: boolean): number {
  return shape >= SMALLEST_CURVATURE
    ? isUpper
      ? integrateTail(0, shape, 1, 0, excess, shape)
      : integrateTail(shape, 0, 0, 1, -excess, shape)
    : isUpper
      ? 1 /
        continuedFraction(
          excess + 1,
          (n) => n * (shape - n),
          (n) => excess + 1 + 2 * n,
        )
      : sumSeries((n) => events / (shape + n)) / shape
}
