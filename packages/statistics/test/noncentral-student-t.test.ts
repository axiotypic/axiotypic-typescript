import { describe, expect, test } from 'vitest'
import references from '../../../test-data/axiotypic-dotnet/noncentral_t.json' with { type: 'json' }
import {
  GammaDistribution,
  NoncentralStudentTDistribution,
  NormalDistribution,
  StudentTDistribution,
} from '../src/index.ts'
import { getMeanAbove, getPartialMean } from '../src/noncentral-student-t-distribution.ts'
import { expectClose, expectNear, getLimit, STEP } from './accuracy.ts'

// Use the same error limits as NoncentralStudentTReferenceTests in axiotypic-dotnet.
describe.each(references.distributions)('$name', ({ degreesOfFreedom, noncentrality, mean, variance, points }) => {
  test('gives the mean and variance where they exist', () => {
    const t = new NoncentralStudentTDistribution(degreesOfFreedom, noncentrality)
    expectClose(t.mean, mean ?? NaN, 32, 'mean')
    expectClose(t.variance, variance ?? (degreesOfFreedom > 1 ? Infinity : NaN), 32, 'variance')
    expect(t.standardDeviation).toBe(Math.sqrt(t.variance))
  })

  test('matches both tails, the density and their logarithms', () => {
    const t = new NoncentralStudentTDistribution(degreesOfFreedom, noncentrality)
    for (const { argument: x, lower, upper, density, logDensity } of points) {
      const smaller = Math.min(lower, upper)
      const limit = limitAt(t, x, density, smaller)
      expect(limit).toBeLessThan(Math.abs(noncentrality) < 1e4 ? 1e6 : 1e10)
      expectClose(t.cumulativeProbability(x), lower, limit, `lower at ${x}`)
      expectClose(t.upperProbability(x), upper, limit, `upper at ${x}`)
      expectNear(t.logCumulativeProbability(x), Math.log(lower), limit * STEP, `log lower at ${x}`)
      expectNear(t.logUpperProbability(x), Math.log(upper), limit * STEP, `log upper at ${x}`)
      if (density > 1e-307) expectClose(t.density(x), density, limit, `density at ${x}`)
      expectNear(t.logDensity(x), logDensity, limit * STEP * (1 + Math.abs(logDensity)), `log density at ${x}`)
    }
  })

  test('recovers the value from the smaller reference probability', () => {
    const t = new NoncentralStudentTDistribution(degreesOfFreedom, noncentrality)
    let compared = 0
    for (const { argument: x, lower, upper, density } of points) {
      const smaller = Math.min(lower, upper)
      const slope = (Math.abs(x) * density) / smaller
      // Where the probability hardly changes, many values give the same rounded probability.
      if (slope < 1e-3) continue
      const value = lower < upper ? t.quantile(lower) : t.upperQuantile(upper)
      expectClose(value, x, 16 + limitAt(t, x, density, smaller) / slope, `quantile at ${smaller}`)
      compared++
    }
    expect(compared).toBeGreaterThanOrEqual(5)
  })
})

// Rounding either the argument or the noncentrality moves the tail by about the rounding times the density.
function limitAt(t: NoncentralStudentTDistribution, x: number, density: number, smaller: number): number {
  return getLimit(t, smaller) + (2 * Math.max(Math.abs(x), Math.abs(t.noncentrality)) * density) / smaller
}

test.each(references.far)(
  'gives the log density far out at $argument',
  ({ degreesOfFreedom, noncentrality, argument, logDensity }) => {
    const t = new NoncentralStudentTDistribution(degreesOfFreedom, noncentrality)
    expectClose(t.logDensity(argument), logDensity, 32, 'log density')
  },
)

test('gives the power of the two-sided test for a difference of half a standard deviation', () => {
  const cutoff = new StudentTDistribution(126).upperQuantile(0.025)
  const t = new NoncentralStudentTDistribution(126, 0.5 / Math.sqrt(2 / 64))
  expect(t.upperProbability(cutoff) + t.cumulativeProbability(-cutoff)).toBeCloseTo(0.8015, 4)
})

test('gives the log probability when the upper tail is too small for a number', () => {
  // With two degrees of freedom S² is exponential with mean 1. For large x the upper tail is
  // E[max(0, Z + δ)²] / x² to within a relative error of order 1/x².
  const t = new NoncentralStudentTDistribution(2, 2)
  const normal = new NormalDistribution()
  const secondMoment = 5 * normal.cumulativeProbability(2) + 2 * normal.density(2)
  expect(t.upperProbability(1e200)).toBe(0)
  expectNear(t.logUpperProbability(1e200), Math.log(secondMoment) - 400 * Math.LN10, 1e-12, 'log upper')
})

// In these cases from NoncentralStudentTDistributionTests the first two sums agree by chance.
// The reference values come from mpmath with 25 digits.
test.each([
  [3, 3, -0.1564148434, 0.0008491661999276783],
  [2, 2.7, -0.2927248339, 0.001670604384568052],
  [1, 1, -0.7591374076, 0.07003823598847775],
  [4, 5.74573004762963, 2.7764451052, 0.014090050244569281],
] as const)('keeps refining the lower tail at %d degrees of freedom and a shift of %d', (n, delta, x, lower) => {
  const t = new NoncentralStudentTDistribution(n, delta)
  expectClose(t.cumulativeProbability(x), lower, 1e-14 / STEP, 'lower')
})

