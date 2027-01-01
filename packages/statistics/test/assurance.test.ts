import { expect, test } from 'vitest'
import { BetaDistribution, NormalDistribution, PlannedTTest } from '../src/index.ts'
import { expectNear } from './accuracy.ts'

const plan = PlannedTTest.twoSample(10, 'Greater', 0.025)
const gains = new NormalDistribution(5, 3)

// For independent standard normals Z and E, the fraction of the circle where Z and spread Z + E are positive.
function bothPositive(spread: number): number {
  return 0.25 + Math.atan(spread) / (2 * Math.PI)
}

test.each([
  [0.01, 0.025],
  [1, 0.025],
  [100, 0.025],
  [1000, 1e-6],
])('assurance with two degrees of freedom, a spread of %d and a level of %d', (spread, level) => {
  // With two per group the estimate Y = spread Z + E has standard error 1. Its squared estimated standard error is
  // exponential with mean 1, so at Y > 0 the test succeeds with probability 1 - exp(-(Y / cutoff)²).
  // Weighting the normal density by this exponential scales both its mass and its spread by k.
  const cutoff = (1 - 2 * level) / Math.sqrt(2 * level * (1 - level))
  const k = 1 / Math.sqrt(1 + (2 * (1 + spread ** 2)) / cutoff ** 2)
  const expected = bothPositive(spread) - k * bothPositive(k * spread)
  const unit = PlannedTTest.twoSample(1, 'Greater', level)
  expectNear(unit.getProbabilityOfSuccess(2, new NormalDistribution(0, spread)), expected, 1e-13, 'assurance')
})

test('a gain of five points with a standard deviation of three first reaches 80% assurance at 148 per group', () => {
  expectNear(plan.getProbabilityOfSuccess(64, gains), 0.666861006247886, 1e-12, 'assurance at 64')
  const result = plan.findSize(0.8, gains)
  expect(result).toMatchObject({ status: 'Found', size: 148 })
  expect(result.probability).toBeGreaterThanOrEqual(0.8)
  expect(plan.getProbabilityOfSuccess(147, gains)).toBeLessThan(0.8)
})

test('a limited search can fall short even when the target is possible', () => {
  const limited = plan.findSize(0.8, gains, 147)
  expect(limited).toMatchObject({ status: 'LargestSizeTooSmall', size: null, largestSize: 147 })
  expectNear(limited.probability, 0.799367897083919, 1e-12, 'assurance at the limit')
  expectNear(limited.ceiling, 0.952209647727185, 1e-14, 'ceiling')
  for (const target of [limited.ceiling, 0.98]) {
    expect(plan.findSize(target, gains, 147)).toEqual({ ...limited, target, status: 'OutOfReach' })
  }
})

test('a relevant effect can have a nonzero threshold in either direction', () => {
  const losses = new NormalDistribution(-5, 3)
  const lower = PlannedTTest.twoSample(10, 'Less', 0.025)
  const probability = plan.getProbabilityOfSuccess(64, gains, 1)
  expectNear(probability, 0.664646610277555, 1e-12, 'assurance for a gain above one point')
  expect(lower.getProbabilityOfSuccess(64, losses, -1)).toBe(probability)
  const result = lower.findSize(0.98, losses, 64, -1)
  expect(result).toMatchObject({
    test: lower.toString(),
    effect: null,
    relevant: -1,
    target: 0.98,
    largestSize: 64,
    ceiling: losses.cumulativeProbability(-1),
    probability,
    status: 'OutOfReach',
    size: null,
  })
  expect(result.effects).toBe(losses)
  expect(lower.findSize(0.8, -5)).toMatchObject({ effect: -5, effects: null, relevant: null })
})

test('only true effects in the intended direction can count, even for targets below the level', () => {
  expectNear(plan.getProbabilityOfSuccess(100, new NormalDistribution(0, 3)), 0.198973565969165, 1e-12, 'assurance')
  const positive = new BetaDistribution(2, 3)
  expect(plan.findSize(0.01, positive, 2)).toMatchObject({ status: 'Found', size: 2 })
  const lower = PlannedTTest.oneSample(1, 'Less')
  expect(lower.getProbabilityOfSuccess(64, positive)).toBe(0)
  expect(lower.findSize(0.01, positive)).toMatchObject({ status: 'OutOfReach', size: null, ceiling: 0, probability: 0 })
})

