import { assert, expect, test } from 'vitest'
import reference from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { analyze, applyRemedy } from '../src/analysis.ts'
import { adjust, tutoring, updateVariable, variable, type Study } from '../src/graph.ts'
import { readGraph } from '../src/graph-file.ts'
import { analysisReport, describeAnalysis } from '../src/analysis-report.ts'

test('the tutoring study ranks all 32 adjustments by validity and then required size', () => {
  const result = analyze(tutoring)
  expect(result.effect).toBeCloseTo(0.2, 12)
  expect(result.choices).toHaveLength(32)
  for (const expected of reference.tutoring.choices) {
    const row = result.choices.find(
      (c) => c.adjusted.map((id) => variable(tutoring, id).name).join('|') === expected.adjusted.join('|'),
    )
    expect(row?.valid).toBe(expected.valid)
    expect(row?.faults.map((f) => f.code).toSorted()).toEqual([...expected.faults].toSorted())
    if (!expected.valid) expect(row?.peopleNeeded).toBeNull()
  }
  expect(result.choices.filter((c) => c.valid).map((c) => [c.adjusted, c.peopleNeeded])).toEqual([
    [[0, 1], 132],
    [[0, 1, 2], 162],
    [[0], 178],
    [[0, 2], 219],
  ])
  expect(result.current.power).toBeCloseTo(0.8511812558921719, 9)
  expect(result.current.spread).toBeCloseTo(0.7969435661444589, 12)
  const none = result.choices.find((c) => !c.adjusted.length)
  expect(none?.finds).toBeCloseTo(0.36, 12)
  expect(none?.peopleNeeded).toBeNull()
})

function graph(text: string): Study {
  const { study } = readGraph('dag { T [exposure] Y [outcome] ' + text + ' }')
  return { ...study, arrows: study.arrows.map((a) => ({ from: a.from, to: a.to, effect: 0.3 })) }
}

function replace(study: Study, from: number, to: number, effect: number) {
  return { ...study, arrows: study.arrows.map((a) => (a.from === from && a.to === to ? { ...a, effect } : a)) }
}

// The front-door examples in the .NET Study Designer's CausalAnalystTests.
const hiddenCause = 'U [latent] U -> T U -> Y '
test.each([
  ['T -> M M -> Y', 'M', '', 0.09],
  ['T -> M M -> Y B -> Y', 'M', '', 0.09],
  ['T -> A A -> M M -> Y', 'A', '', 0.027],
  ['T -> M M -> Y W -> M W -> Y', 'M', 'W', 0.09],
  ['T -> M M -> Y T -> N N -> Y', 'M N', '', 0.18],
] as const)('a smallest front-door set recovers the total effect for %s', (arrows, carriers, others, effect) => {
  const study = graph(hiddenCause + arrows)
  const { hasAnswer, current, frontDoor } = analyze(study)
  const names = (ids: number[]) => ids.map((id) => variable(study, id).name).join(' ')
  expect(hasAnswer).toBe(false)
  expect(current.valid).toBe(false)
  expect(current.peopleNeeded).toBeNull()
  assert.isNotNull(frontDoor)
  expect(names(frontDoor.carriers)).toBe(carriers)
  expect(names(frontDoor.others)).toBe(others)
  expect(frontDoor.steps).toHaveLength(frontDoor.carriers.length)
  expect(frontDoor.finds).toBeCloseTo(effect, 12)
})

test.each([
  hiddenCause + 'T -> M M -> Y T -> Y',
  hiddenCause + 'M [latent] T -> M M -> Y',
  hiddenCause + 'U -> M T -> M M -> Y',
  hiddenCause + 'T -> M M -> Y W [latent] W -> M W -> Y',
  hiddenCause + 'C -> T C -> M T -> M M -> Y',
  hiddenCause,
  'Y -> T',
  'C -> T C -> Y T -> M M -> Y',
])('skip front-door analysis when the rule fails or ordinary adjustment works for %s', (arrows) => {
  expect(analyze(graph(arrows)).frontDoor).toBeNull()
})

