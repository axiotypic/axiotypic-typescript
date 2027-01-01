import { expect, test } from 'vitest'
import reference from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { NormalDistribution, PlannedTTest, type AlternativeHypothesis, type PlannedSize } from '../src/index.ts'
import { expectNear } from './accuracy.ts'

test('a fixed-effect PlannedSize still has a numeric effect without a type argument', () => {
  const plan = PlannedTTest.oneSample(10, 'Greater', 0.025)
  const result: PlannedSize = plan.findSize(0.8, 5)
  const effect: number = result.effect
  expect(effect).toBe(5)
})

test('a gain of five points first reaches 80% power at 64 people per group', () => {
  const plan = PlannedTTest.twoSample(10, 'Greater', 0.025)
  expect(plan.getPower(63, 5)).toBeLessThan(0.8)
  expect(plan.getPower(64, 5)).toBeCloseTo(0.8014586234, 10)
  expect(plan.findSize(0.8, 5)).toMatchObject({ status: 'Found', size: 64 })
})

test.each(reference.plans)(
  'matches the recorded $design plan for $alternative at $level, target $target, limit $largestSize',
  (row) => {
    const { design, size, alternative, gain, level, target, largestSize, forPower } = row
    if (alternative !== 'Greater' && alternative !== 'Less' && alternative !== 'TwoSided')
      throw new Error('Unknown alternative.')
    const create = (deviation: number, direction: AlternativeHypothesis = alternative, alpha = level) => {
      if (design === 'OneSample') return PlannedTTest.oneSample(deviation, direction, alpha)
      if (design === 'Paired') return PlannedTTest.paired(deviation, direction, alpha)
      if (design === 'TwoSample') return PlannedTTest.twoSample(deviation, direction, alpha)
      throw new Error('Unknown design.')
    }
    const plan = create(row.standardDeviation)
    const result = plan.getResult(size, gain)
    expect(result).toMatchObject({ size, effect: gain, alternative, level, degreesOfFreedom: row.degreesOfFreedom })
    expect(result.power).toBe(plan.getPower(size, gain))
    expectNear(result.standardError, row.standardError, 1e-12, 'standard error')
    expectNear(result.power, row.power, 1e-9, 'power')
    expectNear(result.wrongSignRate, row.wrongSignRate, 1e-9, 'wrong sign')
    expectNear(result.exaggeration, row.exaggeration, 1e-9, 'exaggeration')
    const noisier = create(1.2 * row.standardDeviation)
    expectNear(noisier.getPower(size, gain), row.powerWithLargerSpread, 1e-9, 'power with a larger spread')

    const effect = plan.findEffect(size, target)
    expectNear(effect, row.detectableEffect, 1e-9, 'detectable effect')
    expect(plan.getPower(size, effect)).toBeGreaterThanOrEqual(target)
    expectNear(plan.getPower(size, effect), target, 1e-10, 'power at the detectable effect')
    expect(plan.getPower(size, effect * 0.999999)).toBeLessThan(target)
    const search = plan.findSize(target, gain, largestSize)
    expect(search).toMatchObject({
      target,
      effect: gain,
      status: forPower.status,
      size: forPower.size,
      ceiling: forPower.ceiling,
      largestSize,
    })
    expectNear(search.probability, forPower.probability, 1e-9, 'power at the selected size or limit')
    if (search.status === 'Found' && search.size > 2) {
      if (forPower.previous === null) throw new Error('Missing power at the preceding size.')
      expect(search.probability).toBeGreaterThanOrEqual(target)
      const previous = plan.getPower(search.size - 1, gain)
      expect(previous).toBeLessThan(target)
      expectNear(previous, forPower.previous, 1e-9, 'power one below')
    }

    // Study Designer counts either direction for two-sided power, but only a significant gain for assurance.
    const success = alternative === 'TwoSided' ? create(row.standardDeviation, 'Greater', level / 2) : plan
    const effects = new NormalDistribution(gain, row.gainStandardDeviation)
    expectNear(success.getProbabilityOfSuccess(size, effects), row.assurance, 1e-9, 'assurance')
    const { forAssurance } = row
    const required = success.findSize(target, effects, largestSize)
    expect(required).toMatchObject({ status: forAssurance.status, size: forAssurance.size })
    expectNear(required.ceiling, forAssurance.ceiling, 1e-12, 'chance of an effect in the right direction')
    expectNear(required.probability, forAssurance.probability, 1e-9, 'assurance at the selected size or limit')
    if (required.status === 'Found' && required.size > 2) {
      if (forAssurance.previous === null) throw new Error('Missing assurance at the preceding size.')
      expect(required.probability).toBeGreaterThanOrEqual(target)
      const previous = success.getProbabilityOfSuccess(required.size - 1, effects)
      expect(previous).toBeLessThan(target)
      expectNear(previous, forAssurance.previous, 1e-9, 'assurance one below')
    }
  },
)

