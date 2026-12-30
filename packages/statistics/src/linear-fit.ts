import { type Interval, requireLevel } from './continuous-distribution.ts'
import { divide, readNumbers, squareRoot, sum, sumProducts, toExact, toNumber } from './exact-numbers.ts'
import { StudentTDistribution } from './student-t-distribution.ts'

/**
 * The straight line `y = intercept + slope x` that is closest to some points, by least squares.
 *
 * If a coordinate is missing or infinite, every number but the degrees of freedom is `NaN`.
 *
 * The standard errors and intervals are right only if the distances of the points from the true line are independent, and
 * normally distributed with the same standard deviation. In a running total they aren't independent. With two points
 * nothing shows how far points are from the line, so the standard errors and the ends of the intervals are `NaN`.
 */
export interface LinearFit {
  /** How much `y` changes for each unit of `x`. */
  readonly slope: number

  /** The height of the line where `x` is 0, which can be far from the points. */
  readonly intercept: number
  readonly slopeStandardError: number
  readonly interceptStandardError: number

  /** The estimate of the standard deviation of the points around the true line. */
  readonly residualStandardDeviation: number

  /** The number of points less two. */
  readonly degreesOfFreedom: number

  /**
   * Gets the confidence interval for the slope. Its ends are `NaN` if the slope is too large for a number.
   *
   * @param level - How often such an interval holds the true slope, which is 0.95 if you give none.
   * @throws RangeError - The level isn't between 0 and 1, or is one of them.
   */
  readonly getSlopeInterval: (level?: number) => Interval

  /**
   * Gets the confidence interval for the intercept. Its ends are `NaN` if the intercept is too large for a number.
   *
   * @param level - How often such an interval holds the true intercept, which is 0.95 if you give none.
   * @throws RangeError - The level isn't between 0 and 1, or is one of them.
   */
  readonly getInterceptInterval: (level?: number) => Interval
}

/**
 * Fits a straight line to points, such as readings over time.
 *
 * @param x - Where the points are, such as the days since the first reading, in any order. A missing one is `null` or `NaN`.
 * @param y - The value of each point. A missing one is `null` or `NaN`.
 * @throws RangeError - The lists have different lengths or fewer than two points, or every `x` is the same.
 */
export function fitLine(x: Iterable<number | null>, y: Iterable<number | null>): LinearFit {
  const [xValues, yValues] = [readNumbers(x), readNumbers(y)]
  const count = xValues.length
  if (yValues.length !== count) throw new RangeError('There must be as many values of x as of y.')
  if (count < 2) throw new RangeError('A line needs at least two points.')
  if (![xValues, yValues].every((numbers) => numbers.every(Number.isFinite))) {
    return createFit(NaN, NaN, NaN, NaN, NaN, count - 2)
  }

  const exactX = toExact(xValues)
  const exactY = toExact(yValues)
  const n = BigInt(count)
  const [sumX, sumY] = [sum(exactX.multiples), sum(exactY.multiples)]
  const squaresX = sumProducts(exactX.multiples, exactX.multiples)
  const products = sumProducts(exactX.multiples, exactY.multiples)

  // Each is the count times a sum of squares or products of the distances from the means.
  const spreadX = n * squaresX - sumX * sumX
  const spreadY = n * sumProducts(exactY.multiples, exactY.multiples) - sumY * sumY
  const spreadXY = n * products - sumX * sumY
  if (spreadX === 0n) throw new RangeError('At least two values of x must be different.')

  const getCoefficient = (numerator: bigint, exponent: number): number => toNumber(divide(numerator, spreadX, exponent))
  const slope = getCoefficient(spreadXY, exactY.exponent - exactX.exponent)
  const intercept = getCoefficient(sumY * squaresX - sumX * products, exactY.exponent)

  // This is the sum of the squared distances from the line, times the count and spreadX.
  const residuals = spreadX * spreadY - spreadXY * spreadXY
  const divisor = BigInt(count - 2) * spreadX
  const getError = (numerator: bigint, factor: bigint, exponent: number): number =>
    count === 2 ? NaN : toNumber(squareRoot(divide(numerator, factor * divisor, 2 * exponent)))
  return createFit(
    slope,
    intercept,
    getError(residuals, spreadX, exactY.exponent - exactX.exponent),
    getError(residuals * squaresX, n * spreadX, exactY.exponent),
    getError(residuals, n, exactY.exponent),
    count - 2,
  )
}

function createFit(
  slope: number,
  intercept: number,
  slopeStandardError: number,
  interceptStandardError: number,
  residualStandardDeviation: number,
  degreesOfFreedom: number,
): LinearFit {
  return {
    slope,
    intercept,
    slopeStandardError,
    interceptStandardError,
    residualStandardDeviation,
    degreesOfFreedom,
    getSlopeInterval: (level = 0.95) => getConfidenceInterval(slope, slopeStandardError, degreesOfFreedom, level),
    getInterceptInterval: (level = 0.95) =>
      getConfidenceInterval(intercept, interceptStandardError, degreesOfFreedom, level),
  }
}

function getConfidenceInterval(
  estimate: number,
  standardError: number,
  degreesOfFreedom: number,
  level: number,
): Interval {
  requireLevel(level)
  if (!Number.isFinite(estimate) || Number.isNaN(standardError)) return { lower: NaN, upper: NaN }
  if (standardError === 0 || standardError === Infinity) {
    return { lower: estimate - standardError, upper: estimate + standardError }
  }
  return new StudentTDistribution(degreesOfFreedom, estimate, standardError).getInterval(level)
}