test('front-door analysis uses one joint outcome regression and keeps only the carriers', () => {
  const base = graph(hiddenCause + 'T -> M M -> Y T -> N N -> Y M -> N W -> M W -> Y')
  const study = {
    ...base,
    arrows: base.arrows.map((a) =>
      variable(base, a.from).name === 'N' ? { from: a.from, to: a.to, effect: -0.3 } : a,
    ),
  }
  const result = analyze(study)
  // T also reaches N through M. Counting that path again in M's outcome coefficient would bias the sum.
  expect(result.frontDoor?.finds).toBeCloseTo(0.3 * 0.3 - 0.39 * 0.3, 12)
  const view = describeAnalysis(study, result)
  expect(view.frontDoor?.rows).toEqual([
    ['M ~ T', 'T', '0.30'],
    ['N ~ T', 'T', '0.39'],
    ['Y ~ T + M + N + W', 'M and N', '0.30, -0.30'],
  ])
  const { markdown, html } = analysisReport(study, result)
  expect(markdown).toContain('## Front-door analysis')
  expect(markdown).toContain('add the products')
  expect(markdown).toContain('cannot calculate power or sample size')
  expect(html).toContain('<h2>Front-door analysis</h2>')
  expect(html).toContain('Y ~ T + M + N + W')
})

test('impossible effects keep the front-door set but suppress the estimates', () => {
  const base = graph(hiddenCause + 'T -> M M -> Y')
  const study = { ...base, arrows: base.arrows.map(({ from, to }) => ({ from, to, effect: 0.9 })) }
  const result = analyze(study)
  expect(result.impossible).toBeTruthy()
  expect(result.frontDoor?.finds).toBeNull()
  expect(analysisReport(study, result).markdown).not.toContain('Front-door analysis')
})

test('failure of both rules leaves other analyses open when there is a causal path', () => {
  const study = graph(hiddenCause + 'T -> M M -> Y C -> T C -> M')
  expect(describeAnalysis(study, analyze(study)).notice).toContain('Another kind of analysis may work')
  const reversed = graph('Y -> T')
  expect(describeAnalysis(reversed, analyze(reversed)).notice).not.toContain('Another kind of analysis may work')
})

test('the highlighted arrows separate bias from direct and indirect effects', () => {
  const result = analyze(adjust(tutoring, []))
  expect(result.effectArrows.map((a) => [a.from, a.to])).toEqual([
    [3, 4],
    [4, 5],
    [3, 5],
  ])
  expect(result.fault?.arrows).toEqual([
    { from: '0', to: '3' },
    { from: '0', to: '5' },
  ])
  expect(result.current.power).toBeCloseTo(0.995581800884883, 9)
  expect(analyze(adjust(tutoring, [0, 1, 4])).current.finds).toBeCloseTo(0.12, 12)
  expect(analyze(adjust(tutoring, [0, 1, 6])).current.finds).toBeCloseTo(0.12826578188903345, 12)
})

test('identical regressions keep the adjustment decision and the degrees of freedom of each choice', () => {
  const study = replace(replace(graph('A -> T A -> Y T -> Y B C'), 2, 0, 0), 2, 1, 0)
  const result = analyze(study)
  const find = (ids: number[]) => result.choices.find((choice) => choice.adjusted.join() === ids.join())
  const valid = find([2])
  const invalid = find([3])
  expect(valid?.finds).toBe(invalid?.finds)
  expect(valid?.spread).toBe(invalid?.spread)
  expect(valid?.peopleNeeded).toBeGreaterThan(0)
  expect(invalid?.peopleNeeded).toBeNull()
  expect(invalid?.faults[0]?.code).toBe('OpenBackDoor')
  expect(find([2, 3])?.power).toBeLessThan(valid?.power ?? NaN)
  expect(find([2, 3])?.power).toBe(find([2, 4])?.power)
})

