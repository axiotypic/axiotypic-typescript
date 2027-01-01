import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  BetaDistribution,
  type ContinuousDistribution,
  GammaDistribution,
  NoncentralStudentTDistribution,
  NormalDistribution,
  StudentTDistribution,
} from '../src/index.ts'
import { expectClose, getCondition, getLimit } from './accuracy.ts'

// Numbers of every size from one to another, each size as often as the next.
const sizes = (low: number, high: number): fc.Arbitrary<number> =>
  fc
    .double({ min: Math.log(low), max: Math.log(high), noNaN: true })
    .map((x) => Math.min(Math.max(Math.exp(x), low), high))
const locations = fc.double({ min: -1e6, max: 1e6, noNaN: true })

const kinds: readonly (readonly [string, fc.Arbitrary<ContinuousDistribution>])[] = [
  ['normal', fc.tuple(locations, sizes(1e-3, 1e6)).map(([mean, sd]) => new NormalDistribution(mean, sd))],
  ['Student t', sizes(0.01, 1e15).map((df) => new StudentTDistribution(df))],
  ['gamma', fc.tuple(sizes(0.005, 5e14), sizes(1e-9, 1e9)).map(([shape, rate]) => new GammaDistribution(shape, rate))],
  ['beta', fc.tuple(sizes(0.005, 5e14), sizes(0.005, 5e14)).map(([a, b]) => new BetaDistribution(a, b))],
]

describe.each(kinds)('a %s distribution', (_, distributions) => {
  test('gives back a probability from its quantile', async () => {
    await fc.assert(
      fc.property(distributions, sizes(1e-300, 0.5), fc.boolean(), (distribution, probability, isUpper) => {
        const x = isUpper ? distribution.upperQuantile(probability) : distribution.quantile(probability)
        // A value can be too small or too large for a number, or round to the end of the range.
        if (x === distribution.minimum || x === distribution.maximum || x === 0) return
        const actual = isUpper ? distribution.upperProbability(x) : distribution.cumulativeProbability(x)
        // The quantile and the probability each have an error, and the quantile is rounded.
        const limit =
          2 * getLimit(distribution, probability) +
          16 * getCondition(distribution, x, distribution.density(x), probability)
        expectClose(actual, probability, limit, 'the probability')
      }),
      { numRuns: 2000 },
    )
  })

  test('gives back a value from its probability', async () => {
    await fc.assert(
      fc.property(distributions, sizes(1e-10, 0.5), fc.boolean(), (distribution, start, isUpper) => {
        const x = isUpper ? distribution.upperQuantile(start) : distribution.quantile(start)
        if (x === distribution.minimum || x === distribution.maximum || x === 0) return
        const [lower, upper] = [distribution.cumulativeProbability(x), distribution.upperProbability(x)]
        const smaller = Math.min(lower, upper)
        const actual = lower < upper ? distribution.quantile(lower) : distribution.upperQuantile(upper)
        const slope = (Math.abs(x) * distribution.density(x)) / smaller
        expectClose(actual, x, (3 * getLimit(distribution, smaller)) / slope + 64, 'the value')
      }),
      { numRuns: 2000 },
    )
  })

  test('has probabilities that add up to 1, and logarithms that match them', async () => {
    await fc.assert(
      fc.property(distributions, fc.double({ min: 0, max: 1, noNaN: true }), (distribution, probability) => {
        const x = distribution.quantile(probability)
        const [lower, upper] = [distribution.cumulativeProbability(x), distribution.upperProbability(x)]
        expect(lower + upper).toBeCloseTo(1, 14)
        expect(Math.exp(distribution.logCumulativeProbability(x))).toBeCloseTo(lower, 12)
        expect(Math.exp(distribution.logUpperProbability(x))).toBeCloseTo(upper, 12)
      }),
    )
  })
})

test.each([
  // -x² / 2 - ln(x √(2π)) + ln(1 - 1/x² + 3/x⁴ - …)
  ['normal', new NormalDistribution(), 1e4, -50000010.12927892],
  // The tail is exp(-3 x).
  ['gamma', new GammaDistribution(1, 3), 1e5, -3e5],
  // The tail is (1 - x)ᵇ.
  ['beta', new BetaDistribution(1, 1e6), 0.5, -693147.1805599453],
  // The tail is (1 - x / √(2 + x²)) / 2, which is close to 1 / (2 x²).
  ['Student t', new StudentTDistribution(2), 1e200, -Math.LN2 - 400 * Math.LN10],
] as const)(
  'gives the logarithm of a %s probability that is too small for a number',
  (_, distribution, x, expected) => {
    expect(distribution.upperProbability(x)).toBe(0)
    expect(distribution.logUpperProbability(x) / expected).toBeCloseTo(1, 12)
    expect(distribution.logCumulativeProbability(x)).toBe(-0)
  },
)

test.each([
  // Exact values, from mpmath with 60 digits.
  [new GammaDistribution(0.0054803623247351, 1), 0.249621, 0.005731262083762369],
  [new GammaDistribution(0.007202449343445707, 1), 0.05, 0.01765718595814266],
  [new BetaDistribution(0.006467731152997282, 1.452751210948127), 0.124534, 0.010127133181414501],
] as const)('keeps the digits of an upper tail that is small near zero', (distribution, x, expected) => {
  expectClose(distribution.upperProbability(x), expected, getLimit(distribution, expected), 'the upper probability')
})

