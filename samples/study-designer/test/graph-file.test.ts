import { expect, test } from 'vitest'
import files from '../../../test-data/axiotypic-dotnet/study-designer-files.json' with { type: 'json' }
import { questionProblem } from '../src/analysis.ts'
import { readGraph, writeGraph } from '../src/graph-file.ts'
import { frame, place } from '../src/drawing.ts'
import { arrange, choose, connect, removeVariable, tutoring } from '../src/graph.ts'

test.each(files.valid)('opens and saves the .NET graph file: $name', ({ name, text, saved, paddedTo, isDagitty }) => {
  const { study, note } = readGraph(text.padEnd(paddedTo ?? 0))
  expect(note !== null).toBe(Boolean(isDagitty))
  // The pinned file predates axiotypic-dotnet#2560. Reproduce its saved question by choosing Prior grade explicitly.
  if (name === 'DAGitty with two exposures and a name in quotes' && saved?.cause) {
    expect(study.cause).toBeNull()
    expect(note).toContain('Prior grade and T')
    const selected = choose(study, 'cause', 0)
    expect(JSON.parse(writeGraph(selected))).toMatchObject(saved)
    return
  }
  // For DAGitty without positions the reader chooses the layout.
  expect(JSON.parse(writeGraph(study))).toMatchObject(saved ?? JSON.parse(text))
})

test('the tutoring study survives a version 1 round trip', () => {
  const saved = writeGraph(tutoring)
  expect(saved).toContain('"format": "study-designer-causal-graph"')
  expect(readGraph(saved).study).toEqual(tutoring)
})

test('reads Windows version 1 JSON with omitted fields, hidden variables and escaped names', () => {
  const text = String.raw`{
    "format":"study-designer-causal-graph","version":1,
    "variables":[
      {"name":"A","isMeasured":true,"x":0,"y":0},
      {"name":"B","isMeasured":true,"x":1,"y":1},
      {"name":"Unseen \u03B2","isMeasured":false,"x":0.7,"y":0.75}
    ],
    "arrows":[{"from":"A","to":"B","effect":-0.375}],
    "cause":"A","adjusted":[],"targetPercent":90
  }`
  const { study, note } = readGraph(text)
  expect(note).toBeNull()
  expect(study).toMatchObject({ cause: 0, outcome: null, targetPercent: 90, people: null })
  expect(study.variables[2]).toMatchObject({ name: 'Unseen β', isMeasured: false })
  expect(JSON.parse(writeGraph(study))).toEqual(JSON.parse(text))
})

test.each([
  ['"version": 1', '"version": 2'],
  ['"version": 1', '"version": 1.0'],
  ['"version": 1', '"version": 1, "version": 1'],
  ['"version": 1', '"version": 1, "extra": true'],
  ['"isMeasured": true', '"isMeasured": true, "extra": true'],
  ['"name": "Score"', String.raw`"name": "Score", "na\u006de":"Score"`],
  ['"name": "Score"', '"name": "prior grade"'],
  ['"name": "Score"', '"name": null'],
  ['"variables": [', '"variables": [null,'],
  ['"adjusted": [', '"adjusted": [null,'],
  ['"arrows": [', '"arrows": [null,'],
  ['"effect": 0.45', '"effect": 0.45, "effect": 0.45'],
  ['"effect": 0.45', '"effect": 0.45, "extra": 5'],
  ['"effect": 0.45', '"effect": 45'],
  ['"effect": 0.45', '"effect": "1"'],
  ['"cause": "Tutoring"', '"cause": "Score"'],
  ['"outcome": "Score"', '"outcome": "Other"'],
  ['"from": "Distance"', '"from": "Practice"'],
  ['"from": "Distance"', '"from": "Other"'],
  ['"adjusted": [', '"adjusted": ["Score",'],
  ['"adjusted": [', '"adjusted": ["Unknown",'],
  ['"isMeasured": true', '"isMeasured": false'],
  ['"people": 150', '"people": 1e400'],
])('refuses invalid study case %#', (old, changed) => {
  const text = writeGraph(tutoring)
  expect(text).toContain(old)
  expect(() => readGraph(text.replace(old, changed))).toThrow()
})