test('a nearly certain effect gives almost the fixed power and a very wide range approaches the ceiling', () => {
  const unit = PlannedTTest.twoSample(1, 'Greater', 0.025)
  const narrow = new NormalDistribution(0.3, 1e-6)
  for (const size of [10, 64, 1000]) {
    expectNear(unit.getProbabilityOfSuccess(size, narrow), unit.getPower(size, 0.3), 1e-8, 'narrow range')
  }
  expectNear(unit.getProbabilityOfSuccess(50, new NormalDistribution(0, 1e6)), 0.5, 1e-6, 'wide range')
})

test('assurance matches .NET for a beta distribution with a nonzero threshold', () => {
  // Axiotypic.Statistics 0.27.0, with a threshold inside the range of the beta distribution.
  const bounded = PlannedTTest.twoSample(5, 'Greater')
  const effects = new BetaDistribution(0.55, 0.6)
  expectNear(bounded.getProbabilityOfSuccess(800, effects, 0.1), 0.5335278386226717, 1e-12, 'assurance')
})

// The reference integrals below are from PlannedTTestTests in axiotypic-dotnet.
test('a narrow rise in power can decide the first sufficient size in a large study', () => {
  const single = PlannedTTest.oneSample(1, 'Greater')
  const effects = new NormalDistribution(1.285, 1)
  expectNear(single.getProbabilityOfSuccess(135_054, effects), 0.8998088176800536, 1e-13, 'assurance')
  expectNear(single.getProbabilityOfSuccess(233_673, effects), 0.8999999997896521, 1e-13, 'one below')
  expect(single.findSize(0.9, effects).size).toBe(233_674)
})

test.each([
  [10_000, 5, 3, 0.9420421299944559],
  [1_000_000, 5, 3, 0.9512771644768581],
  [10_000, 50, 30, 0.9512771197138068],
  [20, -9, 4, 0.0009528177359733214],
])('assurance matches the reference in both directions at size %i and mean %d', (size, mean, sd, expected) => {
  const lower = PlannedTTest.twoSample(10, 'Less', 0.025)
  expectNear(
    plan.getProbabilityOfSuccess(size, new NormalDistribution(mean, sd)),
    expected,
    1e-11 * expected,
    'greater',
  )
  expectNear(lower.getProbabilityOfSuccess(size, new NormalDistribution(-mean, sd)), expected, 1e-11 * expected, 'less')
})

test.each([0.3, 0.37])(
  'a true gain above %d can count even 30 or more standard deviations from the mean',
  (relevant) => {
    const unit = PlannedTTest.twoSample(1, 'Greater', 0.025)
    const effects = new NormalDistribution(0, 0.01)
    const ceiling = effects.upperProbability(relevant)
    const conditional = unit.getProbabilityOfSuccess(64, effects, relevant) / ceiling
    expect(ceiling).toBeGreaterThan(0)
    expect(ceiling).toBeLessThan(1e-190)
    expect(conditional).toBeGreaterThanOrEqual(unit.getPower(64, relevant))
    expect(conditional).toBeLessThanOrEqual(unit.getPower(64, relevant + 0.001))
  },
)

test('assurance requires one direction, a matching threshold and valid sizes and targets', () => {
  expect(() => plan.getProbabilityOfSuccess(64, null as unknown as NormalDistribution)).toThrow(
    /distribution of effects/,
  )
  const both = PlannedTTest.twoSample(10)
  expect(() => both.getProbabilityOfSuccess(64, gains)).toThrow(/one-sided test at half the level/)
  expect(() => both.findSize(0.8, gains)).toThrow(/one-sided test at half the level/)
  expect(() => PlannedTTest.oneSample(1, 'Less').getProbabilityOfSuccess(2, gains, 1)).toThrow(RangeError)
  for (const relevant of [-1, NaN, Infinity]) {
    expect(() => plan.getProbabilityOfSuccess(2, gains, relevant)).toThrow(RangeError)
    expect(() => plan.findSize(0.8, gains, 2, relevant)).toThrow(RangeError)
  }
  for (const target of [0, 1, -1, NaN]) expect(() => plan.findSize(target, gains)).toThrow(RangeError)
  expect(() => plan.getProbabilityOfSuccess(1, gains)).toThrow(RangeError)
  expect(() => plan.findSize(0.8, gains, 2.5)).toThrow(RangeError)
})
