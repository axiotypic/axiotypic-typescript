import type { PositiveTail } from './continuous-distribution.ts'
import {
  continuedFraction,
  deviance,
  integrateTail,
  logRatio,
  roundingOfProduct,
  SMALLEST_CURVATURE,
  SQRT_TWO_PI,
  stirlingError,
} from './special-functions.ts'

/** The regularized incomplete beta function for one pair of shapes. */
export class BetaFunction {
  readonly #a: number
  readonly #b: number

  /** What to multiply the exponential of `getExponent` by, to get `xᵃ yᵇ / B(a, b)`. */
  readonly scale: number

  constructor(a: number, b: number) {
    this.#a = a
    this.#b = b
    const correction = stirlingError(a + b) - stirlingError(a) - stirlingError(b)
    this.scale = (Math.exp(correction) * Math.sqrt(a / (a + b)) * Math.sqrt(b)) / SQRT_TWO_PI
  }

  /** Gets `b x - a (1 - x)`. Rounding a product first would lose digits near the mean. */
  getExcess(x: number): number {
    // This is (a + b) x - a. The last term adds back what the sum of the shapes lost, by Knuth's method.
    const [a, b] = [this.#a, this.#b]
    const total = a + b
    const added = total - a
    const lost = a - (total - added) + (b - added)
    return total * x - a + roundingOfProduct(total, x) + lost * x
  }

  /**
   * Gets the natural logarithm of `xᵃ yᵇ / B(a, b)` over the scale.
   *
   * @param y - `1 - x`.
   * @param excess - `b x - a y`.
   */
  getExponent(x: number, y: number, excess: number): number {
    const [a, b] = [this.#a, this.#b]
    return -a * deviance(excess / a, logRatio(a + b, x, a)) - b * deviance(-excess / b, logRatio(a + b, y, b))
  }

  /**
   * Gets the probability on one side of `x`. Its slope is the one for `x / y`.
   *
   * @param x - A number between 0 and 1.
   * @param y - `1 - x`.
   * @param excess - `b x - a y`.
   */
  getTail(x: number, y: number, excess: number): PositiveTail {
    const [a, b, scale] = [this.#a, this.#b, this.scale]
    const exponent = this.getExponent(x, y, excess)

    // Near the mean of a narrow distribution the fraction can take thousands of steps.
    const curvature = a * y * y + b * x * x
    if (curvature >= SMALLEST_CURVATURE) {
      const integral =
        excess > 0 ? integrateTail(b, a, y, x, excess, curvature) : integrateTail(a, b, x, y, -excess, curvature)
      return { isUpper: excess > 0, exponent, factor: scale * integral, slope: 1 / integral }
    }

    // The fraction ends soon for an argument on its own side of the mean. Close to an end with a small shape, the fraction
    // for the other side ends sooner.
    const isUpper = excess > 0 ? !isCloseToEnd(a, b, x) : isCloseToEnd(b, a, y)
    const fraction = isUpper ? getFraction(b, a, y, excess) : getFraction(a, b, x, -excess)
    return { isUpper, exponent, factor: scale / fraction, slope: fraction }
  }
}

/**
 * Gets whether a share is so near zero, for its shape, that the fraction beyond it is slow. 1 minus the other tail is then
 * accurate enough. With a shape under a half the tail beyond is small sooner, so that would lose digits further out.
 */
function isCloseToEnd(shape: number, otherShape: number, share: number): boolean {
  const limit = shape < 0.5 ? 0.04 : 1
  return shape < 1 && otherShape * share < limit && share < limit / 2
}

/** Evaluates the even part of the continued fraction in DLMF 8.17.22, where the shortfall is `a (1 - x) - b x`. */
function getFraction(a: number, b: number, x: number, shortfall: number): number {
  return continuedFraction(
    (a * (shortfall + 1)) / (a + 1),
    (m) => {
      const odd = a + 2 * m - 1
      return ((a + m - 1) / odd) * ((a + b + m - 1) / odd) * m * (b - m) * x * x
    },
    (m) => {
      const odd = a + 2 * m - 1
      return m + (m * (b - m) * x) / odd + ((a + m) / (odd + 2)) * (shortfall + 1 + m * (2 - x))
    },
  )
}
