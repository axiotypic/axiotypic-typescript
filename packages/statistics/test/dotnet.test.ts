// Checks that this package gives the results that eng/test-data/record-distributions.cs recorded from .NET. The two have
// their own rounding errors, so each limit is twice the one for the references.
import { describe, expect, test } from 'vitest'
import data from '../../../test-data/recorded/distributions.json' with { type: 'json' }
import { type ContinuousDistribution, GammaDistribution, StudentTDistribution } from '../src/index.ts'
import { create, expectClose, getCondition, getLimit } from './accuracy.ts'

// JSON has no number for these, so .NET writes them as text.
const read = (rows: readonly (readonly (number | string)[])[]): number[][] => rows.map((row) => row.map(Number))

function require(name: string): ContinuousDistribution {
  const distribution = create(name)
  if (distribution === undefined) throw new Error(`There is no ${name}.`)
  return distribution
}

describe.each(data.distributions)('$name', ({ name, moments, points, quantiles, intervals, between }) => {
  const distribution = require(name)
  const densities = new Map(read(points).map(([x = NaN, density = NaN]) => [x, density]))

  /** Gets the limit for a quantile, which grows where the probability hardly changes with the value. */
  function getQuantileLimit(probability: number, value: number): number {
    const smaller = Math.min(probability, 1 - probability)
    const slope = (Math.abs(value) * (densities.get(value) ?? distribution.density(value))) / smaller
    // At the ends of the range the value is exact.
    return 2 * (getLimit(distribution, smaller) / slope + 16) || 0
  }

  test('has the same moments and limits', () => {
    const { mean, variance, standardDeviation, minimum, maximum } = distribution
    const [expected = []] = read([moments])
    for (const [i, actual] of [mean, variance, standardDeviation, minimum, maximum].entries()) {
      expectClose(actual, expected[i] ?? NaN, 4, `moment ${i}`)
    }
  })

  test('gives the same densities', () => {
    // The logarithm of the density has that of the rate or the scale as a term, and the others can cancel most of it.
    const unit =
      distribution instanceof GammaDistribution
        ? distribution.rate
        : distribution instanceof StudentTDistribution
          ? distribution.scale
          : 1
    for (const [x = NaN, density = NaN, logDensity = NaN, lower = NaN, upper = NaN] of read(points)) {
      const smaller = Math.min(lower, upper) || Number.MIN_VALUE
      const limit = 2 * (getLimit(distribution, smaller) + getCondition(distribution, x, density, smaller))
      expectClose(distribution.density(x), density, limit, `the density at ${x}`)
      const logLimit = 64 * (1 + (1 + Math.abs(Math.log(unit))) / Math.abs(logDensity))
      expectClose(distribution.logDensity(x), logDensity, logLimit, `the logarithm of the density at ${x}`)
    }
  })

  test('gives the same probabilities', () => {
    for (const [x = NaN, density = NaN, , lower = NaN, upper = NaN] of read(points)) {
      const smaller = Math.min(lower, upper) || Number.MIN_VALUE
      const limit = 2 * (getLimit(distribution, smaller) + getCondition(distribution, x, density, smaller))
      expectClose(distribution.cumulativeProbability(x), lower, limit, `the lower probability at ${x}`)
      expectClose(distribution.upperProbability(x), upper, limit, `the upper probability at ${x}`)
    }
  })

  test('gives the same quantiles', () => {
    for (const [probability = NaN, lower = NaN, upper = NaN] of read(quantiles)) {
      const limits = [getQuantileLimit(probability, lower), getQuantileLimit(probability, upper)] as const
      expectClose(distribution.quantile(probability), lower, limits[0], `the quantile of ${probability}`)
      expectClose(distribution.upperQuantile(probability), upper, limits[1], `the upper quantile of ${probability}`)
    }
  })

  test('gives the same intervals, and the same probabilities between their ends', () => {
    for (const [level = NaN, lower = NaN, upper = NaN] of read(intervals)) {
      const actual = distribution.getInterval(level)
      expectClose(actual.lower, lower, getQuantileLimit((1 - level) / 2, lower), `the lower end of ${level}`)
      expectClose(actual.upper, upper, getQuantileLimit((1 - level) / 2, upper), `the upper end of ${level}`)
    }
    for (const [lower = NaN, upper = NaN, probability = NaN] of read(between)) {
      const condition = [lower, upper].reduce(
        (sum, x) => sum + getCondition(distribution, x, distribution.density(x), probability),
        0,
      )
      const limit = 2 * (getLimit(distribution, probability) / Math.min(probability, 1) + condition)
      expectClose(distribution.probabilityBetween(lower, upper), probability, limit, `from ${lower} to ${upper}`)
    }
  })
})

test.each(data.rejected)('refuses %s without giving the value', (name) => {
  expect(() => create(name)).toThrow(RangeError)
  const [, ...parameters] = name.split(' ')
  expect(() => create(name)).toThrow(/^The [a-z ]+ must be (from [\de.+]+ to [\de.+]+|a (positive )?finite number)\.$/)
  expect(parameters.length).toBeGreaterThan(1)
})
