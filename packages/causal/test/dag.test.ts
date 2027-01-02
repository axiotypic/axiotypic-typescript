import { expect, test } from 'vitest'
import { Dag, DagittyFormatError, readDagitty } from '../src/index.ts'

test('declarations are copied and every parent precedes its children', () => {
  const variables = ['Y', 'T', 'A', 'B', 'C']
  const arrows = [
    { from: 'T', to: 'Y' },
    { from: 'B', to: 'T' },
    { from: 'A', to: 'Y' },
  ]
  const dag = new Dag(variables, arrows)
  variables.pop()
  arrows.pop()
  expect(dag.variables).toEqual(['Y', 'T', 'A', 'B', 'C'])
  expect(dag.topologicalOrder).toEqual(['A', 'B', 'C', 'T', 'Y'])
  expect(dag.parents('Y')).toEqual(['T', 'A'])
  expect(dag.ancestors('Y')).toEqual(['T', 'A', 'B'])
  expect(Object.isFrozen(dag.parents('Y'))).toBe(true)
  expect(Object.isFrozen(dag.arrows[0])).toBe(true)
})

test('rejects invalid declarations and arguments', () => {
  const arrow = { from: 'T', to: 'Y' }
  expect(() => new Dag(['T', 'T'], [])).toThrow(RangeError)
  expect(() => new Dag([' '], [])).toThrow(RangeError)
  expect(() => new Dag(['T'], [arrow])).toThrow(RangeError)
  expect(() => new Dag(['T', 'Y'], [arrow, arrow])).toThrow(RangeError)
  expect(() => new Dag(['T', 'Y'], [arrow, { from: 'Y', to: 'T' }])).toThrow(/cycle/)
  const graph = new Dag(['T', 'Y'], [arrow])
  expect(() => graph.totalEffect('T', 'T')).toThrow(RangeError)
  expect(() => graph.isDSeparated('T', 'Y', ['T'])).toThrow(RangeError)
  const effect = graph.totalEffect('T', 'Y')
  expect(() => effect.checkAdjustment(['Y'])).toThrow(RangeError)
  expect(() => effect.checkAdjustment(['unknown'])).toThrow(RangeError)
})

test('rejects an empty slot in either list of declarations', () => {
  const variables = ['T']
  variables[2] = 'Y'
  const arrows = [{ from: 'T', to: 'Y' }]
  arrows.length = 2
  expect(() => new Dag(variables, [])).toThrow(RangeError)
  expect(() => new Dag(['T', 'Y'], arrows)).toThrow(RangeError)
})

test('blank names follow the Unicode whitespace definition used by .NET', () => {
  // JavaScript trim() leaves the next-line character and removes the byte order mark.
  expect(() => new Dag(['\u0085'], [])).toThrow(RangeError)
  expect(readDagitty('dag { "\uFEFF" }').graph.variables).toEqual(['\uFEFF'])
})

test('a long chain does not depend on the call stack', () => {
  const ids = Array.from({ length: 10_000 }, (_, i) => String(i))
  const dag = readDagitty('dag { ' + ids.join(' -> ') + ' }').graph
  expect(dag.canReach('0', '9999')).toBe(true)
  expect(dag.totalEffect('0', '9999').checkAdjustment(['5000']).diagnostics[0]?.path).toEqual(ids)
})

test('DAGitty preserves first declaration order and notes omitted positions', () => {
  const study = readDagitty('dag {\r\n bb="0,0,3,4"\r A -> B [pos="2,3"]\n B [e, pos="1,2"] A [e] B [pos="3,4"] }')
  expect(study.treatments).toEqual(['A', 'B'])
  expect(study.positions).toEqual([{ id: 'B', x: 3, y: 4 }])
  expect(study.notes).toMatchObject([
    { line: 2, column: 2 },
    { line: 3, column: 10 },
  ])
})

test.each([
  ['dag { A -> B C -> A\n B -> C }', 2, 4],
  ['dag { {A B} -> {X Y}\r\n\tX <- A }', 2, 4],
  ['dag { A [exposure] -> B }', 1, 20],
  ['dag { X [pos="1e3,2"] }', 1, 14],
  ['dag { X [pos="+1,2"] }', 1, 14],
  ['dag { X -> {} [pos="1,2"] }', 1, 16],
  ['dag { X @-> Y }', 1, 9],
  ['dag { "a\nb" }', 1, 9],
  ['dag { "\u{1F642}" -- Y }', 1, 12],
  ['dag { "constructor" }', 1, 7],
  ['dag { graph }', 1, 7],
  ['dag { "\uD800" }', 1, 7],
])('points to the first invalid token in case $#', (text, line, column) => {
  expect(() => readDagitty(text)).toThrow(expect.objectContaining({ line, column }))
})

const nested = (depth: number) => 'dag {' + '{'.repeat(depth) + 'A' + '}'.repeat(depth) + '}'
const group = (prefix: string, n: number) => '{' + Array.from({ length: n }, (_, i) => prefix + i).join(' ') + '}'

test('DAGitty bounds the input, nesting, variables and expanded arrows', () => {
  expect(readDagitty(nested(64)).graph.variables).toEqual(['A'])
  expect(() => readDagitty(nested(65))).toThrow(DagittyFormatError)
  expect(() => readDagitty('dag {}'.padEnd(1_000_001))).toThrow(expect.objectContaining({ line: 1, column: 1_000_001 }))
  expect(() => readDagitty('dag ' + group('X', 10_001))).toThrow(/10,000 variables/)
  expect(() => readDagitty('dag { ' + group('X', 1000) + ' -> ' + group('Y', 101) + ' }')).toThrow(/100,000 arrows/)
})
