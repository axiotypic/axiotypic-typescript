import { expect, test } from 'vitest'
import { NormalDistribution, StudentTDistribution } from '../../packages/statistics/src/index.ts'
import dagitty from '../../test-data/axiotypic-dotnet/dagitty.json' with { type: 'json' }
import graphs from '../../test-data/axiotypic-dotnet/graphs.json' with { type: 'json' }
import noncentral from '../../test-data/axiotypic-dotnet/noncentral_t.json' with { type: 'json' }
import source from '../../test-data/axiotypic-dotnet/source.json' with { type: 'json' }
import data from '../../test-data/recorded/study-designer.json' with { type: 'json' }

test('the pinned .NET import includes the Study Designer references', () => {
  expect(source.commit).toMatch(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)
  expect(source.files).toEqual(
    expect.arrayContaining([
      'numerics/test/Axiotypic.Numerics.Tests/ReferenceValues/noncentral_t.json',
      'causal/test/Axiotypic.Causal.Tests/ReferenceValues/graphs.json',
      'causal/test/Axiotypic.Causal.Tests/ReferenceValues/dagitty.json',
      'samples/StudyDesigner/test/StudyDesigner.Core.Tests/Causal/Fixtures/study-designer-files.json',
      'samples/StudyDesigner/test/StudyDesigner.Core.Tests/Causal/Fixtures/study-designer-graphs.json',
      'samples/StudyDesigner/test/StudyDesigner.Core.Tests/Planning/study-designer-plans.json',
      'samples/StudyDesigner/test/StudyDesigner.Core.Tests/Simulation/ReferenceValues/study-designer-simulation.json',
    ]),
  )
})

test('the noncentral t has the sign of its normal numerator', () => {
  const normal = new NormalDistribution()
  let checked = 0
  for (const { noncentrality, points } of noncentral.distributions) {
    const zero = points.find((p) => p.argument === 0)
    if (zero === undefined) continue
    expect(Math.abs(normal.upperProbability(noncentrality) / zero.lower - 1)).toBeLessThan(1e-12)
    expect(Math.abs(normal.cumulativeProbability(noncentrality) / zero.upper - 1)).toBeLessThan(1e-12)
    checked++
  }
  expect(checked).toBeGreaterThan(0)
})

test('the recorded t tests use the correct cutoff, direction and first sufficient size', () => {
  expect(new Set(data.plans.map((p) => p.design))).toEqual(new Set(['OneSample', 'Paired', 'TwoSample']))
  const example = data.plans.find(
    (p) =>
      p.design === 'TwoSample' &&
      p.alternative === 'Greater' &&
      p.level === 0.025 &&
      p.target === 0.8 &&
      p.largestSize === 1_000_000,
  )
  expect(example).toMatchObject({ forPower: { size: 64 }, forAssurance: { size: 148 } })
  for (const plan of data.plans) {
    const { design, size, alternative, gain, level, target, standardError, degreesOfFreedom } = plan
    const groups = design === 'TwoSample' ? 2 : 1
    expect(degreesOfFreedom).toBe(groups * (size - 1))
    expect(standardError).toBeCloseTo(plan.standardDeviation * Math.sqrt(groups / size), 12)
    const cutoff = new StudentTDistribution(degreesOfFreedom).upperQuantile(
      alternative === 'TwoSided' ? level / 2 : level,
    )
    expect(plan.criticalMagnitude).toBeCloseTo(standardError * cutoff, 9)
    expect(plan.powerWithLargerSpread).toBeLessThan(plan.power)
    const effects = new NormalDistribution(gain, plan.gainStandardDeviation)
    expect(plan.shareBelowZero).toBeCloseTo(effects.cumulativeProbability(0), 12)
    const ceiling = alternative === 'Less' ? effects.cumulativeProbability(0) : effects.upperProbability(0)
    expect(plan.forAssurance.ceiling).toBeCloseTo(ceiling, 12)
    for (const search of [plan.forPower, plan.forAssurance]) {
      if (search.status === 'Found') {
        expect(search.size).toBeLessThanOrEqual(plan.largestSize)
        expect(search.probability).toBeGreaterThanOrEqual(target)
        expect(search.previous).toBeLessThan(target)
      } else {
        expect(search.status).toBe(target >= search.ceiling ? 'OutOfReach' : 'LargestSizeTooSmall')
        expect(search.size).toBeNull()
        expect(search.previous).toBeNull()
        expect(search.probability).toBeLessThan(target)
      }
    }
  }
})

test('the graph references distinguish no valid adjustment from a valid empty adjustment', () => {
  const adjustments = graphs.graphs.flatMap((graph) => graph.adjustment)
  expect(adjustments.some(({ valid }) => valid.length === 0)).toBe(true)
  expect(adjustments.some(({ valid }) => valid.some((set) => set.length === 0))).toBe(true)
  for (const { minimal, valid } of adjustments) {
    const smallest = valid.filter(
      (set) => !valid.some((other) => other.length < set.length && other.every((v) => set.includes(v))),
    )
    expect(new Set(minimal)).toEqual(new Set(smallest))
  }
})

test('DAGitty faults point to a character in the original text', () => {
  for (const { text, line, column } of dagitty.cases) {
    if (line === 0) {
      expect(column).toBe(0)
      continue
    }
    const row = text.split(/\r?\n/)[line - 1]
    expect(column).toBeGreaterThan(0)
    expect(row?.[column - 1]).toBeDefined()
  }
})

test('the seven-variable tutoring graph has four valid choices', () => {
  const { choices } = data.tutoring
  expect(new Set(choices.map((c) => JSON.stringify(c.adjusted))).size).toBe(32)
  const validSets = choices.filter((c) => c.valid).map((c) => c.adjusted)
  expect(validSets).toHaveLength(4)
  for (const { adjusted, valid, faults } of choices) {
    expect(valid).toBe(
      adjusted.includes('Prior grade') && !adjusted.includes('Practice') && !adjusted.includes('Survey reply'),
    )
    expect(valid).toBe(faults.length === 0)
  }
})

test('the two designs share the seed, gain and first group of random errors for each study', () => {
  const [one, two] = data.simulations
  if (one?.twoGroups !== false || two?.twoGroups !== true) throw new Error('Expected both designs.')
  expect(one.studies).toHaveLength(3)
  expect(two.studies).toHaveLength(one.studies.length)
  for (const { index, analysisSeed, truth, changed } of one.studies) {
    expect(typeof analysisSeed).toBe('string')
    expect(BigInt.asUintN(64, BigInt(analysisSeed)).toString()).toBe(analysisSeed)
    const study = two.studies[index]
    expect(study).toMatchObject({ index, analysisSeed, truth })
    expect(changed).toHaveLength(one.size)
    expect(study?.usual).toHaveLength(two.size)
    expect(study?.changed).toHaveLength(two.size)
    // The one-group changes have mean gain. The usual group has mean -gain / 2.
    for (const [i, value] of changed.entries()) expect(study?.usual?.[i]).toBeCloseTo(value - 1.5 * truth, 12)
  }
})