test('checks the byte limit even for multibyte text', () => {
  expect(() => readGraph('β'.repeat(500_001))).toThrow(/bytes/)
  expect(() => readGraph('dag { ' + Array.from({ length: 16 }, (_, i) => 'v' + i).join(' ') + ' }')).toThrow(/15/)
  for (const text of ['', '{', '{}', 'dag {}', 'dag { a -> b -> a }', 'dag { A [latent adjusted] }'])
    expect(() => readGraph(text)).toThrow()
})

test('DAGitty preserves a complete layout, fits the coordinates and explains the initial effects', () => {
  const { study, note } = readGraph(`dag {
    Grade [adjusted,pos="0,-2"] Motivation [latent,pos="1,-1"]
    Tutoring [exposure,pos="-1,0"] Score [outcome,pos="3,2"]
    Grade -> Tutoring -> Score Grade -> Score Motivation -> Score
  }`)
  expect(note).toContain('0.2')
  expect(study).toMatchObject({ cause: 2, outcome: 3, adjusted: [0], people: 150, targetPercent: 80 })
  expect(study.variables[0]).toMatchObject({ x: 0.25, y: 0 })
  expect(study.variables[1]).toMatchObject({ isMeasured: false })
  expect(study.variables[3]).toMatchObject({ x: 1, y: 1 })
  expect(study.arrows).toHaveLength(4)
  expect(study.arrows.every((a) => a.effect === 0.2)).toBe(true)
})

test('DAGitty places every variable automatically when any position is missing', () => {
  const { study } = readGraph('dag { a [pos="0,2"] a -> b -> c }')
  expect(study.variables.map((v) => v.y)).toEqual([0, 0.5, 1])
})

test.each([
  ['X [e] W [e] Y [o] X -> Y W -> Y', null, 'Y', 'Choose the cause.'],
  ['X [e] Y [o] Z [o] X -> Y X -> Z', 'X', null, 'Choose the outcome.'],
  ['X [e] W [e] Y [o] Z [o] X -> Y W -> Z', null, null, 'Choose the cause and the outcome.'],
  ['X [e,o] W [e,o] X -> W', null, null, 'Choose the cause and the outcome.'],
  ['X [e,o] W [e] W -> X', 'W', 'X', null],
  ['W [e] X [e,o] W -> X', 'W', 'X', null],
  ['X [e,o] Y [o] X -> Y', 'X', 'Y', null],
] as const)('DAGitty resolves only unambiguous roles in %s', (text, cause, outcome, problem) => {
  const { study } = readGraph('dag { ' + text + ' }')
  const name = (id: number | null) => (id === null ? null : study.variables[id]?.name)
  expect([name(study.cause), name(study.outcome)]).toEqual([cause, outcome])
  expect(questionProblem(study)).toBe(problem)
  expect(readGraph(writeGraph(study)).study).toEqual(study)
})

test('DAGitty lists only the remaining candidates after reserving the sole outcome or cause', () => {
  const causes = readGraph('dag { X [e,o] W [e] V [e] W -> X V -> X }')
  expect(causes.study).toMatchObject({ cause: null, outcome: 0 })
  expect(causes.note).toContain('X as the outcome')
  expect(causes.note).toContain('possible causes are W and V')
  expect(causes.note).toContain('joint effect')
  const outcomes = readGraph('dag { X [e,o] W [o] V [o] X -> W X -> V }')
  expect(outcomes.study).toMatchObject({ cause: 0, outcome: null })
  expect(outcomes.note).toContain('X as the cause')
  expect(outcomes.note).toContain('possible outcomes are W and V')
  expect(outcomes.note).not.toContain('joint effect')
  expect(() => readGraph('dag { X [e,o] }')).toThrow(/different variables/)
})

