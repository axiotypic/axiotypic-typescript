import { expect, test } from 'vitest'
import files from '../../../test-data/axiotypic-dotnet/study-designer-files.json' with { type: 'json' }
import { readGraph, writeGraph } from '../src/graph-file.ts'
import { tutoring } from '../src/graph.ts'

test.each(files.valid)('opens and saves the .NET graph file: $name', ({ text, saved, paddedTo, isDagitty }) => {
  const { study, note } = readGraph(text.padEnd(paddedTo ?? 0))
  expect(note !== null).toBe(Boolean(isDagitty))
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

test('names that the .NET reader keeps distinct stay distinct after import', () => {
  const names = ['Straße', 'STRASSE', '\u0131', 'I', '\u017f', 'S']
  const { study } = readGraph('dag { ' + names.map((name) => JSON.stringify(name)).join(' ') + ' }')
  expect(study.variables.map((v) => v.name)).toEqual(names)
  expect(readGraph(writeGraph(study)).study).toEqual(study)
})
