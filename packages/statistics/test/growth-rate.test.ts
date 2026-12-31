import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import reference from '../../../test-data/axiotypic-dotnet/growth_rate.json' with { type: 'json' }
import { estimateGrowthRate } from '../src/index.ts'
import { expectClose, expectNear } from './accuracy.ts'

/** The quantile of Student's t at 0.975 with one degree of freedom. */
const ONE_DEGREE_QUANTILE = Math.tan(0.475 * Math.PI)

/** Gets the difference between each value and the one before. */
function getSteps(values: number[]): number[] {
  return values.slice(1).map((value, i) => value - (values[i] ?? NaN))
}

/** Checks a result with the limit of the .NET tests. The file leaves out a result that isn't defined. */
function expectReference(actual: number, expected: number | undefined, what: string): void {
  expectNear(actual, expected ?? NaN, 5e-12, what)
}

describe.each(reference.cases.filter(({ rejected }) => rejected === undefined))('R: $name', (expected) => {
  test('has the same results', () => {
    const actual = estimateGrowthRate(expected.gains, expected.times)
    const { lower, upper } = actual.getInterval(expected.level)
    expectReference(actual.rate, expected.rate, 'the rate')
    expectReference(actual.standardError, expected.standardError, 'the standard error')
    expectReference(actual.dispersion, expected.dispersion, 'the dispersion')
    expectReference(lower, expected.lower, 'the lower end')
    expectReference(upper, expected.upper, 'the upper end')
    expect(actual.degreesOfFreedom).toBe(expected.degreesOfFreedom)
  })
})

test.each(reference.cases.filter(({ rejected }) => rejected !== undefined))('rejects $name', ({ gains, times }) => {
  // A division by a bigint of 0 is a RangeError too, so check the message.
  expect(() => estimateGrowthRate(gains, times)).toThrow(/must be|at least two/)
})

test('the cases reach both sides of each rule', () => {
  const dispersions = reference.cases.flatMap(({ glmDispersion }) => glmDispersion ?? [])
  expect(Math.min(...dispersions)).toBeLessThan(1)
  expect(Math.max(...dispersions)).toBeGreaterThan(3)
  const lowerEnds = reference.cases.flatMap(({ lower }) => lower ?? [])
  expect(Math.min(...lowerEnds)).toBe(0)
  expect(Math.max(...lowerEnds)).toBeGreaterThan(0)
})

describe('estimateGrowthRate', () => {
  test('gives the results of the README', () => {
    const months = [0, 1, 2.5, 3, 5, 6, 7.5]
    const words = [120, 124, 135, 137, 150, 158, 163]
    const growth = estimateGrowthRate(getSteps(words), getSteps(months))
    const { lower, upper } = growth.getInterval()
    expect([growth.rate, lower, upper].map((value) => value.toFixed(1))).toEqual(['5.7', '3.5', '8.0'])
  })

  test('has a dispersion of at least 1', () => {
    const growth = estimateGrowthRate([8, 8], [2, 2])
    expect(growth).toMatchObject({ rate: 4, standardError: 1, dispersion: 1, degreesOfFreedom: 1 })
    const { lower, upper } = growth.getInterval()
    expect(lower).toBe(0)
    expectClose(upper, 4 + ONE_DEGREE_QUANTILE, 512, 'the upper end')
  })

  test('has a lower end of at least 0, which leaves the upper end as it is', () => {
    // The gains are 4 below and 4 above the 6 that the rate expects, so the dispersion is 2 × 16 / 6.
    const growth = estimateGrowthRate([2, 10], [1, 1])
    expect(growth).toMatchObject({ rate: 6, standardError: 4, dispersion: 16 / 3 })
    expect(growth.getInterval().lower).toBe(0)
    expectClose(growth.getInterval().upper, 6 + 4 * ONE_DEGREE_QUANTILE, 512, 'the upper end')
    // The quantile at 0.75 is 1.
    expectClose(growth.getInterval(0.5).lower, 2, 512, 'the lower end at 0.5')
  })

  test('knows only the rate if every gain is 0', () => {
    const growth = estimateGrowthRate([0, 0, 0], [1, 0.5, 2])
    expect(growth).toMatchObject({ rate: 0, standardError: NaN, dispersion: NaN, degreesOfFreedom: 2 })
    expect(growth.getInterval()).toEqual({ lower: NaN, upper: NaN })
    // One gain is enough.
    expect(estimateGrowthRate([0, 1, 0], [1, 1, 1])).toMatchObject({ standardError: 1 / 3, dispersion: 1 })
  })

  test('has an interval at 0.95 if you give no level', () => {
    const growth = estimateGrowthRate([4, 11, 2], [1, 1.5, 0.5])
    expect(growth.getInterval()).toEqual(growth.getInterval(0.95))
  })

  test.each([0, 1, -1, NaN])('rejects a level of %s', (level) => {
    for (const gains of [
      [2, 10],
      [0, 0],
    ]) {
      expect(() => estimateGrowthRate(gains, [1, 1]).getInterval(level)).toThrow(RangeError)
    }
  })

  test.each([-1, 0.5, NaN, Infinity, 2 ** 53])('rejects a gain of %s', (gain) => {
    expect(() => estimateGrowthRate([5, gain], [1, 1])).toThrow(RangeError)
  })

  test.each([0, -0, -1, NaN, Infinity])('rejects a time of %s', (time) => {
    expect(() => estimateGrowthRate([5, 6], [1, time])).toThrow(
      new RangeError('Each time must be a positive finite number.'),
    )
  })

  test('stays in range where a dispersion does not', () => {
    // The only gain comes in a period that is almost nothing beside the other, so the dispersion is the ratio of the two.
    expect(estimateGrowthRate([1, 0], [1e-200, 1e200])).toMatchObject({ dispersion: Infinity, rate: 1e-200 })
    expectClose(estimateGrowthRate([1, 0], [1e-200, 1e200]).standardError, 1, 4, 'the standard error')
    const { MAX_VALUE, MIN_VALUE } = Number
    expect(estimateGrowthRate([1, 0], [MIN_VALUE, MAX_VALUE]).standardError).toBe(2 ** 25)
    expect(estimateGrowthRate([7, 7], [MAX_VALUE, MAX_VALUE])).toMatchObject({ rate: 7 / MAX_VALUE, dispersion: 1 })
    // The rate is too large for a number.
    expect(estimateGrowthRate([1, 1], [MIN_VALUE, MIN_VALUE]).getInterval()).toEqual({ lower: NaN, upper: NaN })
  })

  test('depends on neither the order of the periods nor the unit of time', async () => {
    const period = fc.tuple(fc.integer({ min: 0, max: 50 }), fc.integer({ min: 1, max: 100 }))
    await fc.assert(
      fc.property(
        fc.array(period, { minLength: 2, maxLength: 30 }),
        fc.integer({ min: -1074, max: 900 }),
        (periods, power) => {
          const [gains, times] = [periods.map(([gain]) => gain), periods.map(([, time]) => time)]
          const { rate, standardError, dispersion } = estimateGrowthRate(gains, times)
          const expected = { rate, standardError, dispersion }
          expect(estimateGrowthRate(gains.toReversed(), times.toReversed())).toMatchObject(expected)
          const unit = 2 ** power
          const scaled = estimateGrowthRate(
            gains,
            times.map((time) => time * unit),
          )
          expect(scaled).toMatchObject({ rate: rate / unit, standardError: standardError / unit, dispersion })
        },
      ),
    )
  })
})
