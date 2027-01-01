// The second derivative of tanh is largest at 4 / (3√3), and the third is 2 at zero. The third derivative of log cosh
// is the second one of tanh.
const LARGEST_TANH_CURVATURE = 4 / (3 * Math.sqrt(3))
const LARGEST_TANH_THIRD_DERIVATIVE = 2

// How far the sums go on each side, and the space between their points.
const RANGE = 9
const SPACING = 0.1

/**
 * A normal curve that two numbers bend, which is the shape of ability that a fit in .NET can estimate.
 *
 * The logarithm of the density at `z` is `-z² / 2 + tilt tanh(z) + split log(cosh(z))`, plus a constant. With both
 * numbers at 0 this is the normal curve. In general the mean isn't 0 and the standard deviation isn't 1.
 */
export class BentNormal {
  readonly mean: number
  readonly standardDeviation: number
  readonly #tilt: number
  readonly #split: number

  /**
   * @param tilt - A number from -10 to 10.
   * @param split - A number from -10 to 6.
   */
  constructor(tilt: number, split: number) {
    this.#tilt = tilt
    this.#split = split

    // A positive split moves the two ends of the curve outward by as much.
    const half = Math.ceil((RANGE + Math.max(split, 0)) / SPACING)
    const points = Array.from({ length: 2 * half + 1 }, (_, i) => (i - half) * SPACING)
    const weights = points.map((z) => Math.exp(this.getBend(z) - (z * z) / 2))
    const total = sum(weights)
    const mean = sum(points.map((z, i) => z * (weights[i] ?? 0))) / total
    this.mean = mean
    this.standardDeviation = Math.sqrt(sum(points.map((z, i) => (z - mean) ** 2 * (weights[i] ?? 0))) / total)
  }

  /** The largest size of the slope that the two numbers add to the logarithm of the density. */
  get largestSlope(): number {
    return Math.abs(this.#tilt) + Math.abs(this.#split)
  }

  /** The largest size of the second derivative of the logarithm of the density. */
  get largestCurvature(): number {
    return 1 + LARGEST_TANH_CURVATURE * Math.abs(this.#tilt) + Math.abs(this.#split)
  }

  /** The largest size of the third derivative of the logarithm of the density. */
  get largestThirdDerivative(): number {
    return LARGEST_TANH_THIRD_DERIVATIVE * Math.abs(this.#tilt) + LARGEST_TANH_CURVATURE * Math.abs(this.#split)
  }

  /** Gets what the two numbers add to the logarithm of the density. */
  getBend(z: number): number {
    const logCosh = Math.abs(z) + Math.log1p(Math.exp(-2 * Math.abs(z))) - Math.LN2
    return this.#tilt * Math.tanh(z) + this.#split * logCosh
  }

  /** Gets the first two derivatives of what the two numbers add. */
  getBendDerivatives(z: number): { readonly slope: number; readonly curvature: number } {
    const tanh = Math.tanh(z)
    const tanhSlope = 1 / Math.cosh(z) ** 2
    return {
      slope: this.#tilt * tanhSlope + this.#split * tanh,
      curvature: tanhSlope * (this.#split - 2 * this.#tilt * tanh),
    }
  }
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0)
}
