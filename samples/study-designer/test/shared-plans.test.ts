import { expect, test } from 'vitest'
import graphs from '../../../test-data/axiotypic-dotnet/study-designer-graphs.json' with { type: 'json' }
import tTests from '../../../test-data/axiotypic-dotnet/study-designer-plans.json' with { type: 'json' }
import { analyze, type Choice } from '../src/analysis.ts'
import { readGraph } from '../src/graph-file.ts'
import { defaults, readInputs } from '../src/inputs.ts'
import { planStudy, type Search } from '../src/planner.ts'
import { studyFromGraph } from '../src/study-from-graph.ts'

function close(actual: number | null, expected: number | null, tolerance: number) {
  if (expected === null) expect(actual).toBeNull()
  else expect(Math.abs((actual ?? NaN) - expected)).toBeLessThanOrEqual(tolerance)
}

function size(actual: Search['assurance'], expected: { status: string; size: number | null } | null) {
  if (!expected) {
    expect(actual).toBeNull()
    return
  }
  expect(actual?.status.toLowerCase()).toBe(expected.status.toLowerCase())
  expect(actual?.size).toBe(expected.size)
}

test.each(graphs.analyses)('graph and planner match .NET for $name', ({ study: file, current, choices, plans }) => {
  const { study } = readGraph(JSON.stringify(file))
  const result = analyze(study)
  const tolerance = graphs.tolerances
  function compare(row: Choice, expected: Omit<typeof current, 'faults' | 'noSize'>) {
    expect(row.adjusted.map((id) => study.variables[id]?.name)).toEqual(expected.adjusted)
    expect(row.valid).toBe(expected.valid)
    close(row.finds, expected.finds, tolerance.finds)
    close(row.spread, expected.spread, tolerance.spread)
    close(row.power, expected.power, tolerance.power)
    expect(row.peopleNeeded).toBe(expected.people)
  }
  compare(result.current, current)
  if (choices) {
    expect(result.choices).toHaveLength(choices.length)
    for (const [i, expected] of choices.entries()) {
      const row = result.choices[i]
      if (!row) throw new Error('Missing choice.')
      compare(row, expected)
    }
  }
  for (const { before, inputs, results } of plans) {
    const values = studyFromGraph(study, result, {
      ...defaults,
      standardDeviation: String(before.standardDeviation ?? ''),
      uncertain: before.gainIsUncertain,
    })
    if (!inputs || !results) {
      expect(values).toBeNull()
      continue
    }
    if (!values) throw new Error('Expected a plan.')
    const plan = planStudy(readInputs(values))
    expect(plan.input.gain).toBeCloseTo(inputs.gain, 12)
    expect(plan.input.gainStandardDeviation).toBe(inputs.gainIsUncertain ? inputs.gainStandardDeviation : null)
    expect(plan.planned.degreesOfFreedom).toBe(results.degreesOfFreedom)
    close(plan.planned.standardError, results.standardError, tolerance.standardError)
    close(plan.planned.power, results.power, tolerance.power)
    close(plan.assurance, results.success, tolerance.success)
    close(plan.smallestGain, results.smallestGain, tolerance.smallestGain)
    close(plan.cutoff, results.criticalEstimate, tolerance.criticalEstimate)
    size(plan.sizes.power, results.sizeForPower)
    size(plan.sizes.assurance, results.sizeForSuccess)
    close(plan.sizes.assurance?.ceiling ?? null, results.sizeForSuccess?.ceiling ?? null, tolerance.ceiling)
  }
})

test.each(tTests.cases)('t-test planner matches .NET for $name', ({ inputs, expected }) => {
  const { design, claim, targetPercent, ...rest } = inputs
  const plan = planStudy({
    ...rest,
    design: design === 'twoGroups' ? 'TwoSample' : design === 'oneGroup' ? 'OneSample' : 'Paired',
    claim: claim === 'gainOnly' ? 'GainOnly' : 'GainOrLoss',
    target: targetPercent / 100,
  })
  const t = tTests.comparison
  expect(plan.planned.degreesOfFreedom).toBe(expected.degreesOfFreedom)
  for (const key of ['standardError', 'exaggeration'] as const)
    close(plan.planned[key], expected[key], expected[key] * t[key].relative)
  close(plan.cutoff, expected.criticalEstimate, expected.criticalEstimate * t.criticalEstimate.relative)
  close(plan.smallestGain, expected.smallestGain, expected.smallestGain * t.smallestGain.relative)
  close(plan.planned.power, expected.power, t.power.absolute)
  close(plan.planned.wrongSignRate, expected.wrongSignRate, t.wrongSignRate.absolute)
  close(plan.powerWithLargerSpread, expected.powerWithLargerSpread, t.powerWithLargerSpread.absolute)
  close(plan.assurance, expected.probabilityOfSuccess, t.probabilityOfSuccess.absolute)
  close(plan.shareBelowZero, expected.shareBelowZero, t.shareBelowZero.absolute)
  for (const [actual, result] of [
    [plan.sizes.power, expected.sizeForPower],
    [plan.sizes.assurance, expected.sizeForSuccess],
  ] as const) {
    size(actual, result)
    if (actual && result) {
      close(actual.probability, result.probability, t['sizeFor*.probability'].absolute)
      close(actual.ceiling, result.ceiling, t['sizeFor*.ceiling'].absolute)
    }
  }
})
