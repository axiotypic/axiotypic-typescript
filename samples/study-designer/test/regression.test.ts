import { NormalDistribution, StudentTDistribution } from '@axiotypic/statistics'
import { expect, test } from 'vitest'
import reference from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { problems, type StudyInputs } from '../src/inputs.ts'
import { planStudy, searchLimit } from '../src/planner.ts'
import { formula, regressionTest } from '../src/regression.ts'
import { exampleCode, report } from '../src/report.ts'

function tutoring(row: (typeof reference.regression)[number], size: number) {
  const { adjusted, spread, gain, gainStandardDeviation, level, target, points } = row
  return {
    design: 'Regression',
    analysis: 'PValue',
    regression: { cause: 'Tutoring', outcome: 'Score', adjusted, spread },
    standardDeviation: points,
    gain,
    gainStandardDeviation,
    level,
    target,
    size,
    claim: 'GainOnly',
  } satisfies StudyInputs
}

const referenceRow = reference.regression.find((row) => row.adjusted.length === 2)
if (!referenceRow) throw new Error('Missing tutoring regression.')
const example = tutoring(referenceRow, 150)

test.each(reference.regression)('matches the .NET regression adjusted for $adjusted', (row) => {
  const { points, spread, adjusted, level, gain, gainStandardDeviation, target } = row
  const coefficient = regressionTest(points * spread, adjusted.length, 'Greater', level)
  const noisier = regressionTest(1.2 * points * spread, adjusted.length, 'Greater', level)
  const effects = new NormalDistribution(gain, gainStandardDeviation)
  for (const result of row.results) {
    const { people } = result
    const planned = coefficient.getResult(people, gain)
    expect(planned.size).toBe(people)
    expect(planned.degreesOfFreedom).toBe(result.degreesOfFreedom)
    expect(planned.standardError).toBeCloseTo(result.standardError, 12)
    expect(planned.power).toBeCloseTo(result.power, 9)
    expect(coefficient.getProbabilityOfSuccess(people, effects)).toBeCloseTo(result.assurance, 9)
    expect(noisier.getPower(people, gain)).toBeCloseTo(result.powerWithLargerSpread, 9)
    const cutoff = new StudentTDistribution(planned.degreesOfFreedom).upperQuantile(level)
    expect(cutoff * planned.standardError).toBeCloseTo(result.criticalMagnitude, 9)
    expect(coefficient.findEffect(people, target)).toBeCloseTo(result.detectableEffect, 9)
  }
  expect(coefficient.findSize(target, gain, searchLimit).size).toBe(adjusted.length === 2 ? 132 : 178)
})

test('the planner scales the spread into points and counts all 150 people', () => {
  const plan = planStudy(example)
  expect(plan.planned).toMatchObject({ size: 150, degreesOfFreedom: 146 })
  expect(plan.planned.power).toBeCloseTo(0.8513043590237261, 9)
  expect(plan.assurance).toBeCloseTo(0.7180619292197249, 9)
  expect(plan.sizes.power.size).toBe(132)
  expect(plan.sizes.assurance?.size).toBe(231)
  expect(plan.cutoff).toBeCloseTo(1.30799616579025, 9)
  expect(plan.smallestGain).toBeCloseTo(1.866468654798253, 9)
  expect(plan.powerWithLargerSpread).toBeCloseTo(0.7059970092233913, 9)
  expect(plan.bySize[0]?.size).toBe(6)
})

test('the graph in standard deviations and the planner in points give the same first sizes', () => {
  const { spread } = example.regression
  const coefficient = regressionTest(spread, 2, 'Greater', 0.025)
  const effects = new NormalDistribution(0.2, 0.1)
  const power = coefficient.findSize(0.8, 0.2, 100_000)
  const assurance = coefficient.findSize(0.8, effects, 100_000)
  expect(power).toMatchObject({ status: 'Found', size: 132 })
  expect(assurance).toMatchObject({ status: 'Found', size: 231 })
  expect(coefficient.getPower(131, 0.2)).toBeLessThan(0.8)
  expect(coefficient.getPower(132, 0.2)).toBeGreaterThanOrEqual(0.8)
  expect(coefficient.getProbabilityOfSuccess(230, effects)).toBeLessThan(0.8)
  expect(coefficient.getProbabilityOfSuccess(231, effects)).toBeGreaterThanOrEqual(0.8)
  expect(coefficient.findSize(0.8, 0.2, 132)).toEqual(power)
  expect(coefficient.findSize(0.8, 0.2, 131)).toMatchObject({
    status: 'LargestSizeTooSmall',
    size: null,
    probability: coefficient.getPower(131, 0.2),
  })
})

