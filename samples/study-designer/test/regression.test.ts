import { NormalDistribution } from '@axiotypic/statistics'
import { expect, test } from 'vitest'
import { problems, type StudyInputs } from '../src/inputs.ts'
import { planStudy, searchLimit } from '../src/planner.ts'
import { formula, regressionTest } from '../src/regression.ts'
import { exampleCode, report } from '../src/report.ts'

const example = {
  design: 'Regression',
  analysis: 'PValue',
  regression: {
    cause: 'Tutoring',
    outcome: 'Score',
    adjusted: ['Prior grade', 'Exam version'],
    spread: 0.7969435661444589,
  },
  standardDeviation: 10,
  gain: 2,
  gainStandardDeviation: 1,
  level: 0.025,
  target: 0.8,
  size: 150,
  claim: 'GainOnly',
} satisfies StudyInputs

// Independent SciPy values in StudyPlannerTests.SmallRegression_MatchesTheReference.
test('a small regression averages over variation in the cause for either claim', () => {
  const twoSided = regressionTest(10 * example.regression.spread, 2, 'TwoSided', example.level)
  expect(twoSided.getPower(12, 2)).toBeCloseTo(0.05727006063062786, 9)
  const plan = planStudy({ ...example, size: 12 })
  expect(plan.planned.power).toBeCloseTo(0.0974730149348409, 9)
  expect(plan.planned.exaggeration).toBeCloseTo(3.1284813229573847, 9)
  expect(plan.assurance).toBeCloseTo(0.10868495082086084, 9)
  const tail = plan.expected.filter((p) => p.x >= plan.cutoff)
  const area = tail.slice(1).reduce((sum, point, i) => {
    const previous = tail[i]
    if (!previous) throw new Error('Missing point on the curve.')
    return sum + ((point.x - previous.x) * (point.y + previous.y)) / 2
  }, 0)
  expect(area).toBeCloseTo(plan.planned.power, 3)
})

test('the planner scales the spread into points and counts all 150 people', () => {
  const plan = planStudy(example)
  expect(plan.planned).toMatchObject({ size: 150, degreesOfFreedom: 146 })
  expect(plan.planned.exaggeration).toBeCloseTo(1.08900090963205, 9)
  expect(plan.planned.power).toBeCloseTo(0.8511812558921719, 9)
  expect(plan.assurance).toBeCloseTo(0.7186470910392945, 9)
  expect(plan.sizes.power.size).toBe(132)
  expect(plan.sizes.assurance?.size).toBe(230)
  expect(plan.cutoff).toBeCloseTo(1.30799616579025, 9)
  expect(plan.smallestGain).toBeCloseTo(1.864360336282319, 9)
  expect(plan.powerWithLargerSpread).toBeCloseTo(0.7084082817719584, 9)
  expect(plan.bySize[0]?.size).toBe(6)
})

test('the graph in standard deviations and the planner in points give the same first sizes', () => {
  const { spread } = example.regression
  const coefficient = regressionTest(spread, 2, 'Greater', 0.025)
  const effects = new NormalDistribution(0.2, 0.1)
  const power = coefficient.findSize(0.8, 0.2, 100_000)
  const assurance = coefficient.findSize(0.8, effects, 100_000)
  expect(power).toMatchObject({ status: 'Found', size: 132 })
  expect(assurance).toMatchObject({ status: 'Found', size: 230 })
  expect(coefficient.getPower(131, 0.2)).toBeLessThan(0.8)
  expect(coefficient.getPower(132, 0.2)).toBeGreaterThanOrEqual(0.8)
  expect(coefficient.getProbabilityOfSuccess(229, effects)).toBeLessThan(0.8)
  expect(coefficient.getProbabilityOfSuccess(230, effects)).toBeGreaterThanOrEqual(0.8)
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
  expect(coefficient.getPower(150, -0.2)).toBeCloseTo(0.8511812558921719, 9)
  expect(coefficient.findEffect(150, 0.8)).toBeCloseTo(-0.1864360336282319, 9)
  expect(coefficient.findSize(0.8, -0.2, 100_000).size).toBe(132)
  expect(coefficient.findSize(0.8, 0.2, 100_000).status).toBe('OutOfReach')
  expect(coefficient.findSize(0.8, effects, 100_000).size).toBe(230)
  expect(coefficient.findSize(effects.cumulativeProbability(0), effects, 100_000).status).toBe('OutOfReach')

  const plan = planStudy({ ...example, regression, claim: 'GainOrLoss', level: 0.05 })
  expect(plan.planned.power).toBeCloseTo(regressionTest(regression.spread, 2, 'TwoSided', 0.05).getPower(150, -0.2), 9)
  expect(plan.assurance).toBeCloseTo(coefficient.getProbabilityOfSuccess(150, effects), 9)
  expect(plan.sizes.assurance?.size).toBe(230)
  for (const text of Object.values(report(plan))) {
    expect(text).toContain('score ~ tutoring + prior grade + exam version')
    expect(text).toContain('decrease in score')
    expect(text).toContain('230 people')
  }
  const code = exampleCode(plan)
  expect(code).toContain('const gain = -2')
  expect(code).toContain("'Less', 0.025")
})