test.each([
  // In each of these, a square, a product, a ratio or a sum on the way is too large for a number. The values are from mpmath.
  [new NormalDistribution(), 1_000_000_003, -5.00000003e17],
  [new NormalDistribution(), 1.5e154, -1.1250000000000002e308],
  [new GammaDistribution(0.005, 1), 1e306, -1e306],
  [new GammaDistribution(1000, 1), 1e308, -1e308],
] as const)('gives the logarithm of a probability at a very large value', (distribution, x, expected) => {
  expectClose(distribution.logUpperProbability(x), expected, 4, 'the logarithm')
  expect(distribution.upperProbability(x)).toBe(0)
  expect(distribution.density(x)).toBe(0)
})

test('is symmetric at a very large value', () => {
  const normal = new NormalDistribution()
  for (const x of [64, 1_000_000_003, 1.5e154]) {
    expect(normal.logCumulativeProbability(-x)).toBe(normal.logUpperProbability(x))
    expect(normal.logDensity(-x)).toBe(normal.logDensity(x))
    expect(normal.density(-x)).toBe(normal.density(x))
  }
})

test('an interval in either tail keeps the probability lost in subtracting values near one', () => {
  const normal = new NormalDistribution()
  const expected = normal.upperProbability(9) - normal.upperProbability(10)
  expect(expected).toBeGreaterThan(0)
  expect(normal.probabilityBetween(9, 10)).toBe(expected)
  expect(normal.probabilityBetween(-10, -9)).toBe(expected)
  expect(normal.probabilityBetween(9, 9)).toBe(0)
})

test('keeps the digits of a gamma probability with a very large rate', () => {
  // From mpmath. The product of the rate and the value rounds by enough to change the probability.
  const distribution = new GammaDistribution(1e14, 1e305)
  const x = 1.000000537967211e-291
  const expected = 3.731100562873658e-8
  expectClose(distribution.upperProbability(x), expected, getLimit(distribution, expected), 'the upper probability')
})

test.each([
  // In these, the rounding of the value alone changes the probability by more than one part in 10⁸.
  [new GammaDistribution(477438254502673.7, 1), 2.2167700877423642e-291, false],
  [new StudentTDistribution(656978287538092), 3.837534165810337e-233, false],
  [new StudentTDistribution(906584602686821.8), 6.565829505093251e-230, true],
] as const)('finds a quantile far out in a very narrow distribution', (distribution, probability, isUpper) => {
  const x = isUpper ? distribution.upperQuantile(probability) : distribution.quantile(probability)
  const logarithm = isUpper ? distribution.logUpperProbability(x) : distribution.logCumulativeProbability(x)
  expect(logarithm).toBeCloseTo(Math.log(probability), 6)
})

describe('arguments', () => {
  const all = [
    new NormalDistribution(),
    new StudentTDistribution(5),
    new NoncentralStudentTDistribution(5, 2),
    new GammaDistribution(2, 1),
    new BetaDistribution(2, 3),
  ]

  test.each(all)('NaN gives NaN', (distribution) => {
    expect([
      distribution.density(NaN),
      distribution.logDensity(NaN),
      distribution.cumulativeProbability(NaN),
      distribution.upperProbability(NaN),
      distribution.logCumulativeProbability(NaN),
      distribution.logUpperProbability(NaN),
      distribution.probabilityBetween(NaN, 1),
      distribution.probabilityBetween(0, NaN),
      distribution.quantile(NaN),
      distribution.upperQuantile(NaN),
    ]).toEqual(Array.from({ length: 10 }, () => NaN))
  })

  test.each(all)('one that is not valid throws an error without the value', (distribution) => {
    const text = '0.5' as unknown as number
    for (const probability of [-0.123, 1.123, -Infinity, Infinity, text, null as unknown as number]) {
      expect(() => distribution.quantile(probability)).toThrow(new RangeError('The probability must be from 0 to 1.'))
      expect(() => distribution.upperQuantile(probability)).toThrow(
        new RangeError('The probability must be from 0 to 1.'),
      )
    }
    for (const level of [0, 1, -0.123, 1.123, NaN, text]) {
      expect(() => distribution.getInterval(level)).toThrow(
        new RangeError('The level must be between 0 and 1, and neither of them.'),
      )
    }
    expect(() => distribution.probabilityBetween(0.6, 0.5)).toThrow(
      new RangeError('The upper value must not be below the lower one.'),
    )
  })

  test.each([new NormalDistribution(0, Number.MIN_VALUE), new StudentTDistribution(5, 0, Number.MIN_VALUE)])(
    'returns the limits even when halving the scale gives zero',
    (distribution) => {
      expect(distribution.quantile(0)).toBe(-Infinity)
      expect(distribution.quantile(1)).toBe(Infinity)
      expect(distribution.upperQuantile(0)).toBe(Infinity)
      expect(distribution.upperQuantile(1)).toBe(-Infinity)
    },
  )

  test('a parameter that is text throws an error', () => {
    expect(() => new BetaDistribution('5' as unknown as number, 3)).toThrow(RangeError)
    expect(() => new NormalDistribution('5' as unknown as number)).toThrow(RangeError)
    expect(() => new GammaDistribution(1, '5' as unknown as number)).toThrow(RangeError)
  })
})

test('a normal distribution has a mean of 0 and a standard deviation of 1 by default', () => {
  const { mean, standardDeviation } = new NormalDistribution()
  expect([mean, standardDeviation]).toEqual([0, 1])
})
