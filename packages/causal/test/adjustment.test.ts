import { expect, test } from 'vitest'
import { Dag, readDagitty } from '../src/index.ts'

function question(text: string) {
  return readDagitty('dag { ' + text + ' }').graph.totalEffect('T', 'Y')
}

test('a common cause and a reversed chain have different explanations and arrow directions', () => {
  const common = question('A -> {T Y} T -> Y')
  expect(common.checkAdjustment().diagnostics).toMatchObject([
    {
      code: 'OpenBackDoor',
      variables: ['A'],
      path: ['T', 'A', 'Y'],
      arrows: [
        { from: 'A', to: 'T' },
        { from: 'A', to: 'Y' },
      ],
    },
  ])
  expect(common.checkAdjustment(['A']).valid).toBe(true)
  const reversed = question('Y -> D -> T')
  const { diagnostics } = reversed.checkAdjustment()
  expect(diagnostics[1]?.message).toContain('outcome can cause')
  expect(diagnostics).toMatchObject([
    { code: 'NoCausalPath', isAdvisory: true },
    {
      code: 'OpenBackDoor',
      variables: ['D'],
      path: ['T', 'D', 'Y'],
      arrows: [
        { from: 'D', to: 'T' },
        { from: 'Y', to: 'D' },
      ],
    },
  ])
  expect(reversed.checkAdjustment(['D']).valid).toBe(true)
  expect(reversed.optimalAdjustmentSet()).toBeNull()
})

test('an input can block an indirect effect and open another path at the same time', () => {
  const effect = question('T -> M -> Y A -> {M Y} M -> D')
  expect(effect.checkAdjustment(['M']).diagnostics).toMatchObject([
    {
      code: 'BlockedCausalPath',
      path: ['T', 'M', 'Y'],
      arrows: [
        { from: 'T', to: 'M' },
        { from: 'M', to: 'Y' },
      ],
    },
    { code: 'OpenedCollider', path: ['T', 'M', 'A', 'Y'], openingRoutes: [['M']] },
  ])
  expect(effect.checkAdjustment(['D']).diagnostics).toMatchObject([
    { code: 'MediatorDescendant', variables: ['D'], path: ['M', 'D'] },
    { code: 'OpenedCollider', variables: ['D'], path: ['T', 'M', 'A', 'Y'], openingRoutes: [['M', 'D']] },
  ])
})

test('a result of the outcome can also be a common result of both endpoints', () => {
  const effect = question('T -> Y {T Y} -> C -> A -> B')
  const result = effect.checkAdjustment(['B', 'A', 'A'])
  expect(result.valid).toBe(false)
  expect(result.variables).toEqual(['A', 'B'])
  expect(result.diagnostics).toMatchObject([
    { code: 'OutcomeDescendant', path: ['Y', 'C', 'A'] },
    { code: 'OutcomeDescendant', path: ['Y', 'C', 'A', 'B'] },
    {
      code: 'OpenedCollider',
      variables: ['A', 'B'],
      path: ['T', 'C', 'Y'],
      arrows: [
        { from: 'T', to: 'C' },
        { from: 'Y', to: 'C' },
      ],
      openingRoutes: [['C', 'A']],
    },
  ])
})

test('only the harmless treatment descendant gets an advisory', () => {
  const effect = question('T -> {Y A B D} C -> {A B Y}')
  expect(effect.checkAdjustment(['A', 'B', 'D']).diagnostics).toMatchObject([
    { code: 'OpenedCollider' },
    { code: 'TreatmentDescendant', variables: ['D'], isAdvisory: true },
  ])
  expect(effect.checkAdjustment(['D']).valid).toBe(true)
})

test('a hidden common cause leaves no observed set, even when the limit is zero', () => {
  const effect = question('U [latent] U -> {T Y} T -> Y')
  expect(effect.checkAdjustment(['U']).diagnostics).toMatchObject([{ code: 'LatentInput' }])
  expect(effect.checkAdjustment().diagnostics).toMatchObject([{ code: 'OpenBackDoor', variables: [] }])
  expect(effect.minimalAdjustmentSets(0)).toMatchObject({
    sets: [],
    hasAdjustmentSet: false,
    isComplete: true,
    diagnostics: [{ code: 'NoAdjustmentSet' }],
  })
  const unsupported = question('T [latent] T -> Y')
  expect(unsupported.isSupported).toBe(false)
  expect(unsupported.hasAdjustmentSet()).toBe(false)
  expect(unsupported.checkAdjustment().diagnostics).toMatchObject([{ code: 'LatentEndpoint' }])
  expect(unsupported.minimalAdjustmentSets(1).isComplete).toBe(false)
})

test('the optimal set can differ from the empty minimal set or be unavailable', () => {
  const effect = question('T -> M -> Y P -> M')
  expect(effect.minimalAdjustmentSets(1).sets).toEqual([[]])
  expect(effect.optimalAdjustmentSet()).toEqual(['P'])
  const hidden = question('T -> M -> Y P -> M U [latent] U -> Y')
  expect(hidden.hasAdjustmentSet()).toBe(true)
  expect(hidden.optimalAdjustmentSet()).toBeNull()
})

test('a limit reports truncation only if there is another set', () => {
  const effect = question('T -> Y A -> T A -> B -> Y')
  expect(effect.minimalAdjustmentSets(0)).toMatchObject({ sets: [], hasAdjustmentSet: true, isComplete: false })
  expect(effect.minimalAdjustmentSets(1)).toMatchObject({ sets: [['A']], isComplete: false })
  expect(effect.minimalAdjustmentSets(2)).toMatchObject({ sets: [['A'], ['B']], isComplete: true })
  for (const limit of [-1, 0.5, Infinity, NaN]) expect(() => effect.minimalAdjustmentSets(limit)).toThrow(RangeError)
})

test('a short list stops before enumerating 2 to the power of 64 minimal sets', () => {
  const chains = Array.from({ length: 64 }, (_, i) => 'T <- A' + i + ' -> B' + i + ' -> Y')
  const effect = question(chains.join(' ') + ' T -> Y')
  const result = effect.minimalAdjustmentSets(3)
  expect(result.isComplete).toBe(false)
  expect(new Set(result.sets.map((set) => set.join(','))).size).toBe(3)
  for (const set of result.sets) {
    expect(set).toHaveLength(64)
    expect(effect.checkAdjustment(set).valid).toBe(true)
  }
})

test('independence ties use declaration order, even across many choices', () => {
  const paths = Array.from({ length: 32 }, (_, i) => 'T -> A' + i + ' -> B' + i + ' -> Y')
  const graph = readDagitty('dag { T Y ' + paths.join(' ') + ' }').graph
  expect(graph.impliedIndependencies(0)).toEqual({ statements: [], isComplete: false })
  expect(graph.impliedIndependencies(1)).toEqual({
    statements: [{ first: 'T', second: 'Y', given: paths.map((_, i) => 'A' + i) }],
    isComplete: false,
  })
  expect(() => graph.impliedIndependencies(-1)).toThrow(RangeError)
  expect(new Dag(['T', 'Y'], []).impliedIndependencies(1)).toEqual({
    statements: [{ first: 'T', second: 'Y', given: [] }],
    isComplete: true,
  })
})
