import { expect, test } from 'vitest'
import { analyze, applyRemedy } from '../src/analysis.ts'
import { analysisReport } from '../src/analysis-report.ts'
import { variable, type Study } from '../src/graph.ts'
import { readGraph, writeGraph } from '../src/graph-file.ts'
import { defaults } from '../src/inputs.ts'
import { studyFromGraph } from '../src/study-from-graph.ts'

function example(graph: string, effects: Record<string, number>): Study {
  const { study } = readGraph('dag { T [exposure] Y [outcome] ' + graph + ' }')
  const arrows = study.arrows.map((a) => {
    const path = variable(study, a.from).name + ' -> ' + variable(study, a.to).name
    return { ...a, effect: effects[path] ?? 0.3 }
  })
  return { ...study, arrows }
}

test('opposing paths still cancel after random assignment and a file round trip', () => {
  const study = example('U [latent] M U -> T U -> Y U -> M T -> M M -> Y T -> Y', {
    'U -> T': 0.4,
    'U -> Y': 0.4,
    'T -> Y': -0.09,
  })
  // The direct effect of -0.09 cancels the indirect effect of 0.3 times 0.3 through M.
  const result = analyze(study)
  expect(result.effect).toBeCloseTo(0, 15)
  const random = result.remedies.find((r) => r.randomize)
  if (!random) throw new Error('Expected random assignment.')
  expect(random.choice.finds).toBeCloseTo(0, 15)
  expect(random.choice.peopleNeeded).toBeNull()
  const changed = applyRemedy(study, random)
  for (const graph of [changed, readGraph(writeGraph(changed)).study]) {
    const after = analyze(graph)
    expect(after.effect).toBeCloseTo(0, 15)
    expect(studyFromGraph(graph, after, defaults)).toBeNull()
  }
})

test('omit random assignment when it would explain too much of the outcome variance', () => {
  const study = example('P [latent] P -> T P -> Y T -> Y', { 'P -> T': -0.8, 'P -> Y': 1.58, 'T -> Y': 1.58 })
  const result = analyze(study)
  expect(result.impossible).toBeNull()
  expect(result.remedies.map((r) => r.measure)).toEqual([[2]])
})

test('an unrelated effect keeps its precision and needs no rescaling notice', () => {
  const study = example('Y -> T Y -> B', { 'Y -> B': 0.12345678 })
  const result = analyze(study)
  expect(result.remedies[0]?.randomize).toEqual([{ from: 1, to: 2, effect: 0.12345678 }])
  expect(analysisReport(study, result).markdown).not.toContain('scale of the effects')
})

test('random assignment keeps the extra line when it shortens a chain', () => {
  const study = example('A -> B -> C -> D -> Y -> T', {})
  const random = analyze(study).remedies.find((r) => r.randomize)
  if (!random) throw new Error('Expected random assignment.')
  const changed = applyRemedy(study, random)
  expect(writeGraph(study)).not.toContain('"lines"')
  expect(JSON.parse(writeGraph(changed))).toMatchObject({ lines: 6 })
})