test('choosing an imported cause removes only that variable from the adjustment', () => {
  const { study } = readGraph('dag { X [exposure] W [exposure,adjusted] Y [outcome] W -> X -> Y W -> Y }')
  expect(study).toMatchObject({ cause: null, outcome: 2, adjusted: [1] })
  expect(choose(study, 'cause', 0).adjusted).toEqual([1])
  expect(choose(study, 'cause', 1).adjusted).toEqual([])
})

test('names that the .NET reader keeps distinct stay distinct after import', () => {
  const names = ['Straße', 'STRASSE', '\u0131', 'I', '\u017f', 'S']
  const { study } = readGraph('dag { ' + names.map((name) => JSON.stringify(name)).join(' ') + ' }')
  expect(study.variables.map((v) => v.name)).toEqual(names)
  expect(readGraph(writeGraph(study)).study).toEqual(study)
})

test.each(['\u2028', '\u2029'])('reject an embedded Unicode line break %j', (separator) => {
  expect(() => readGraph(writeGraph(tutoring).replaceAll('Score', 'Test' + separator + 'score'))).toThrow(/one line/)
})

function withHeight(token: string) {
  return readGraph(writeGraph(tutoring).replace('"version": 1', '"version": 1, "lines": ' + token)).study
}

test('only save extra lines and limit them to the maximum graph height', () => {
  for (const token of ['null', '-2147483648', '5']) expect(writeGraph(withHeight(token))).toBe(writeGraph(tutoring))
  expect(JSON.parse(writeGraph(withHeight('7')))).toMatchObject({ lines: 7 })
  expect(JSON.parse(writeGraph(withHeight('2147483647')))).toMatchObject({ lines: 15 })
})

test.each(['6.0', '6e0', '"6"', 'true', '-2147483649', '2147483648', '6, "lines": 7'])(
  'reject an invalid lines field %s',
  (token) => expect(() => withHeight(token)).toThrow(),
)

test('keep the drawing height after reversing an arrow or removing a variable until Arrange', () => {
  const { study } = readGraph('dag { A -> B -> C -> D -> E -> F -> G -> H -> I -> J -> K -> L -> M -> N -> O }')
  expect(writeGraph(study)).not.toContain('"lines"')
  const middle = study.arrows[7]
  if (!middle) throw new Error('Missing arrow.')
  const reversed = connect(study, { ...middle, from: middle.to, to: middle.from }, middle)
  expect(JSON.parse(writeGraph(reversed))).toMatchObject({ lines: 15 })
  const shorter = removeVariable(study, 7)
  const reopened = readGraph(writeGraph(shorter)).study
  expect(frame(reopened, 600).height).toBe(frame(study, 600).height)
  expect(writeGraph(arrange(reopened))).not.toContain('"lines"')
  expect(frame(arrange(reopened), 600).height).toBeLessThan(frame(study, 600).height)
})

test('the eighth variable needs a sixth line even without arrows', () => {
  const { study } = readGraph('dag { A B C D E F G H }')
  expect(writeGraph(study)).not.toContain('"lines"')
  expect(JSON.parse(writeGraph(removeVariable(study, 0)))).toMatchObject({ lines: 6 })
})

test.each([338, 560])('a saved four-column layout stays readable at %i pixels', (available) => {
  const original = readGraph('dag { A B C D }').study
  // Earlier versions of Arrange spread four boxes across one row.
  const variables = original.variables.map((v, i) => ({ ...v, x: i / 3, y: 0.5 }))
  const { study } = readGraph(writeGraph({ ...original, variables }))
  expect(study.variables).toEqual(variables)
  const box = frame(study, available)
  let right = 0
  for (const v of study.variables) {
    const { x } = place(v, box)
    expect(x - box.boxWidth / 2).toBeGreaterThan(right)
    right = x + box.boxWidth / 2
  }
  expect(right).toBeLessThan(box.width)
})