test('a decrease is a negative coefficient on the graph and a positive gain in the planner', () => {
  const regression = { ...example.regression, lowersOutcome: true }
  const coefficient = regressionTest(regression.spread, 2, 'Less', example.level)
  const effects = new NormalDistribution(-0.2, 0.1)
  expect(coefficient.getPower(150, -0.2)).toBeCloseTo(0.8513043590237261, 9)
  expect(coefficient.findEffect(150, 0.8)).toBeCloseTo(-0.18664686548, 9)
  expect(coefficient.findSize(0.8, -0.2, 100_000).size).toBe(132)
  expect(coefficient.findSize(0.8, 0.2, 100_000).status).toBe('OutOfReach')
  expect(coefficient.findSize(0.8, effects, 100_000).size).toBe(231)
  expect(coefficient.findSize(effects.cumulativeProbability(0), effects, 100_000).status).toBe('OutOfReach')

  const plan = planStudy({ ...example, regression, claim: 'GainOrLoss', level: 0.05 })
  expect(plan.planned.power).toBeCloseTo(regressionTest(regression.spread, 2, 'TwoSided', 0.05).getPower(150, -0.2), 9)
  expect(plan.assurance).toBeCloseTo(coefficient.getProbabilityOfSuccess(150, effects), 9)
  expect(plan.sizes.assurance?.size).toBe(231)
  for (const text of Object.values(report(plan))) {
    expect(text).toContain('score ~ tutoring + prior grade + exam version')
    expect(text).toContain('decrease in score')
    expect(text).toContain('231 people')
  }
  const code = exampleCode(plan)
  expect(code).toContain('const gain = -2')
  expect(code).toContain("'Less', 0.025")
})

test('the first usable size has two degrees of freedom and a standard error equal to the spread', () => {
  for (const k of [0, 2, 13]) {
    const coefficient = regressionTest(1.5, k, 'Greater', example.level)
    const first = k + 4
    expect(coefficient.getResult(first, 2)).toMatchObject({ size: first, degreesOfFreedom: 2 })
    expect(coefficient.getResult(first, 2).standardError).toBeCloseTo(1.5, 12)
    expect(coefficient.findSize(0.8, 100, first).size).toBe(first)
    expect(() => coefficient.getPower(first - 1, 2)).toThrow(RangeError)
    expect(() => coefficient.findSize(0.8, 2, first - 1)).toThrow(RangeError)
  }
  expect(() => planStudy({ ...example, size: 5 })).toThrow(RangeError)
  for (const spread of [0, -1, Infinity, NaN])
    expect(() => regressionTest(spread, 2, 'Greater', 0.025)).toThrow(RangeError)
  expect(() => regressionTest(1, 0.5, 'Greater', 0.025)).toThrow(RangeError)
})

test('a tiny gain can exceed the search limit while the assurance target is impossible', () => {
  const input = { ...example, gain: 1e-9, gainStandardDeviation: 1e-9, target: 0.98 }
  const plan = planStudy(input)
  const coefficient = regressionTest(input.standardDeviation * input.regression.spread, 2, 'Greater', input.level)
  expect(plan.sizes.power).toMatchObject({
    status: 'LargestSizeTooSmall',
    size: null,
    probability: coefficient.getPower(searchLimit, input.gain),
  })
  const effects = new NormalDistribution(input.gain, input.gainStandardDeviation)
  expect(plan.sizes.assurance).toMatchObject({
    status: 'OutOfReach',
    size: null,
    ceiling: effects.upperProbability(0),
    probability: coefficient.getProbabilityOfSuccess(searchLimit, effects),
  })
  expect(problems({ ...input, gain: 1e-10 }).gain).toBeDefined()
  expect(problems({ ...input, gainStandardDeviation: 1e-10 }).gainStandardDeviation).toBeDefined()
  expect(problems({ ...input, standardDeviation: 0.0002 }).standardDeviation).toBeDefined()
})

test('changing the spread or the adjustment count invalidates saved sizes', () => {
  const fixed = { ...example, gainStandardDeviation: null }
  const plan = planStudy(fixed)
  const regression = { ...fixed.regression, adjusted: ['Prior grade'] }
  const one = planStudy({ ...fixed, regression }, plan)
  expect(one.bySize[0]?.size).toBe(5)
  expect(one.sizes.power.size).toBeLessThan(132)
  const wider = planStudy({ ...fixed, regression: { ...regression, spread: 1 } }, one)
  expect(wider.sizes.power.size).toBeGreaterThan(132)
  expect(wider.sizes.assurance).toBeNull()
})

test('regression requires a graph and a p-value test, even across an untyped worker message', () => {
  for (const change of [{ regression: undefined }, { analysis: 'PosteriorProbability' }]) {
    expect(() => planStudy({ ...example, ...change } as StudyInputs)).toThrow(/p-value/)
  }
})

test('formulas retain initials and the report keeps graph names inside table cells', () => {
  const regression = { cause: 'A', outcome: 'IQ', adjusted: ['T2', 'Prior grade'], spread: 1 }
  expect(formula(regression)).toBe('IQ ~ A + T2 + prior grade')
  const plan = planStudy({ ...example, gainStandardDeviation: null, regression: { ...regression, cause: 'A | <B>' } })
  const { markdown, html } = report(plan)
  expect(markdown).toContain('A \\| &lt;B&gt;')
  expect(html).toContain('A | &lt;B&gt;')
  expect(exampleCode(plan)).not.toContain('A | <B>')
})
