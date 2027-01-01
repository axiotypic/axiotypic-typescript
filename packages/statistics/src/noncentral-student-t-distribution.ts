import {
  ContinuousDistribution,
  NOTHING_ABOVE,
  NOTHING_BELOW,
  requireBetween,
  solvePositive,
  type Tail,
} from './continuous-distribution.ts'
import { GammaDistribution, gammaIntegral } from './gamma-distribution.ts'
import { getNormalTail, getScaledNormalTail, getUpperNormalQuantile } from './normal-functions.ts'
import { deviance, LOG_SQRT_TWO_PI, scaledExp, SQRT_TWO_PI, stirlingError } from './special-functions.ts'

/**
 * The distribution of a t statistic when the true difference is `noncentrality` standard errors.
 * Use the population standard deviation to work out this standard error. The test itself estimates it from the sample.
 *
 * If Z is standard normal and V is an independent chi-squared value with ν degrees of freedom, the statistic
 * is (Z + δ) / S, where δ is the noncentrality and S = √(V / ν). At δ = 0 this gives Student's t distribution.
 */
export class NoncentralStudentTDistribution extends ContinuousDistribution {
  readonly degreesOfFreedom: number
  readonly noncentrality: number
  /** The mean, or `NaN` for 1 degree of freedom or fewer. */
  readonly mean: number
  /** Infinite for 2 degrees of freedom or fewer, and `NaN` for 1 or fewer. */
  readonly variance: number
  readonly standardDeviation: number
  readonly minimum: number = -Infinity
  readonly maximum: number = Infinity
  // Density of ln(S) at zero.
  readonly #center: number

  /**
   * @param degreesOfFreedom - The degrees of freedom, from 0.01 to 1e15, which can be a fraction.
   * @param noncentrality - The true difference in standard errors, from -1e15 to 1e15.
   * @throws RangeError - A parameter isn't valid.
   */
  constructor(degreesOfFreedom: number, noncentrality: number) {
    super()
    const n = requireBetween(degreesOfFreedom, 'degrees of freedom', 0.01, 1e15)
    this.degreesOfFreedom = n
    this.noncentrality = requireBetween(noncentrality, 'noncentrality', -1e15, 1e15)
    const error = stirlingError(n / 2)
    this.#center = Math.sqrt(n / Math.PI) * Math.exp(-error)
    const ratio = n > 1 ? meanRatio(n, error) : NaN
    this.mean = noncentrality * ratio
    this.variance = n > 2 ? n / (n - 2) + noncentrality ** 2 * reciprocalVariance(n, ratio) : n > 1 ? Infinity : NaN
    this.standardDeviation = Math.sqrt(this.variance)
  }