test('a negative effect has the same power and required size as a positive one', () => {
  const study = graph('T -> Y')
  const down = analyze(replace(study, 0, 1, -0.3))
  const up = analyze(study)
  expect(down.effect).toBeCloseTo(-0.3, 12)
  expect(down.current.power).toBeCloseTo(up.current.power ?? NaN, 12)
  expect(down.current.peopleNeeded).toBe(up.current.peopleNeeded)
})

test('canceling causal paths and canceling sources of bias have different meanings', () => {
  const canceled = analyze(replace(graph('T -> M -> Y T -> Y'), 0, 1, -0.09))
  expect(canceled.effect).toBeCloseTo(0, 12)
  expect(canceled.current.valid).toBe(true)
  expect(canceled.current.power).toBeCloseTo(0.025, 9)
  expect(canceled.current.peopleNeeded).toBeNull()
  const biased = analyze(replace(graph('A -> T A -> Y B -> T B -> Y T -> Y'), 3, 1, -0.3))
  expect(biased.current.finds).toBeCloseTo(0.3, 12)
  expect(biased.effect).toBeCloseTo(0.3, 12)
  expect(biased.current.valid).toBe(false)
  expect(biased.current.peopleNeeded).toBeNull()
  const tiny = analyze(replace(graph('T -> Y'), 0, 1, 0.0001))
  expect(tiny.current.peopleNeeded).toBeNull()
})

test('impossible effects suppress estimates and power but preserve structural checks', () => {
  const study = replace(replace(graph('T -> Y B -> Y'), 0, 1, 0.9), 2, 1, 0.5)
  const result = analyze(study)
  expect(result.impossible?.id).toBe(1)
  expect(result.impossible?.explained).toBeCloseTo(1.06, 12)
  const report = analysisReport(study, result)
  expect(report.markdown).toContain('106%')
  expect(report.markdown).toContain('| Regression | Y ~ T |')
  expect(report.markdown).not.toContain('Estimated effect')
  expect(report.html).not.toContain('NaN')
  expect(result.effect).toBeNull()
  expect(result.current.valid).toBe(true)
  for (const row of result.choices)
    expect(row).toMatchObject({ finds: null, spread: null, power: null, peopleNeeded: null })
  expect(analyze(replace(graph('T -> Y'), 0, 1, 0.9999)).impossible).not.toBeNull()
})

test.each([
  [0.4, 0.8224288567683334, 142, 0.4134, 0.4651, 0.124, 0.2067],
  [-0.4, 0.7561985276756911, 167, -0.3878, 0.4363, 0.1163, 0.1939],
])('measuring or randomizing works when prior grade has effect %s on score', (effect, power, size, ...expected) => {
  const hidden = updateVariable(replace(tutoring, 0, 5, effect), 0, { isMeasured: false })
  const result = analyze(hidden)
  expect(result.hasAnswer).toBe(false)
  expect(result.remedies).toHaveLength(2)
  const [measure, random] = result.remedies
  if (!measure || !random) throw new Error('Missing remedies.')
  expect(measure.measure).toEqual([0])
  expect(measure.choice.adjusted).toContain(0)
  expect(random.choice.power).toBeCloseTo(power, 5)
  expect(random.choice.peopleNeeded).toBe(size)
  const moved = updateVariable(hidden, 0, { x: 0.15, y: 0.9 })
  for (const remedy of [measure, random]) {
    const after = applyRemedy(moved, remedy)
    expect(variable(after, 0)).toMatchObject({ x: 0.15, y: 0.9 })
    expect(analyze(after).current).toEqual(remedy.choice)
  }
  const after = applyRemedy(hidden, random)
  expect(after.arrows.some((a) => a.to === 3)).toBe(false)
  for (const [index, from] of [0, 1, 3, 4].entries()) {
    expect(after.arrows.find((a) => a.from === from && a.to === 5)?.effect).toBeCloseTo(expected[index] as number, 4)
  }
})

