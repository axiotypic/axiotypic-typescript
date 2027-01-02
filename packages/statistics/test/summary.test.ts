import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import nist from '../../../test-data/axiotypic-dotnet/nist_univariate.json' with { type: 'json' }
import dotnet from '../../../test-data/recorded/samples.json' with { type: 'json' }
import { getQuantile, summarize } from '../src/index.ts'
import { expectClose, expectNear, STEP } from './accuracy.ts'

const { MAX_VALUE, MIN_VALUE } = Number

describe.each(nist.cases)('NIST $name', ({ y, mean, standardDeviation }) => {
  const summary = summarize(y)

  // The test data gives the digits to expect, from the rounding of the values and of the certified result.
  test.each([
    ['mean', summary.mean, mean],
    ['standard deviation', summary.standardDeviation, standardDeviation],
  ] as const)('has the certified %s', (_, actual, { certified, digits }) => {
    expect(Math.abs(actual - certified)).toBeLessThanOrEqual(10 ** -digits * Math.abs(certified))
  })
})

describe.each(dotnet.samples)('.NET: $name', (sample) => {
  // JSON has no number for NaN and the infinities, so .NET writes them as text.
  const values = sample.values.map(Number)
  const expected = Object.fromEntries(Object.entries(sample.summary).map(([name, value]) => [name, Number(value)]))
  const actual = summarize(values)

  test('has the same quantiles', () => {
    expect(actual.count).toBe(expected['count'])
    expectClose(actual.minimum, expected['minimum'] ?? 0, 0, 'the minimum')
    expectClose(actual.lowerQuartile, expected['lowerQuartile'] ?? 0, 2, 'the lower quartile')
    expectClose(actual.median, expected['median'] ?? 0, 2, 'the median')
    expectClose(actual.upperQuartile, expected['upperQuartile'] ?? 0, 2, 'the upper quartile')
    expectClose(actual.maximum, expected['maximum'] ?? 0, 0, 'the maximum')
    for (const [probability = NaN, value = NaN] of sample.quantiles.map((row) => row.map(Number))) {
      expectClose(getQuantile(values, probability), value, 2, `the quantile at ${probability}`)
    }
  })

  test('has the same mean and spread', () => {
    // .NET rounds each sum, and here only the result is rounded. Values that nearly cancel leave that error in the mean.
    const largest = Math.max(...values.map(Math.abs))
    expectNear(actual.mean, expected['mean'] ?? 0, (4 + values.length / 4) * STEP * largest, 'the mean')
    expectClose(actual.variance, expected['variance'] ?? 0, 16 + 4 * values.length, 'the variance')
    const deviation = expected['standardDeviation'] ?? 0
    expectClose(actual.standardDeviation, deviation, 16 + 4 * values.length, 'the standard deviation')
  })
})