  density(x: number): number {
    if (!Number.isFinite(x)) return Number.isNaN(x) ? NaN : 0
    const peak = this.#densityPeak(x)
    return scaledExp(peak.exponent, ((this.#center * peak.area()) / SQRT_TWO_PI) * peak.scale)
  }

  logDensity(x: number): number {
    if (!Number.isFinite(x)) return Number.isNaN(x) ? NaN : -Infinity
    const peak = this.#densityPeak(x)
    return peak.exponent + peak.logScale + Math.log(this.#center * peak.area()) - LOG_SQRT_TWO_PI
  }

  #densityPeak(x: number): Peak {
    return new Peak(this.degreesOfFreedom, x < 0 ? -this.noncentrality : this.noncentrality, Math.abs(x), 1)
  }

  /** @internal */
  protected getTail(x: number): Tail {
    if (!Number.isFinite(x)) return x > 0 ? NOTHING_ABOVE : NOTHING_BELOW
    // The sign depends only on Z + δ. A cutoff this small is indistinguishable from zero even at |δ| = 1e15.
    if (Math.abs(x) < 1e-300) {
      const [exponent, factor] = getNormalTail(Math.abs(this.noncentrality))
      return { isUpper: this.noncentrality < 0, exponent, factor }
    }
    const delta = x < 0 ? -this.noncentrality : this.noncentrality
    const tail = this.#positiveTail(Math.abs(x), delta)
    return x < 0 ? { ...tail, isUpper: !tail.isUpper } : tail
  }

  /** @internal */
  protected getQuantile(probability: number, isUpper: boolean): number {
    if (probability === 0) return isUpper ? Infinity : -Infinity
    // Reflect a lower quantile. The normal numerator tells us which side of zero the answer lies on.
    const delta = isUpper ? this.noncentrality : -this.noncentrality
    const above = getUpperNormalQuantile(probability) + delta
    if (above === 0) return 0
    const positive = above > 0
    const shift = positive ? delta : -delta
    const start = Math.log(Math.max(Math.abs(above), 1e-3))
    const value = solvePositive(probability, positive, start, (x) => {
      const density = new Peak(this.degreesOfFreedom, shift, x, 1)
      const tail = this.#positiveTail(x, shift, density)
      // The slope in logarithms is x times the density over the tail. Cancel the common exponential first.
      const factor = ((this.#center * density.area()) / SQRT_TWO_PI) * density.product
      const slope = scaledExp(density.exponent - tail.exponent, factor / tail.factor)
      return { ...tail, slope }
    })
    return isUpper === positive ? value : -value
  }

  #positiveTail(x: number, delta: number, density?: Peak): Tail {
    const n = this.degreesOfFreedom
    // Integrate over the narrower of the two variables so the other probability changes slowly.
    // With few degrees of freedom S has a long tail towards zero, so integrate over the numerator.
    const overScale = n >= 4 && x * x < 2 * n
    const peak = overScale ? new Peak(n, delta, x, 0) : (density ?? new Peak(n, delta, x, 1))
    const evaluate = (upper: boolean): number =>
      overScale ? overScales(peak, n, this.#center, upper) : overNumerators(peak, n, delta, x, this.#center, upper)

    // Integrate the smaller tail directly. With few degrees of freedom the first guess can be wrong.
    let isUpper = x >= delta
    let factor = evaluate(isUpper)
    if (scaledExp(peak.exponent, factor) > 0.6) {
      isUpper = !isUpper
      factor = evaluate(isUpper)
    }
    return { isUpper, exponent: peak.exponent, factor }
  }
}

// E[1/S] = √(ν / 2) Γ((ν - 1) / 2) / Γ(ν / 2), by Stirling's formula.
function meanRatio(n: number, error: number): number {
  const half = n / 2
  const logRatio = half < 1 ? Math.log((half - 0.5) / half) : Math.log1p(-0.5 / half)
  return Math.exp((half - 1) * logRatio + 0.5 + stirlingError(half - 0.5) - error)
}

// Coefficients of Var(1/S) in powers of 1/ν, from Axiotypic.Statistics.
const EXCESS_VARIANCE = [
  1 / 2,
  15 / 8,
  83 / 16,
  1605 / 128,
  7163 / 256,
  60795 / 1024,
  250819 / 2048,
  8183085 / 32768,
  33204863 / 65536,
  267051345 / 262144,
]

function reciprocalVariance(n: number, ratio: number): number {
  if (n < 60) return n / (n - 2) - ratio * ratio
  // The difference above loses digits as both terms approach 1.
  let result = 0
  for (let i = EXCESS_VARIANCE.length - 1; i >= 0; i--) result = (result + (EXCESS_VARIANCE[i] ?? 0)) / n
  return result
}

/**
 * Integrate a function with one peak over the real line. The steps cover both tails, then halve until two
 * successive refinements agree. A single close pair can occur by chance. See the trapezoidal rule in
 * Trefethen and Weideman (2014), https://doi.org/10.1137/130932132.
 */
function integrate(value: (distance: number) => number, initialStep: number): number {
  let step = initialStep
  const middle = value(0)
  let sum = middle
  function extend(stride: number): number {
    let last = middle
    for (let i = 1; ; i++) {
      const next = value(i * stride)
      sum += next
      if (!Number.isFinite(next) || (next <= last && next <= 1e-18 * sum)) return i
      last = next
    }
  }

  let below = extend(-step)
  let above = extend(step)
  let integral = step * sum
  let change = Infinity
  // For the largest shifts rounding alone can prevent agreement.
  for (let level = 0; level < 10; level++) {
    let between = 0
    for (let i = -below; i < above; i++) between += value((i + 0.5) * step)
    const previous = integral
    integral = (integral + step * between) / 2
    const difference = Math.abs(integral - previous)
    if (difference <= 1e-10 * integral && change <= 1e-5 * integral) break
    change = difference
    step /= 2
    below *= 2
    above *= 2
  }
  return integral
}

/**
 * The peak of sᵐ φ(xs - δ) times the density of ln(S), with m = 1 for the density of T and 0 for a tail mean.
 * Divide the integrand by its height here so that the integral keeps its digits even when the height rounds to zero.
 */
class Peak {
  readonly scale: number
  readonly logScale: number
  readonly product: number
  readonly excess: number
  readonly normal: number
  readonly exponent: number
  readonly scaleCost: number
  readonly step: number
  readonly #power: number
  readonly #square: number

  constructor(n: number, delta: number, x: number, power: 0 | 1) {
    // At the peak q = s √(x² + ν) solves q(q - a) = ν + m.
    this.#power = n + power
    const length = Math.hypot(x, Math.sqrt(n))
    const ratio = x / length
    const a = ratio * delta
    const discriminant = Math.sqrt(a * a + 4 * this.#power)
    const q = a >= 0 ? (a + discriminant) / 2 : (2 * this.#power) / (discriminant - a)
    this.#square = q * q
    this.step = 1 / Math.sqrt(this.#power + this.#square)
    this.scale = q / length
    this.product = ratio * q

    // At the peak (s - 1)(x² + ν + (ν + m)/s) = m + x(δ - x). Use this difference near s = 1.
    // Further away even s itself can be too small for a number.
    const near = this.scale > 0.5 && this.scale < 2
    const shift = near ? (power + x * (delta - x)) / (x * x + n + this.#power / this.scale) : this.scale - 1
    this.excess = shift * (2 + shift)
    this.logScale = near
      ? Math.log1p(shift)
      : this.scale > 1e-300
        ? Math.log(this.scale)
        : Math.log(q) - Math.log(length)
    // At large x, xs - δ loses digits. The peak also satisfies xs(xs - δ) = m - ν(s² - 1).
    this.normal =
      x > Math.sqrt(n) && a > 0
        ? (power - n * this.excess) / this.product
        : near
          ? x - delta + x * shift
          : this.product - delta
    this.scaleCost = (n / 2) * deviance(this.excess, 2 * this.logScale)
    this.exponent = -0.5 * this.normal ** 2 - this.scaleCost
  }

  /** The ratio to the height at the peak at a distance in ln(s). Both terms in the exponent are nonpositive. */
  ratio(distance: number): number {
    const growth = Math.expm1(distance)
    return Math.exp(-this.#power * deviance(growth, distance) - 0.5 * this.#square * growth * growth)
  }

  area(): number {
    return integrate((distance) => this.ratio(distance), this.step)
  }
}

// At S = s the probability above x is the normal tail above xs - δ. On its short side we can combine both
// densities into peak.ratio. On the other side integrate the probability times the density of ln(S) directly.
function overScales(peak: Peak, n: number, center: number, upper: boolean): number {
  const integral = integrate((distance) => {
    const growth = Math.expm1(distance)
    const z = peak.normal + peak.product * growth
    const tail = getScaledNormalTail(Math.abs(z))
    const smallerIsUpper = z > 0
    if (upper === smallerIsUpper) return peak.ratio(distance) * tail
    const excess = peak.excess + (1 + peak.excess) * growth * (2 + growth)
    const exponent = (-n / 2) * deviance(excess, 2 * (peak.logScale + distance))
    return Math.exp(exponent - peak.exponent) * (1 - Math.exp(-0.5 * z * z) * tail)
  }, peak.step)
  return center * integral
}

// Given a positive numerator w, T > x when S² < (w/x)². S² has a gamma distribution with shape and rate ν/2.
function overNumerators(peak: Peak, n: number, delta: number, x: number, center: number, upper: boolean): number {
  const shape = n / 2
  const squaredScale = new GammaDistribution(shape, shape)
  // The density of ln(w) peaks at the positive root of w(w - δ) = 1. The gamma probability moves the peak
  // towards that of the joint density. Start at the higher of the two candidates.
  const root = Math.sqrt(delta * delta + 4)
  const highest = delta >= 0 ? (delta + root) / 2 : 2 / (root - delta)
  const offset = Math.log1p((highest - peak.product) / peak.product)
  const useHighest = value(highest, offset) > value(peak.product, 0)
  const start = useHighest ? highest : peak.product
  const integral = integrate(
    (distance) => value(start + start * Math.expm1(distance), useHighest ? distance + offset : distance),
    useHighest ? 1 / Math.sqrt(1 + start * start) : peak.step,
  )

  // The lower tail includes all negative numerators.
  if (upper) return integral
  const [exponent, factor] = getNormalTail(Math.abs(delta))
  const negative =
    delta > 0
      ? scaledExp(exponent - peak.exponent, factor)
      : (1 - scaledExp(exponent, factor)) * Math.exp(-peak.exponent)
  return integral + negative

  function value(w: number, distance: number): number {
    if (w === 0) return 0
    const ratio = w / x
    const events = shape * ratio * ratio
    if (events === Infinity && !upper) return 0
    if (upper ? ratio <= 1 : events > Math.max(shape, 1)) {
      // Cancel the normal and gamma exponentials against the same peak, even when the square of w / x rounds to zero.
      const growth = Math.expm1(distance)
      const excess =
        shape *
        (Math.abs(distance) < 0.5 ? peak.excess + (1 + peak.excess) * growth * (2 + growth) : (ratio - 1) * (ratio + 1))
      const part = gammaIntegral(shape, events, excess, !upper)
      return ((peak.product * peak.ratio(distance) * center) / (2 * SQRT_TWO_PI)) * part
    }
    const probability = upper
      ? squaredScale.cumulativeProbability(ratio * ratio)
      : squaredScale.upperProbability(ratio * ratio)
    const change = Math.abs(distance) < 1 ? peak.product * Math.expm1(distance) : w - peak.product
    const relative = peak.scaleCost - change * (peak.normal + change / 2)
    return (w * Math.exp(relative) * probability) / SQRT_TWO_PI
  }
}

/** Mean estimate in standard errors, counting estimates with T ≤ x as zero. Requires x ≥ 0 and ν ≥ 1. */
export function getPartialMean(t: NoncentralStudentTDistribution, x: number): number {
  const { degreesOfFreedom: n, noncentrality: delta } = t
  const peak = new Peak(n, delta, x, 0)
  const center = Math.sqrt(n / Math.PI) * Math.exp(-stirlingError(n / 2))
  return delta * t.upperProbability(x) + scaledExp(peak.exponent, (center * peak.area()) / SQRT_TWO_PI)
}

/** Mean estimate in standard errors given T > x, for δ ≤ 0 and x > 0. Both integrals omit the same height, which can round to zero. */
export function getMeanAbove(t: NoncentralStudentTDistribution, x: number): number {
  const peak = new Peak(t.degreesOfFreedom, t.noncentrality, x, 0)
  function sum(mean: boolean): number {
    return integrate((distance) => {
      const product = peak.product + peak.product * Math.expm1(distance)
      const z = product - t.noncentrality
      const tail = SQRT_TWO_PI * getScaledNormalTail(z)
      return peak.ratio(distance) * (mean ? product * tail + meanDistance(z, tail) : tail)
    }, peak.step)
  }
  return sum(true) / sum(false)
}

// Integral of (u - z) φ(u) above z divided by φ(z). Far out, 1 - z Q(z) / φ(z) loses its digits.
// Expand it as 1/z² - 3/z⁴ + 15/z⁶ - … instead.
function meanDistance(z: number, tail: number): number {
  if (z < 30) return 1 - z * tail
  const inverse = 1 / z / z
  let sum = 1
  for (let odd = 21; odd >= 3; odd -= 2) sum = 1 - odd * inverse * sum
  return inverse * sum
}