test('two hidden common causes need both measured and a reversed arrow needs a new design', () => {
  const result = analyze(graph('A [latent] B [latent] A -> T A -> Y B -> T B -> Y T -> Y'))
  expect(result.choices.every((c) => !c.valid)).toBe(true)
  expect(result.remedies.map((r) => r.measure)).toEqual([[2, 3], []])
  const reversed = analyze(graph('Y -> T'))
  expect(reversed.hasAnswer).toBe(false)
  expect(reversed.effect).toBe(0)
  expect(reversed.current.peopleNeeded).toBeNull()
  expect(analyze(graph('A [latent] B [latent] A -> T A -> C B -> C B -> Y C -> T T -> Y')).fault?.code).toBe(
    'OpenedCollider',
  )
})

test('compare all subsets through ten variables and limit larger searches to useful sets', () => {
  const pairs = Array.from({ length: 6 }, (_, n) => 'A' + n + ' -> T A' + n + ' -> B' + n + ' -> Y ')
  const all = analyze(graph(pairs.slice(0, 5).join('') + 'T -> Y'))
  expect(all.choices).toHaveLength(1024)
  const study = adjust(graph(pairs.join('') + 'T -> Y'), [2, 3])
  const result = analyze(study)
  expect(result.choiceCount).toBe(4096)
  expect(describeAnalysis(study, result).coverage).toContain('Partial comparison')
  expect(result.current.adjusted).toEqual([2, 3])
  expect(result.choices.some((c) => !c.adjusted.length)).toBe(true)
  expect(result.choices.length).toBeGreaterThanOrEqual(64)
  expect(result.choices.length).toBeLessThanOrEqual(66)
  expect(result.choices[0]?.adjusted.map((id) => variable(study, id).name)).toEqual([
    'B0',
    'B1',
    'B2',
    'B3',
    'B4',
    'B5',
  ])
})

test('the prediction list stops at 100 and excludes hidden variables', () => {
  const study = graph(Array.from({ length: 13 }, (_, i) => 'X' + i).join(' '))
  const result = analyze(study)
  expect(result.predictions).toHaveLength(100)
  expect(result.hasAllPredictions).toBe(false)
  expect(analysisReport(study, result).markdown).toContain('first 100 predictions')
  const hidden = analyze(updateVariable(study, 2, { isMeasured: false }))
  expect(hidden.predictions).toHaveLength(91)
  expect(hidden.hasAllPredictions).toBe(true)
  expect(hidden.predictions.every((p) => p.first !== 2 && p.second !== 2)).toBe(true)
})

test('only a complete question with measured endpoints can be compared', () => {
  for (const invalid of [
    { cause: null },
    { outcome: null },
    { people: 19 },
    { people: null },
    { people: 100001 },
    { people: 22.1 },
    { targetPercent: 2.5 },
    { targetPercent: 100 },
  ])
    expect(() => analyze({ ...tutoring, ...invalid })).toThrow(RangeError)
  expect(() => analyze(updateVariable(tutoring, 3, { isMeasured: false }))).toThrow(/Measure/)
})

test('reports include the selected estimate, ranked choices and predictions, escaping user names', () => {
  const study = updateVariable(adjust(tutoring, []), 0, { name: 'Prior | <grade>' })
  const result = analyze(study)
  const { markdown, html } = analysisReport(study, result)
  expect(markdown).toContain('Prior \\| &lt;grade&gt;')
  expect(html).toContain('Prior | &lt;grade&gt;')
  for (const text of [markdown, html]) {
    expect(text).toContain('0.36')
    expect(text).toContain('0.16')
    expect(text).toContain('132')
    expect(text).toContain('Predictions')
    expect(text).toContain('More people cannot remove this bias.')
  }
})

test('the report uses the new scale after randomization', () => {
  const study = updateVariable(tutoring, 0, { isMeasured: false })
  const changes = analysisReport(study, analyze(study)).markdown.split('## Changes to the study')[1]
  expect(changes).toContain('| Randomize Tutoring | Exam version | 0.21 | 82.2% | 142 |')
  expect(changes).not.toContain('| Bias |')
})
