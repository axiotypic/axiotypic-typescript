import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import nist from '../../../test-data/axiotypic-dotnet/nist.json' with { type: 'json' }
import scipy from '../../../test-data/axiotypic-dotnet/regression_normality.json' with { type: 'json' }
import dotnet from '../../../test-data/recorded/samples.json' with { type: 'json' }
import { fitLine, summarize } from '../src/index.ts'
import { expectClose, expectNear, STEP } from './accuracy.ts'

const COEFFICIENTS = ['slope', 'intercept', 'slopeStandardError', 'interceptStandardError'] as const

/** Checks a published result with the limit of the .NET tests. */
function expectPublished(actual: number, expected: number | undefined, what: string): void {
  expect(expected, what).toBeDefined()
  const error = Math.abs(actual - (expected ?? NaN))
  expect(error, what).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(expected ?? NaN)))
}

// The other cases of NIST have a line through the origin, which this package doesn't fit.
describe.each(nist.regression.filter(({ intercept }) => intercept !== undefined))('NIST $name', (reference) => {
  test('has the certified results', () => {
    const fit = fitLine(reference.x, reference.y)
    for (const name of COEFFICIENTS) expectPublished(fit[name], reference[name], name)
    expectPublished(fit.residualStandardDeviation, reference.residualStandardDeviation, 'the standard deviation')
    expect(fit.degreesOfFreedom).toBe(reference.df)
  })
})

describe.each(scipy.regression)('SciPy: $name', (reference) => {
  test('has the same results', () => {
    const fit = fitLine(reference.x, reference.y)
    for (const name of COEFFICIENTS) expectPublished(fit[name], reference[name], name)
    for (const { level, slope, intercept } of reference.intervals) {
      const [ofSlope, ofIntercept] = [fit.getSlopeInterval(level), fit.getInterceptInterval(level)]
      expectPublished(ofSlope.lower, slope[0], `the lower end for the slope at ${level}`)
      expectPublished(ofSlope.upper, slope[1], `the upper end for the slope at ${level}`)
      expectPublished(ofIntercept.lower, intercept[0], `the lower end for the intercept at ${level}`)
      expectPublished(ofIntercept.upper, intercept[1], `the upper end for the intercept at ${level}`)
    }
  })
})

describe.each(dotnet.lines)('.NET: $name', (line) => {
  // JSON has no number for NaN and the infinities, so .NET writes them as text.
  const [x, y] = [line.x.map(Number), line.y.map(Number)]
  const expected = Object.fromEntries(Object.entries(line.fit).map(([name, value]) => [name, Number(value)]))
  const read = (name: string): number => expected[name] ?? 0
  const actual = fitLine(x, y)

  // .NET rounds each sum, and here only the results are rounded. A weak trend is a small difference between sums, and so are
  // the distances from a line that is close to the points. From this correlation, .NET has no rounding in its sums either.
  const correlation = Math.abs(Number(line.correlation))
  const isExact = !(correlation < 1 - 1e-14)
  const limit = (isExact ? 8 : 16 + 4 * x.length) * STEP
  const errorLimit = isExact ? limit : limit / Math.sqrt(1 - correlation ** 2)
  const [ofX, ofY] = [summarize(x), summarize(y)]
  // This is the slope that the points would have on a line. The first form stays in range for the largest numbers.
  const steepest =
    correlation > 0 ? Math.abs(read('slope')) / correlation : ofY.standardDeviation / ofX.standardDeviation
  const differences = {
    slope: limit * (isExact ? Math.abs(read('slope')) : steepest),
    intercept: limit * (isExact ? Math.abs(read('intercept')) : Math.abs(ofY.mean) + steepest * Math.abs(ofX.mean)),
  }

  test('has the same line', () => {
    expectNear(actual.slope, read('slope'), differences.slope, 'the slope')
    expectNear(actual.intercept, read('intercept'), differences.intercept, 'the intercept')
    for (const name of ['slopeStandardError', 'interceptStandardError', 'residualStandardDeviation'] as const) {
      expectNear(actual[name], read(name), errorLimit * read(name), name)
    }
    expect(actual.degreesOfFreedom).toBe(read('degreesOfFreedom'))
  })

  test.each([
    ['slope', line.slopeIntervals, actual.getSlopeInterval],
    ['intercept', line.interceptIntervals, actual.getInterceptInterval],
  ] as const)('has the same intervals for the %s', (name, rows, getInterval) => {
    for (const [level = NaN, lower = NaN, upper = NaN] of rows.map((row) => row.map(Number))) {
      const interval = getInterval(level)
      // The quantile of the t distribution has an error too.
      const difference = differences[name] + Math.abs(upper / 2 - lower / 2) * (errorLimit + 512 * STEP)
      expectNear(interval.lower, lower, difference, `the lower end at ${level}`)
      expectNear(interval.upper, upper, difference, `the upper end at ${level}`)
    }
  })
})

