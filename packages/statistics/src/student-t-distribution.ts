import { BetaFunction } from './beta-function.ts'
import {
  addDistance,
  ContinuousDistribution,
  type Interval,
  requireBetween,
  requireFinite,
  type PositiveTail,
  requirePositive,
  solvePositive,
  standardize,
  type Tail,
} from './continuous-distribution.ts'
import { getUpperNormalQuantile } from './normal-functions.ts'
import { LOG_SQRT_TWO_PI, scaledExp, stirlingError } from './special-functions.ts'

/**
 * Student's t distribution.
 *
 * For n independent observations from a normal population, let s be the sample standard deviation. The difference
 * between the sample mean and the population mean divided by s / √n has this distribution with n - 1 degrees of freedom.
 */
export class StudentTDistribution extends ContinuousDistribution {
  readonly degreesOfFreedom: number

  /** The center, which is also the median. */
  readonly location: number

  /** The unit of the distance from the center. It isn't the standard deviation. */
  readonly scale: number

  /** The location, or `NaN` for 1 degree of freedom or fewer. */
  readonly mean: number

  /** The variance, which is infinite for 2 degrees of freedom or fewer, and `NaN` for 1 or fewer. */
  readonly variance: number

  /** The standard deviation, which is infinite for 2 degrees of freedom or fewer, and `NaN` for 1 or fewer. */
  readonly standardDeviation: number
  readonly minimum: number = -Infinity
  readonly maximum: number = Infinity
  readonly #function: BetaFunction
  readonly #logPeak: number

  /**
   * @param degreesOfFreedom - The degrees of freedom, from 0.01 to 1e15, which can be a fraction.
   * @param location - The center, which is a finite number.
   * @param scale - The unit of the distance from the center, which is a positive finite number.
   * @throws RangeError - A parameter isn't valid.
   */
  constructor(degreesOfFreedom: number, location = 0, scale = 1) {
    super()
    this.degreesOfFreedom = requireBetween(degreesOfFreedom, 'degrees of freedom', 0.01, 1e15)
    this.location = requireFinite(location, 'location')
    this.scale = requirePositive(scale, 'scale')

    const variance =
      degreesOfFreedom > 2 ? degreesOfFreedom / (degreesOfFreedom - 2) : degreesOfFreedom > 1 ? Infinity : NaN
    this.mean = degreesOfFreedom > 1 ? location : NaN
    this.variance = scale * variance * scale
    this.standardDeviation = Math.sqrt(variance) * scale

    // Γ((ν + 1) / 2) / (√(πν) Γ(ν / 2)), by Stirling's formula.
    const half = degreesOfFreedom / 2
    this.#logPeak =
      stirlingError(half + 0.5) - stirlingError(half) + half * Math.log1p(0.5 / half) - 0.5 - LOG_SQRT_TWO_PI
    this.#function = new BetaFunction(half, 0.5)
  }