describe('summarize', () => {
  test('rounds each result once', () => {
    // Added as numbers, the first two sums are 0 and 0.30000000000000004.
    expect(summarize([1e16, 1, -1e16]).mean).toBe(1 / 3)
    expect(summarize([0.1, 0.2, 0.3]).mean).toBe(0.2)
    expect(summarize([MAX_VALUE, MAX_VALUE]).mean).toBe(MAX_VALUE)
    expect(summarize([MIN_VALUE, MIN_VALUE]).mean).toBe(MIN_VALUE)
    expect(summarize([1e9, 1e9 + 1, 1e9 + 2]).variance).toBe(1)
  })

  test('rounds a result among the smallest numbers once', () => {
    // These have fewer than 53 bits. A mean a third of a unit above x rounds to x, unless it's rounded to 53 bits first.
    const x = 2 ** 51 + 1
    expect(summarize([x, x, x + 1].map((units) => units * MIN_VALUE)).mean).toBe(x * MIN_VALUE)
    expect(summarize([-x, -x, -x - 1].map((units) => units * MIN_VALUE)).mean).toBe(-x * MIN_VALUE)
    // Halfway between two numbers, the even one is right.
    expect(summarize([x, x + 1].map((units) => units * MIN_VALUE)).mean).toBe((x + 1) * MIN_VALUE)
    expect(summarize([x + 1, x + 2].map((units) => units * MIN_VALUE)).mean).toBe((x + 1) * MIN_VALUE)
    // This mean is just below the point halfway between the largest number with fewer bits and the smallest with 53.
    const [below, normal] = [2 ** 52 - 1, 2 ** 52]
    expect(summarize([below, below, below, normal, normal].map((units) => units * MIN_VALUE)).mean).toBe(
      below * MIN_VALUE,
    )
  })

  test('has the right last digit in a standard deviation', () => {
    // The variance is 133/3. If that is rounded first, its root is one digit out.
    expect(summarize([0, 1, 12]).standardDeviation).toBe(6.6583281184793925)
    expect(Math.sqrt(133 / 3)).not.toBe(6.6583281184793925)
  })

  test('has a standard deviation where the variance is out of range', () => {
    expect(summarize([-1e200, 0, 1e200])).toMatchObject({ variance: Infinity, standardDeviation: 1e200 })
    expect(summarize([-1e-200, 0, 1e-200])).toMatchObject({ variance: 0, standardDeviation: 1e-200 })
  })

  test('has no spread for one value', () => {
    const { variance, standardDeviation, ...others } = summarize([7])
    expect([variance, standardDeviation]).toEqual([NaN, NaN])
    expect(others).toEqual({ count: 1, mean: 7, minimum: 7, lowerQuartile: 7, median: 7, upperQuartile: 7, maximum: 7 })
  })

  test.each([null, NaN])('counts a missing value of %s, and gives nothing else', (missing) => {
    const { count, ...others } = summarize([1, missing, 3])
    expect(count).toBe(3)
    expect(new Set(Object.values(others))).toEqual(new Set([NaN]))
    expect(getQuantile([1, missing, 3], 0)).toBeNaN()
  })

  test('reads any iterable, and leaves an array as it is', () => {
    const values = [3, 1, 2]
    expect(summarize(new Set(values))).toEqual(summarize(values))
    expect(summarize(Float32Array.from(values))).toEqual(summarize(values))
    expect(values).toEqual([3, 1, 2])
    const typed = Float64Array.from(values)
    expect(getQuantile(typed, 0.5)).toBe(2)
    expect(summarize(typed).mean).toBe(2)
    expect([...typed]).toEqual(values)
  })

  test('rejects a sample without values', () => {
    expect(() => summarize([])).toThrow(RangeError)
    expect(() => getQuantile([], 0.5)).toThrow(RangeError)
  })

  test('is exact for whole numbers', async () => {
    const whole = fc.array(fc.integer({ min: -1000, max: 1000 }), { minLength: 2, maxLength: 50 })
    await fc.assert(
      fc.property(whole, fc.integer({ min: -1e9, max: 1e9 }), (values, distance) => {
        const count = values.length
        const total = values.reduce((a, b) => a + b)
        const squares = values.reduce((a, b) => a + b * b, 0)
        const { mean, variance } = summarize(values)
        expect(mean + 0).toBe(total / count + 0)
        // Both parts of the ratio are whole numbers that are exact.
        expect(variance).toBe((count * squares - total * total) / (count * (count - 1)))
        expect(summarize(values.map((x) => x + distance)).variance).toBe(variance)
      }),
    )
  })
})

describe('getQuantile', () => {
  test('interpolates between values', () => {
    expect(getQuantile([40, 10, 30, 20], 0.25)).toBe(17.5)
    expect(getQuantile([0, 1], 0.3)).toBe(0.3)
    expect(getQuantile([-MAX_VALUE, MAX_VALUE], 0.75)).toBe(MAX_VALUE / 2)
  })

  test('stays between the values on each side, and never falls', async () => {
    const values = fc.array(fc.double({ noNaN: true }), { minLength: 1, maxLength: 20 })
    const probability = fc.double({ min: 0, max: 1, noNaN: true })
    await fc.assert(
      fc.property(values, probability, probability, (sample, p, q) => {
        const [lower, upper] = [getQuantile(sample, Math.min(p, q)), getQuantile(sample, Math.max(p, q))]
        // Halfway between the two infinities there is no number.
        fc.pre(!Number.isNaN(lower) && !Number.isNaN(upper))
        expect(lower).toBeLessThanOrEqual(upper)
        expect(lower).toBeGreaterThanOrEqual(Math.min(...sample))
        expect(upper).toBeLessThanOrEqual(Math.max(...sample))
      }),
    )
  })

  test.each([-0.1, 1.1, NaN, '0.5' as unknown as number])('rejects a probability of %s', (probability) => {
    expect(() => getQuantile([1, 2], probability)).toThrow(RangeError)
  })
})