test.each(dotnet.rejected)('rejects $name, as .NET does', ({ x, y }) => {
  expect(() => fitLine(x.map(Number), y.map(Number))).toThrow(RangeError)
})

describe('fitLine', () => {
  test('needs three points for a standard error', () => {
    const fit = fitLine([1, 3], [2, 5])
    expect(fit).toMatchObject({ slope: 1.5, intercept: 0.5, degreesOfFreedom: 0 })
    expect([fit.slopeStandardError, fit.interceptStandardError, fit.residualStandardDeviation]).toEqual([NaN, NaN, NaN])
    expect(fit.getSlopeInterval()).toEqual({ lower: NaN, upper: NaN })
  })

  test.each([null, NaN, Infinity])('gives nothing for points with %s', (missing) => {
    for (const fit of [fitLine([1, missing, 3], [1, 2, 3]), fitLine([1, 2, 3], [1, missing, 3])]) {
      for (const name of [...COEFFICIENTS, 'residualStandardDeviation'] as const) expect(fit[name]).toBeNaN()
      expect(fit.degreesOfFreedom).toBe(1)
      expect(fit.getSlopeInterval()).toEqual({ lower: NaN, upper: NaN })
      expect(fit.getInterceptInterval()).toEqual({ lower: NaN, upper: NaN })
    }
  })

  test('has no width for points on a line', () => {
    const fit = fitLine([1, 2, 3, 4], [3, 5, 7, 9])
    expect(fit).toMatchObject({ slope: 2, intercept: 1, slopeStandardError: 0, residualStandardDeviation: 0 })
    expect(fit.getSlopeInterval()).toEqual({ lower: 2, upper: 2 })
  })

  test('has an interval at 0.95 if you give no level', () => {
    const fit = fitLine([1, 2, 3], [3, 5, 10])
    expect(fit.getSlopeInterval()).toEqual(fit.getSlopeInterval(0.95))
    expect(fit.getInterceptInterval()).toEqual(fit.getInterceptInterval(0.95))
  })

  test.each([0, 1, -1, NaN])('rejects a level of %s', (level) => {
    for (const fit of [fitLine([1, 2, 3], [3, 5, 10]), fitLine([1, 2], [3, null]), fitLine([1, 2, 3], [1, 2, 3])]) {
      expect(() => fit.getSlopeInterval(level)).toThrow(RangeError)
      expect(() => fit.getInterceptInterval(level)).toThrow(RangeError)
    }
  })

  test('stays in range where a sum of squares does not', () => {
    const fit = fitLine([0, 1e200, 2e200], [0, 2e200, 1e200])
    const small = fitLine([0, 1, 2], [0, 2, 1])
    expectClose(fit.slope, small.slope, 4, 'the slope')
    expectClose(fit.slopeStandardError, small.slopeStandardError, 4, 'the error of the slope')
    expectClose(fit.intercept, small.intercept * 1e200, 4, 'the intercept')
    // The slope of these is 1e400.
    const steep = fitLine([0, 1e-200, 2e-200], [0, 1e200, 3e200])
    expect(steep.slope).toBe(Infinity)
    expect(steep.getSlopeInterval()).toEqual({ lower: NaN, upper: NaN })
  })

  test('has no error for a flat line between the smallest and the largest numbers', () => {
    const { MAX_VALUE, MIN_VALUE } = Number
    const fit = fitLine([0, MIN_VALUE, 2 * MIN_VALUE], [MAX_VALUE, MAX_VALUE, MAX_VALUE])
    expect(fit).toMatchObject({ slope: 0, intercept: MAX_VALUE, slopeStandardError: 0, interceptStandardError: 0 })
  })

  test('depends on neither the order of the points nor the place of the origin', async () => {
    const whole = fc.integer({ min: -1000, max: 1000 })
    const points = fc.array(fc.tuple(whole, whole), { minLength: 3, maxLength: 30 })
    await fc.assert(
      fc.property(points, fc.integer({ min: -1e12, max: 1e12 }), (pairs, distance) => {
        const [x, y] = [pairs.map(([a]) => a), pairs.map(([, b]) => b)]
        fc.pre(new Set(x).size > 1)
        const { slope, slopeStandardError, residualStandardDeviation } = fitLine(x, y)
        const same = { slope, slopeStandardError, residualStandardDeviation }
        expect(fitLine(x.toReversed(), y.toReversed())).toMatchObject(same)
        expect(
          fitLine(
            x.map((a) => a + distance),
            y.map((b) => b - distance),
          ),
        ).toMatchObject(same)
      }),
    )
  })
})