// Independent SciPy values from StudyPlannerTests.RegressionGoals_MatchTheReference.
test.each([
  [150, 3, 5.532099481826542e-7, 0.9586518410771161, 0.69541097590432],
  [12, 12, 0.04787747518816476, 0.48206786992585593, 0.10324500632178192],
])('regression planning goals for %i people', (size, narrowWidth, wrong, narrow, success) => {
  const plan = planStudy({ ...example, size, claim: 'GainOrLoss', level: 0.05, gainThatMatters: 1, narrowWidth })
  expect(plan.planned.wrongSignRate).toBeCloseTo(wrong, 9)
  expect(plan.narrow).toBeCloseTo(narrow, 9)
  expect(plan.assurance).toBeCloseTo(success, 9)
  expect(plan.sizes.assurance?.ceiling).toBeCloseTo(0.8413447460685429, 12)
  if (narrowWidth === 3) expect(plan.sizes.narrow?.size).toBe(132)
})

test('a regression just below the width target at 64 needs 65 people', () => {
  const regression = { ...example.regression, adjusted: [], spread: 1 }
  const plan = planStudy({ ...example, regression, size: 64, claim: 'GainOrLoss', level: 0.05, narrowWidth: 5.60506 })
  expect(plan.narrow).toBeCloseTo(0.79999887, 7)
  expect(plan.sizes.narrow?.size).toBe(65)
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

test('the coefficient test still rejects invalid t-test parameters', () => {
  for (const level of [0, 1e-14, 0.5, 1, NaN])
    expect(() => regressionTest(1, 0, 'Greater', level).getPower(20, 1)).toThrow(RangeError)
  const coefficient = regressionTest(1, 0, 'Greater', 0.025)
  expect(() => coefficient.getResult(20, Infinity)).toThrow(RangeError)
  expect(() => coefficient.findSize(0.8, NaN, 100)).toThrow(RangeError)
})

test.each([
  [2, 0.7969435661444589, 0.895, 172],
  [1, 0.9360504666899516, 0.8, 178],
])(
  'the tutoring regression with %i adjustments crosses its target at the first sufficient size',
  (k, spread, target, n) => {
    const coefficient = regressionTest(spread, k, 'Greater', 0.025)
    expect(coefficient.getPower(n - 1, 0.2)).toBeLessThan(target)
    expect(coefficient.getPower(n, 0.2)).toBeGreaterThanOrEqual(target)
  },
)

test('the expected curve peaks near the gain even when both initial densities round to zero', () => {
  const plan = planStudy({
    ...example,
    regression: { cause: 'T', outcome: 'Y', adjusted: [], spread: Math.sqrt(1 - 0.95 ** 2) },
    size: 100_000,
    gain: 9.5,
    gainStandardDeviation: null,
  })
  const peak = plan.expected.reduce((best, point) => (point.y > best.y ? point : best))
  expect(peak.y).toBeGreaterThan(0)
  expect(peak.x).toBeCloseTo(9.5, 2)
})

// Independent integration with SciPy's quad_vec and Student t probabilities.
test('a large effect also needs finer integration at the usual test level', () => {
  const coefficient = regressionTest(1, 0, 'Greater', 0.025)
  expect(coefficient.getPower(4, 6)).toBeCloseTo(0.9007922552164358, 9)
})

test('a strict test needs five people when four fall just below the power target', () => {
  const coefficient = regressionTest(0.01, 0, 'Greater', 0.000001)
  expect(coefficient.getPower(4, 5)).toBeCloseTo(0.6464470513, 9)
  expect(coefficient.findSize(0.6465, 5, 100)).toMatchObject({ status: 'Found', size: 5 })
})