test('a two-sided test counts both signs and gives the same risks after reflection', () => {
  // PlannedTTestTests.Result_GivesTheRisksOfAStudyOfASmallEffect in axiotypic-dotnet.
  const plan = PlannedTTest.twoSample(10)
  const result = plan.getResult(20, 2)
  expect(result).toMatchObject({ alternative: 'TwoSided', level: 0.05, degreesOfFreedom: 38 })
  expectNear(result.power, 0.094567327617303, 1e-12, 'power')
  expectNear(result.wrongSignRate, 0.052730864706878, 1e-12, 'wrong sign')
  expectNear(result.exaggeration, 3.76740231852206, 1e-11, 'exaggeration')
  expect(plan.getResult(20, -2)).toEqual({ ...result, effect: -2 })
  const positive = PlannedTTest.twoSample(10, 'Greater', 0.025)
  const negative = PlannedTTest.twoSample(10, 'Less', 0.025)
  expect(result.power).toBe(positive.getPower(20, 2) + negative.getPower(20, 2))
})

test('the detectable effect still reaches the target after conversion to the original units', () => {
  const plan = PlannedTTest.oneSample(10, 'Greater')
  const effect = plan.findEffect(3, 0.8)
  expect(plan.getPower(3, effect)).toBeGreaterThanOrEqual(0.8)
  expect(plan.getPower(3, effect * (1 - 1e-10))).toBeLessThan(0.8)
})

test('one paired observation is a difference, with its own standard deviation', () => {
  const paired = PlannedTTest.paired(4, 'Less', 0.01)
  const single = PlannedTTest.oneSample(4, 'Less', 0.01)
  const result = paired.getResult(25, -1.5)
  expect(result).toEqual({
    ...single.getResult(25, -1.5),
    test: 'Paired t-test, one-sided (less), level 0.01, standard deviation 4',
  })
  expect(result).toMatchObject({ standardError: 0.8, degreesOfFreedom: 24, wrongSignRate: 0 })
})

const alternatives: AlternativeHypothesis[] = ['Greater', 'Less', 'TwoSided']

test.each(alternatives)('a zero effect has power equal to the level for %s', (alternative) => {
  for (const level of [1e-12, 0.05, 0.49]) {
    const plan = PlannedTTest.twoSample(10, alternative, level)
    for (const size of [2, 30, 2_147_483_647]) {
      expect(plan.getResult(size, 0)).toMatchObject({ power: level, wrongSignRate: NaN, exaggeration: NaN })
    }
    expect(plan.findSize(0.8, 0)).toMatchObject({
      status: 'OutOfReach',
      size: null,
      ceiling: level,
      probability: level,
    })
  }
})

test.each(alternatives)('finds the effect that gives the target power for %s', (alternative) => {
  for (const [size, level, target] of [
    [40, 0.05, 0.8],
    [2, 0.05, 0.9],
    [2, 1e-12, 0.99],
    [1_000_000, 0.001, 0.0011],
  ] as const) {
    const plan = PlannedTTest.twoSample(10, alternative, level)
    const effect = plan.findEffect(size, target)
    expect(effect < 0).toBe(alternative === 'Less')
    expectNear(plan.getPower(size, effect), target, 1e-10, 'power')
    expect(plan.getPower(size, effect * 0.999999)).toBeLessThan(target)
  }
})