  density(x: number): number {
    const [t, logarithm] = this.#getDistance(x)
    const distance = Math.abs(x - this.location)
    const root = Math.sqrt(this.degreesOfFreedom)
    // Far from the center, the exponent of the density is that of the tail with one more power of the distance.
    const [exponent, factor, divisor] = this.#isFar(t)
      ? [this.#getFarExponent(logarithm), root, distance]
      : [this.#getExponent(t), 1, this.scale]
    // The division is last, because 1 over a small scale can be too large for a number.
    return exponent > -700 && distance < Infinity
      ? (Math.exp(exponent) * Math.exp(this.#logPeak) * factor) / divisor
      : Math.exp(this.logDensity(x))
  }

  logDensity(x: number): number {
    const [t, logarithm] = this.#getDistance(x)
    const exponent = this.#isFar(t)
      ? this.#getFarExponent(logarithm) * (1 + 1 / this.degreesOfFreedom)
      : this.#getExponent(t)
    return this.#logPeak + exponent - Math.log(this.scale)
  }

  /** @internal */
  protected getTail(x: number): Tail {
    const { isUpper, exponent, factor } = this.#getDistanceTail(...this.#getDistance(x))
    const side = { isUpper: x > this.location }
    return isUpper
      ? { ...side, exponent, factor: factor / 2 }
      : { ...side, exponent: 0, factor: (1 - scaledExp(exponent, factor)) / 2 }
  }

  /** @internal */
  protected getQuantile(probability: number, isUpper: boolean): number {
    // Near the center, the probability between the value and the center keeps the digits that a tail close to a half loses.
    return addDistance(this.location, isUpper ? this.scale : -this.scale, (scale) =>
      probability > 0.25
        ? this.#getDistanceWithin(1 - 2 * probability, scale)
        : this.#getDistanceBeyond(2 * probability, scale),
    )
  }

  /** @internal */
  protected override getCentralInterval(level: number): Interval {
    const getDistance = (scale: number): number =>
      level < 0.5 ? this.#getDistanceWithin(level, scale) : this.#getDistanceBeyond(1 - level, scale)
    return {
      lower: addDistance(this.location, -this.scale, getDistance),
      upper: addDistance(this.location, this.scale, getDistance),
    }
  }

  /** Gets the distance from the center, in units of the scale, and its natural logarithm, which stays in range. */
  #getDistance(x: number): readonly [t: number, logarithm: number] {
    const { location, scale } = this
    const t = Math.abs(standardize(x, location, scale))
    return [t, t < Infinity ? Math.log(t) : Math.log(Math.abs(x / 2 - location / 2)) + Math.LN2 - Math.log(scale)]
  }

  /** Gets the distance that a value is within, with a probability up to a half. It has the sign of the scale. */
  #getDistanceWithin(probability: number, scale: number): number {
    return scale * this.#solveDistance(probability, false, probability / this.#getPeakOfDistance())
  }

  /** Gets the distance that a value is beyond, with a probability up to a half. It has the sign of the scale. */
  #getDistanceBeyond(probability: number, scale: number): number {
    // This is close unless the tail is long, and then it is in the right direction.
    const start = Math.min((1 - probability) / this.#getPeakOfDistance(), getUpperNormalQuantile(probability / 2))
    const t = this.#solveDistance(probability, true, start)
    if (t < Infinity) return scale * t

    // With few degrees of freedom and a small scale, the distance can be in range when it isn't in units of the scale. This
    // far out the tail is a power of it.
    const root = Math.sqrt(this.degreesOfFreedom)
    const logRatio = Math.log(this.#getPeakOfDistance() / root) - Math.log(probability)
    return Math.sign(scale) * Math.exp(logRatio / this.degreesOfFreedom + Math.log(root) + Math.log(Math.abs(scale)))
  }

  /** Finds a distance in units of the scale. */
  #solveDistance(probability: number, isUpper: boolean, start: number): number {
    return solvePositive(probability, isUpper, Math.log(start), (t) => this.#getDistanceTail(t, Math.log(t)))
  }

  /** Gets the density of the distance at the center, which is twice that of the value. */
  #getPeakOfDistance(): number {
    return 2 * Math.exp(this.#logPeak)
  }

  /** Gets the exponent of the density. */
  #getExponent(t: number): number {
    const { degreesOfFreedom } = this
    return (-(degreesOfFreedom + 1) / 2) * Math.log1p((t / degreesOfFreedom) * t)
  }

  /** Gets the exponent of the tail far from the center, which is a power of the distance. */
  #getFarExponent(logarithm: number): number {
    const { degreesOfFreedom } = this
    return -degreesOfFreedom * (logarithm - Math.log(degreesOfFreedom) / 2)
  }

  /** Gets the probability of a distance of more than `t`, or of `t` or less. */
  #getDistanceTail(t: number, logarithm: number): PositiveTail {
    const { degreesOfFreedom } = this
    const root = Math.sqrt(degreesOfFreedom)
    if (this.#isFar(t)) {
      const exponent = this.#getFarExponent(logarithm)
      return { isUpper: true, exponent, factor: this.#getPeakOfDistance() / root, slope: degreesOfFreedom }
    }
    // The density is flat this close to the center, and the square could be too small for a number.
    if (t < 1e-9 * Math.min(1, root)) {
      return { isUpper: false, exponent: 0, factor: this.#getPeakOfDistance() * t, slope: 1 }
    }

    // The further the distance, the smaller this share. The ratio of the two shares goes with the square of the distance.
    const total = degreesOfFreedom + t * t
    const share = degreesOfFreedom / total
    const tail = this.#function.getTail(share, (t * t) / total, (share / 2) * (1 - t) * (1 + t))
    return { ...tail, isUpper: !tail.isUpper, slope: 2 * tail.slope }
  }

  /** Gets whether `1 + t² / ν` rounds to `t² / ν`, so that the density and the tail are powers of `t`. */
  #isFar(t: number): boolean {
    return t > 1e9 * Math.sqrt(this.degreesOfFreedom)
  }
}
