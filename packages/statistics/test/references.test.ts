// Checks this package against values that axiotypic-dotnet calculates with at least 50 digits, without its own code.
import { describe, expect, test } from 'vitest'
import references from '../../../test-data/axiotypic-dotnet/distributions.json' with { type: 'json' }
import { NormalDistribution, StudentTDistribution } from '../src/index.ts'
import { create, expectClose, getCondition, getLimit, STEP } from './accuracy.ts'

const cases = references.distributions.flatMap((reference) => {
  const distribution = create(reference.name)
  return distribution === undefined ? [] : [{ ...reference, distribution }]
})

test('the references cover each distribution', () => {
  const kinds = Map.groupBy(cases, ({ distribution }) => distribution.constructor.name)
  expect(Object.fromEntries([...kinds].map(([name, { length }]) => [name, length]))).toEqual({
    NormalDistribution: 1,
    GammaDistribution: 23,
    StudentTDistribution: 18,
    BetaDistribution: 11,
  })
})

describe.each(cases)('$name', ({ distribution, points, quantiles, logDensities }) => {
  test('gives the probability on each side', () => {
    for (const { argument, density, lower, upper } of points) {
      const smaller = Math.min(lower, upper)
      const limit =
        distribution instanceof NormalDistribution
          ? 6
          : getLimit(distribution, smaller) + getCondition(distribution, argument, density, smaller)
      expectClose(distribution.cumulativeProbability(argument), lower, limit, `the lower probability at ${argument}`)
      expectClose(distribution.upperProbability(argument), upper, limit, `the upper probability at ${argument}`)
    }
  })

  test('gives the logarithm of the probability on each side', () => {
    for (const { argument, density, lower, upper } of points) {
      const smaller = Math.min(lower, upper)
      const limit = getLimit(distribution, smaller) + getCondition(distribution, argument, density, smaller)
      // An error here is a relative error in the probability.
      const [logLower, logUpper] = [
        distribution.logCumulativeProbability(argument),
        distribution.logUpperProbability(argument),
      ]
      expect(Math.abs(logLower - Math.log(lower)) / STEP, `lower at ${argument}`).toBeLessThanOrEqual(limit)
      expect(Math.abs(logUpper - Math.log(upper)) / STEP, `upper at ${argument}`).toBeLessThanOrEqual(limit)
    }
  })

  test('gives the density', () => {
    for (const { argument, density, lower, upper } of points) {
      const smaller = Math.min(lower, upper)
      const limit =
        distribution instanceof NormalDistribution
          ? 6
          : getLimit(distribution, smaller) + getCondition(distribution, argument, density, smaller)
      expectClose(distribution.density(argument), density, limit, `the density at ${argument}`)
    }
  })

  test('gives the logarithm of the density, also where the density is out of range', () => {
    for (const { argument, logDensity } of [...points, ...logDensities]) {
      const error = Math.abs(distribution.logDensity(argument) - logDensity)
      expect(error / STEP / (1 + Math.abs(logDensity)), `at ${argument}`).toBeLessThanOrEqual(32)
    }
  })

  test('gives the quantiles', () => {
    for (const { probability, upper, value, slope } of quantiles) {
      // Near the center the quantile comes from the probability between it and the center.
      const isCentral =
        probability > 0.25 &&
        (distribution instanceof NormalDistribution || distribution instanceof StudentTDistribution)
      const steepness = isCentral ? (slope * 2 * probability) / (1 - 2 * probability) : slope
      const actual = upper ? distribution.upperQuantile(probability) : distribution.quantile(probability)
      const limit = getLimit(distribution, probability) / steepness + 16
      expect(limit, 'the limit').toBeLessThan(1e5)
      expectClose(actual, value, limit, `the ${upper ? 'upper' : 'lower'} quantile of ${probability}`)
    }
  })
})

test.each([
  ['Normal', 0.975, 1.96],
  ['Normal', 0.995, 2.576],
  ['StudentT 1', 0.975, 12.706],
  ['StudentT 10', 0.975, 2.228],
  ['StudentT 30', 0.95, 1.697],
  ['ChiSquared 1', 0.95, 3.841],
  ['ChiSquared 10', 0.95, 18.307],
])('%s gives the quantile of %d in printed tables', (name, probability, expected) => {
  expect(Math.abs((create(name)?.quantile(probability) ?? NaN) - expected)).toBeLessThan(0.00051)
})