describe.each([0.01, 0.7, 1, 3.9, 4, 30, 126, 1e4, 1e9, 1e15])('with %d degrees of freedom', (degrees) => {
  test('zero effect gives the central t', () => {
    const central = new StudentTDistribution(degrees)
    const t = new NoncentralStudentTDistribution(degrees, 0)
    expect(t.mean).toBe(central.mean)
    expect(t.variance).toBe(central.variance)
    for (const x of [1e-200, 0.3, 1, 2.2, 6, 12]) {
      expectClose(t.upperProbability(x), central.upperProbability(x), 1e-13 / STEP, 'upper')
      expectClose(t.cumulativeProbability(-x), central.cumulativeProbability(-x), 1e-13 / STEP, 'lower')
      expectClose(t.density(x), central.density(x), 1e-13 / STEP, 'density')
    }
    expect(t.quantile(0.5)).toBe(0)
    expectClose(t.upperQuantile(0.025), central.upperQuantile(0.025), 1e-12 / STEP, 'critical value')
  })

  test('changing the sign reflects the distribution', () => {
    const right = new NoncentralStudentTDistribution(degrees, 2.3)
    const left = new NoncentralStudentTDistribution(degrees, -2.3)
    for (const x of [-4, -0.2, 0, 1, 2.3, 50]) {
      expect(right.upperProbability(x)).toBe(left.cumulativeProbability(-x))
      expect(right.density(x)).toBe(left.density(-x))
    }
    expect(right.upperQuantile(0.1)).toBe(-left.quantile(0.1))
    expect(right.variance).toBe(left.variance)
    expect(right.mean).toBe(-left.mean)
  })
})

test('rejects parameters outside the supported range', () => {
  for (const n of [0.0099, 1.1e15, Infinity, NaN])
    expect(() => new NoncentralStudentTDistribution(n, 1)).toThrow(RangeError)
  for (const d of [-Infinity, -1.1e15, 1.1e15, NaN])
    expect(() => new NoncentralStudentTDistribution(5, d)).toThrow(RangeError)
  for (const d of [-1e15, 1e15]) expect(new NoncentralStudentTDistribution(5, d).noncentrality).toBe(d)
})

test('gives exact results at the ends of the range', () => {
  const t = new NoncentralStudentTDistribution(5, 2)
  expect(t.minimum).toBe(-Infinity)
  expect(t.maximum).toBe(Infinity)
  expect(t.quantile(0)).toBe(-Infinity)
  expect(t.quantile(1)).toBe(Infinity)
  expect(t.upperQuantile(0)).toBe(Infinity)
  expect(t.upperQuantile(1)).toBe(-Infinity)
  expect(t.cumulativeProbability(-Infinity)).toBe(0)
  expect(t.upperProbability(Infinity)).toBe(0)
  expect(t.density(-Infinity)).toBe(0)
  expect(t.logDensity(Infinity)).toBe(-Infinity)
})

test('finds quantiles on either side of zero', () => {
  const t = new NoncentralStudentTDistribution(7, 2)
  const below = new NormalDistribution().cumulativeProbability(-2)
  expectNear(t.quantile(below), 0, 1e-14, 'zero')
  for (const change of [1e-3, 1e-8, 1e-12]) {
    const expected = (below * change) / t.density(0)
    expectNear(t.quantile(below * (1 + change)), expected, 0.01 * expected + 1e-15, 'above')
    expectNear(t.quantile(below * (1 - change)), -expected, 0.01 * expected + 1e-15, 'below')
  }
})

test.each([
  [1, 0.7, 12.7],
  [9, -1, 2],
  [126, 2.8, 1.98],
  [1e6, 0.1, 1.96],
] as const)('the partial mean agrees with an average over the scale at %d degrees of freedom', (n, delta, x) => {
  const t = new NoncentralStudentTDistribution(n, delta)
  const normal = new NormalDistribution()
  const squaredScale = new GammaDistribution(n / 2, n / 2)
  const count = 4096
  let sum = 0
  for (let i = 0; i < count; i++) {
    const z = x * Math.sqrt(squaredScale.quantile((i + 0.5) / count)) - delta
    sum += delta * normal.upperProbability(z) + normal.density(z)
  }
  expectClose(getPartialMean(t, x), sum / count, 1e-4 / STEP, 'partial mean')
})

// PlannedTTestTests in .NET uses these ratios of integrals from mpmath at 40 digits. The last four powers round to zero.
test.each([
  [1, -0.1, 12.10070602876592],
  [20, -8, 0.1739585914256052],
  [1e15, -12, 0.1692400361452261],
  [1, -1e6, 1.999999999993988e-12],
  [20, -40, 0.01230884155118814],
  [5412, -36.8, 0.05359697591493612],
  [1e6, -1e4, 0.0001940948932224789],
] as const)('keeps the conditional mean at %d degrees of freedom and a shift of %d', (n, delta, expected) => {
  const t = new NoncentralStudentTDistribution(n, delta)
  const x = new StudentTDistribution(n).upperQuantile(0.025)
  expectClose(getMeanAbove(t, x) / Math.abs(delta), expected, 1e-13 / STEP, 'exaggeration')
  if (delta < -30) {
    expect(t.upperProbability(x)).toBe(0)
    expect(Number.isFinite(t.logUpperProbability(x))).toBe(true)
  }
})
