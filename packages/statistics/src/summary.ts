import { requireProbability } from './continuous-distribution.ts'
import { divide, readNumbers, squareRoot, sum, sumProducts, toExact, toNumber } from './exact-numbers.ts'

/** The count, center, spread and range of a sample. If a value is missing, all but the count are `NaN`. */
export interface Summary {
  /** The number of values, which includes the missing ones. */
  readonly count: number
  readonly mean: number

  /**
   * The sample variance, which divides by one less than the count. It is `NaN` for a single value, or if a value is
   * infinite.
   */
  readonly variance: number

  /** The square root of the variance. It can be in range when the variance is too large or too small for a number. */
  readonly standardDeviation: number
  readonly minimum: number

  /** The quantile at 0.25. */
  readonly lowerQuartile: number

  /** The quantile at 0.5. */
  readonly median: number

  /** The quantile at 0.75. */
  readonly upperQuartile: number
  readonly maximum: number
}

/**
 * Summarizes a sample.
 *
 * @param values - The values, in any order. A missing one is `null` or `NaN`.
 * @throws RangeError - There are no values.
 */
export function summarize(values: Iterable<number | null>): Summary {
  const sorted = readSortedSample(values)
  const { mean, variance, standardDeviation } = getMoments(sorted)
  return {
    count: sorted.length,
    mean,
    variance,
    standardDeviation,
    minimum: interpolate(sorted, 0),
    lowerQuartile: interpolate(sorted, 0.25),
    median: interpolate(sorted, 0.5),
    upperQuartile: interpolate(sorted, 0.75),
    maximum: interpolate(sorted, 1),
  }
}

/**
 * Gets the value that a share of a sample is at or below. Between two values it's on the straight line from one to the
 * other, as it is by default in .NET, NumPy and R.
 *
 * @param values - The values, in any order. A missing one is `null` or `NaN`, and gives `NaN`.
 * @param probability - The share, from 0 for the smallest value to 1 for the largest.
 * @throws RangeError - There are no values, or the probability is `NaN` or outside 0 to 1.
 */
export function getQuantile(values: Iterable<number | null>, probability: number): number {
  requireProbability(probability)
  return interpolate(readSortedSample(values), probability)
}

function readSortedSample(values: Iterable<number | null>): Float64Array<ArrayBuffer> {
  const sample = readNumbers(values)
  if (sample.length === 0) throw new RangeError('A sample must have at least one value.')
  sample.sort()
  return sample
}

function getMoments(sorted: Float64Array<ArrayBuffer>): Pick<Summary, 'mean' | 'variance' | 'standardDeviation'> {
  const first = sorted[0] ?? NaN
  const last = sorted.at(-1) ?? NaN
  if (!Number.isFinite(first) || !Number.isFinite(last)) {
    // The sort puts negative infinity first and NaN last. Opposite infinities also give a mean of NaN.
    return { mean: first + last, variance: NaN, standardDeviation: NaN }
  }

  const { multiples, exponent } = toExact(sorted)
  const count = BigInt(sorted.length)
  const total = sum(multiples)
  const mean = toNumber(divide(total, count, exponent))
  if (count === 1n) return { mean, variance: NaN, standardDeviation: NaN }

  const squares = count * sumProducts(multiples, multiples) - total * total
  const variance = divide(squares, count * (count - 1n), 2 * exponent)
  return { mean, variance: toNumber(variance), standardDeviation: toNumber(squareRoot(variance)) }
}

/** Gets the quantile of a sorted sample. */
function interpolate(sorted: Float64Array<ArrayBuffer>, probability: number): number {
  // The sort puts missing values last.
  if (Number.isNaN(sorted.at(-1))) return NaN

  const position = probability * (sorted.length - 1)
  const index = Math.floor(position)
  const lower = sorted[index] ?? NaN
  const upper = sorted[index + 1] ?? lower
  if (position === index || lower === upper) return lower
  if (!Number.isFinite(lower) || !Number.isFinite(upper)) return lower + upper

  const values = toExact(Float64Array.of(lower, upper))
  const {
    multiples: [one = 0n, weight = 0n],
    exponent,
  } = toExact(Float64Array.of(1, position - index))
  return toNumber(divide(sumProducts(values.multiples, [one - weight, weight]), 1n, values.exponent + exponent))
}
