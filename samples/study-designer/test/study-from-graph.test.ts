import { expect, test } from 'vitest'
import { analyze } from '../src/analysis.ts'
import { adjust, tutoring, type Study } from '../src/graph.ts'
import { readGraph } from '../src/graph-file.ts'
import { defaults, problems, readInputs } from '../src/inputs.ts'
import { planStudy } from '../src/planner.ts'
import { exampleCode, report } from '../src/report.ts'
import { studyFromGraph } from '../src/study-from-graph.ts'

function transfer(study: Study, values = defaults) {
  const result = analyze(study)
  const next = studyFromGraph(study, result, values)
  if (!next) throw new Error('Expected a study to plan.')
  const input = readInputs(next)
  const plan = planStudy(input)
  expect(plan.planned.power).toBeCloseTo(result.current.power ?? NaN, 9)
  if (result.current.peopleNeeded !== null) expect(plan.sizes.power.size).toBe(result.current.peopleNeeded)
  return plan
}

test('the tutoring graph and the planner agree on power and required size in points', () => {
  const plan = transfer(tutoring)
  if (plan.input.design !== 'Regression') throw new Error('Expected a regression.')
  expect(plan.input.regression.spread).toBeCloseTo(0.7969435661444589, 12)
  expect(plan.input).toMatchObject({
    design: 'Regression',
    analysis: 'PValue',
    regression: {
      cause: 'Tutoring',
      outcome: 'Score',
      adjusted: ['Prior grade', 'Exam version'],
      lowersOutcome: false,
    },
    gain: 2,
    standardDeviation: 10,
    gainStandardDeviation: 1,
    size: 150,
    target: 0.8,
    claim: 'GainOnly',
    level: 0.025,
  })
  expect(plan.sizes.power.size).toBe(132)
  expect(plan.sizes.assurance?.size).toBe(231)
})

test('the planner converts the gain and its spread to the current score scale', () => {
  expect(transfer(tutoring, { ...defaults, standardDeviation: '15' }).input).toMatchObject({
    gain: 3,
    standardDeviation: 15,
    gainStandardDeviation: 1.5,
  })
})

test('the selected adjustment, size and target replace the previous study but keep a fixed gain fixed', () => {
  const study = { ...adjust(tutoring, [0]), people: 184, targetPercent: 89.5 }
  const values = { ...defaults, uncertain: false, standardDeviation: '15', level: '0.05', claim: 'GainOrLoss' as const }
  const plan = transfer(study, values)
  expect(plan.input).toMatchObject({
    regression: { adjusted: ['Prior grade'] },
    size: 184,
    target: 0.895,
    gain: 3,
    gainStandardDeviation: null,
    claim: 'GainOnly',
    level: 0.025,
  })
})

function simple(effect: number) {
  const { study } = readGraph('dag { T [exposure] Y [outcome] T -> Y }')
  return { ...study, arrows: [{ from: 0, to: 1, effect }] }
}

test('only a valid choice with positive spread and a nonzero total effect can continue', () => {
  for (const study of [adjust(tutoring, []), simple(0), simple(1e-9), simple(-1e-9), simple(1)]) {
    expect(studyFromGraph(study, analyze(study), defaults)).toBeNull()
  }
  const result = analyze(tutoring)
  for (const spread of [null, 0, -1, NaN, Infinity]) {
    const current = { ...result.current, spread }
    expect(studyFromGraph(tutoring, { ...result, current }, defaults)).toBeNull()
  }
})

test('a decrease is a positive gain with a negative regression coefficient', () => {
  const arrows = tutoring.arrows.map((a) => (a.from === 3 && a.to === 5 ? { ...a, effect: -0.5 } : a))
  const plan = transfer({ ...tutoring, arrows }, { ...defaults, standardDeviation: '' })
  expect(plan.input).toMatchObject({ gain: 4.2, gainStandardDeviation: 2.1, standardDeviation: 10 })
  for (const text of Object.values(report(plan))) {
    expect(text).toContain('score ~ tutoring + prior grade + exam version')
    expect(text).toContain('decrease in score')
    expect(text).toContain('4.2 points')
  }
  expect(exampleCode(plan)).toContain('const gain = -4.2')
  expect(exampleCode(plan)).toContain("'Less', 0.025")
})

// CausalPageTests.SmallStudy_IsCompleteOnTheOtherPage in the .NET sample.
test.each([
  [0.3, 0.001, 0.0003, 0.001],
  [0.01, 0.001, 0.00001, 0.001],
  [0.0001, 0.001, 0.0000001, 0.001],
  [0.000001, 0.00099, 0.00001, 10],
  [0.00000001, 0.001, 0.0000001, 10],
])('effect %s on a scale of %s gives a usable plan', (effect, scale, gain, points) => {
  const plan = transfer(simple(effect), { ...defaults, standardDeviation: String(scale) })
  expect(plan.input).toMatchObject({ gain, standardDeviation: points, gainStandardDeviation: gain / 2 })
  expect(plan.bySize.length).toBeGreaterThan(0)
  expect(exampleCode(plan)).toContain('const gain = ' + gain)
})

test('rounding in points distinguishes an exact midpoint from one just below it', () => {
  const study = simple(0.3)
  const form = studyFromGraph(study, analyze(study), { ...defaults, standardDeviation: '12.345678' })
  expect(form?.gain).toBe('3.703703')
  expect(form?.gainStandardDeviation).toBe('1.851851')

  const halfway = simple(0.10078125)
  const exact = studyFromGraph(halfway, analyze(halfway), defaults)
  expect(exact?.gain).toBe('1.007812')
})

test('a converted gain above the planner limit falls back to the default scale', () => {
  const { study } = readGraph('dag { Z T [exposure] Y [outcome] Z -> T Z -> Y T -> Y }')
  const arrows = [
    { from: 0, to: 1, effect: 0.9 },
    { from: 0, to: 2, effect: -1.2 },
    { from: 1, to: 2, effect: 1.2 },
  ]
  const adjusted = adjust({ ...study, arrows }, [0])
  const values = studyFromGraph(adjusted, analyze(adjusted), { ...defaults, standardDeviation: '100000' })
  if (!values) throw new Error('Expected a study to plan.')
  const input = readInputs(values)
  expect(input).toMatchObject({ gain: 12, standardDeviation: 10, gainStandardDeviation: 6 })
  expect(Object.values(problems(input)).some(Boolean)).toBe(false)
})