test('a search can end at either limit and distinguishes a small study from an impossible target', () => {
  const plan = PlannedTTest.twoSample(10, 'Greater', 0.025)
  expect(plan.findSize(0.8, 200, 2)).toMatchObject({ status: 'Found', size: 2 })
  expect(plan.findSize(0.8, 5, 64)).toMatchObject({ status: 'Found', size: 64 })
  expect(plan.findSize(0.8, 5, 63)).toMatchObject({
    status: 'LargestSizeTooSmall',
    size: null,
    largestSize: 63,
    ceiling: 1,
    probability: plan.getPower(63, 5),
  })
  expect(plan.findSize(0.8, -5, 63)).toMatchObject({
    status: 'OutOfReach',
    size: null,
    largestSize: 63,
    ceiling: 0.025,
    probability: plan.getPower(63, -5),
  })
  expect(PlannedTTest.twoSample(10, 'Less').findSize(0.8, 5).status).toBe('OutOfReach')
  expect(PlannedTTest.twoSample(10).findSize(0.9, -5).size).toBe(86)
})

test('the average significant estimate is still defined when the power rounds to zero', () => {
  // At 20 degrees of freedom and a shift of -40, the .NET tests use this ratio of integrals from mpmath.
  for (const direction of ['Greater', 'Less'] as const) {
    const plan = PlannedTTest.oneSample(Math.sqrt(21), direction, 0.025)
    const result = plan.getResult(21, direction === 'Greater' ? -40 : 40)
    expect(result).toMatchObject({ power: 0, wrongSignRate: 1 })
    expectNear(result.exaggeration, 0.01230884155118814, 2e-15, 'exaggeration')
  }
})

test('changing units preserves power and exaggeration even if the standard error rounds to zero', () => {
  const plain = PlannedTTest.oneSample(1).getResult(9, 2)
  for (const unit of [Number.MIN_VALUE, 1e-310, 1e300]) {
    const scaled = PlannedTTest.oneSample(unit)
    const result = scaled.getResult(9, 2 * unit)
    expect(result.power).toBe(plain.power)
    expect(result.exaggeration).toBe(plain.exaggeration)
    expect(scaled.findSize(0.8, unit).size).toBe(10)
  }
  const greater = PlannedTTest.oneSample(1, 'Greater')
  expect(greater.getPower(2, Number.MAX_VALUE)).toBe(1)
  expect(greater.getPower(2, -Number.MAX_VALUE)).toBe(0)
})

test('invalid assumptions, sizes, effects and targets are refused', () => {
  for (const deviation of [0, -1, Infinity, NaN]) expect(() => PlannedTTest.paired(deviation)).toThrow(RangeError)
  for (const level of [0, 9e-13, 0.5, 1, NaN])
    expect(() => PlannedTTest.twoSample(1, 'Less', level)).toThrow(RangeError)
  expect(() => PlannedTTest.oneSample(1, 'invalid' as AlternativeHypothesis)).toThrow(RangeError)
  const plan = PlannedTTest.oneSample(1)
  for (const size of [1, 2.5, NaN, Infinity, 2_147_483_648]) {
    expect(() => plan.getPower(size, 1)).toThrow(RangeError)
    expect(() => plan.getResult(size, 1)).toThrow(RangeError)
    expect(() => plan.findEffect(size, 0.8)).toThrow(RangeError)
    expect(() => plan.findSize(0.8, 1, size)).toThrow(RangeError)
  }
  for (const effect of [NaN, Infinity, -Infinity]) {
    expect(() => plan.getPower(5, effect)).toThrow(RangeError)
    expect(() => plan.getResult(5, effect)).toThrow(RangeError)
    expect(() => plan.findSize(0.8, effect)).toThrow(RangeError)
  }
  for (const target of [0, 0.05, 1, NaN]) {
    expect(() => plan.findSize(target, 1)).toThrow(RangeError)
    expect(() => plan.findEffect(10, target)).toThrow(RangeError)
  }
})
