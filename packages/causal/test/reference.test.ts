import { expect, test } from 'vitest'
import graphs from '../../../test-data/axiotypic-dotnet/graphs.json' with { type: 'json' }
import dagitty from '../../../test-data/axiotypic-dotnet/dagitty.json' with { type: 'json' }
import recorded from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { Dag, DagittyFormatError, readDagitty } from '../src/index.ts'

// The reference records only passing sets. Check every omitted choice as well.
function subsets(names: string[]): string[][] {
  let sets: string[][] = [[]]
  for (const name of names) sets = sets.concat(sets.map((set) => [...set, name]))
  return sets
}

function byMembers(sets: readonly (readonly string[])[]) {
  return sets.map((set) => JSON.stringify(set.toSorted())).toSorted()
}

test.each(graphs.graphs)('relatives and separation on $name', ({ variables, arrows, relatives, separation }) => {
  const dag = new Dag(variables, arrows)
  const order = dag.topologicalOrder
  expect(order.toSorted()).toEqual(dag.variables.toSorted())
  for (const { variable, parents, children, ancestors, descendants } of relatives) {
    expect(dag.parents(variable).toSorted()).toEqual(parents.toSorted())
    expect(dag.children(variable).toSorted()).toEqual(children.toSorted())
    expect(dag.ancestors(variable).toSorted()).toEqual(ancestors.toSorted())
    expect(dag.descendants(variable).toSorted()).toEqual(descendants.toSorted())
    for (const other of dag.variables) {
      if (other !== variable) expect(dag.canReach(variable, other)).toBe(descendants.includes(other))
    }
    for (const child of children) expect(order.indexOf(variable)).toBeLessThan(order.indexOf(child))
  }
  for (const { first, second, separatedBy } of separation ?? []) {
    const sets = subsets(dag.variables.filter((v) => v !== first && v !== second))
    expect(byMembers(sets.filter((set) => dag.isDSeparated(first, second, set)))).toEqual(byMembers(separatedBy))
  }
})

test.each(graphs.graphs)(
  'total effects and implied independencies on $name',
  ({ variables, arrows, adjustment, minimalSeparators }) => {
    const dag = new Dag(variables, arrows)
    const measured = dag.variables.filter((v) => !dag.isLatent(v))
    for (const { treatment, outcome, valid, minimal } of adjustment) {
      const question = dag.totalEffect(treatment, outcome)
      const sets = subsets(measured.filter((v) => v !== treatment && v !== outcome))
      const passing = sets.filter((set) => question.checkAdjustment(set).valid)
      expect(byMembers(passing)).toEqual(byMembers(valid))
      expect(question.hasAdjustmentSet()).toBe(minimal.length > 0)
      const result = question.minimalAdjustmentSets(minimal.length)
      expect(result.hasAdjustmentSet).toBe(minimal.length > 0)
      expect(result.isComplete).toBe(true)
      expect(byMembers(result.sets)).toEqual(byMembers(minimal))
      const optimal = question.optimalAdjustmentSet()
      if (measured.length === variables.length) expect(optimal !== null).toBe(dag.canReach(treatment, outcome))
      if (optimal !== null) expect(valid).toContainEqual(optimal)
    }
    // DAGitty records ties in declaration order. A stable sort keeps that order.
    const statements = minimalSeparators
      .filter((pair) => pair.sets.length > 0)
      .map(({ first, second, sets }) => ({
        first,
        second,
        given: sets.toSorted((a, b) => a.length - b.length)[0],
      }))
    const result = dag.impliedIndependencies(statements.length)
    expect(result.isComplete).toBe(true)
    expect(result.statements).toEqual(statements)
  },
)

test.each(dagitty.cases)('DAGitty text $#: contents or fault location', (row) => {
  if (row.line !== 0) {
    expect(() => readDagitty(row.text)).toThrow(DagittyFormatError)
    expect(() => readDagitty(row.text)).toThrow(expect.objectContaining({ line: row.line, column: row.column }))
    return
  }
  const { graph, treatments, outcomes, adjusted, positions } = readDagitty(row.text)
  expect(graph.variables.toSorted()).toEqual(row.variables.toSorted())
  expect(graph.variables.filter((v) => graph.isLatent(v)).toSorted()).toEqual(row.latent.toSorted())
  expect(treatments.toSorted()).toEqual(row.treatments.toSorted())
  expect(outcomes.toSorted()).toEqual(row.outcomes.toSorted())
  expect(adjusted.toSorted()).toEqual(row.adjusted.toSorted())
  expect(positions).toHaveLength(row.positions.length)
  for (const position of row.positions) expect(positions).toContainEqual(position)
  expect(graph.arrows).toHaveLength(row.arrows.length)
  for (const { from, to } of row.arrows) expect(graph.arrows).toContainEqual({ from, to })
})

test('reports the same faults as .NET for all 32 tutoring choices', () => {
  const { text, cause, outcome, choices, adjusted } = recorded.tutoring
  const study = readDagitty(text)
  const question = study.graph.totalEffect(cause, outcome)
  expect(study.adjusted).toEqual(adjusted)
  expect(question.optimalAdjustmentSet()).toEqual(adjusted)
  for (const choice of choices) {
    const result = question.checkAdjustment(choice.adjusted)
    expect(result.valid).toBe(choice.valid)
    expect(result.diagnostics.filter((d) => !d.isAdvisory).map((d) => d.code)).toEqual(choice.faults)
  }
})
