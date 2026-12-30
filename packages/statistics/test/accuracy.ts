import { expect } from 'vitest'
import {
  BetaDistribution,
  type ContinuousDistribution,
  GammaDistribution,
  NormalDistribution,
  StudentTDistribution,
} from '../src/index.ts'

/** The largest relative error of a number that is rounded once. All limits here are in steps of this size. */
export const STEP = 2 ** -53

/** Creates a distribution from its name and parameters in the test data, or gives nothing if this package has none. */
export function create(name: string): ContinuousDistribution | undefined {
  const [kind = '', ...parameters] = name.split(' ')
  const [first = NaN, second = NaN, third = NaN] = parameters.map(Number)
  switch (kind) {
    case 'Normal':
      return parameters.length === 0 ? new NormalDistribution() : new NormalDistribution(first, second)
    case 'StudentT':
      return parameters.length === 1 ? new StudentTDistribution(first) : new StudentTDistribution(first, second, third)
    case 'MovedStudentT':
      return new StudentTDistribution(first, second, third)
    case 'Gamma':
      return new GammaDistribution(first, second)
    case 'ChiSquared':
      return new GammaDistribution(first / 2, 0.5)
    case 'Beta':
      return new BetaDistribution(first, second)
    default:
      return undefined
  }
}

/**
 * Gets the error to allow in a probability, a density or a quantile. These are the limits of the .NET tests.
 *
 * The exponent of a small probability has its own rounding, which grows with its logarithm. With a shape below a half, a
 * tail of a few hundredths can be 1 minus the other, which loses a digit or two.
 */
export function getLimit(distribution: ContinuousDistribution, probability: number): number {
  const isSubtracted =
    (distribution instanceof GammaDistribution && distribution.shape < 0.5) ||
    (distribution instanceof BetaDistribution && Math.min(distribution.alpha, distribution.beta) < 0.5)
  return (isSubtracted ? 200 : 64) + 4 * Math.abs(Math.log(probability))
}

/** Gets how much the rounding of `x` can change the smaller tail. */
export function getCondition(
  distribution: ContinuousDistribution,
  x: number,
  density: number,
  smallerTail: number,
): number {
  const location = distribution instanceof StudentTDistribution ? distribution.location : 0
  // At 0 or at infinity there is no rounding, and the product isn't a number.
  return (2 * Math.max(Math.abs(x), Math.abs(x - location)) * density) / smallerTail || 0
}

/** Checks that a number is within a relative error of another, in steps. One that is 0 or not finite must be the same. */
export function expectClose(actual: number, expected: number, limit: number, what: string): void {
  if (expected === 0 || !Number.isFinite(expected)) {
    expect(actual + 0, what).toBe(expected + 0)
    return
  }
  // The smallest numbers have few digits, so one can be a unit out.
  const error = Math.max(Math.abs(actual - expected) - Number.MIN_VALUE, 0)
  expect(
    error / Math.abs(expected) / STEP,
    `the steps between ${what}, ${actual}, and ${expected}`,
  ).toBeLessThanOrEqual(limit)
}

/** Checks that a number is within a difference of another. One that isn't finite must be the same. */
export function expectNear(actual: number, expected: number, difference: number, what: string): void {
  if (!Number.isFinite(expected)) {
    expect(actual, what).toBe(expected)
    return
  }
  const error = Math.max(Math.abs(actual - expected) - Number.MIN_VALUE, 0)
  expect(error, `the difference between ${what}, ${actual}, and ${expected}`).toBeLessThanOrEqual(difference)
}
