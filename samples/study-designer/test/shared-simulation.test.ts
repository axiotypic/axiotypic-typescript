import { expect, test } from 'vitest'
import reference from '../../../test-data/axiotypic-dotnet/study-designer-simulation.json' with { type: 'json' }
import { drawStudy } from '../src/bayesian/generate.ts'
import { model } from '../src/bayesian/model.ts'
import { studyStream } from '../src/bayesian/philox.ts'
import { countGoals, type Outcome } from '../src/bayesian/rates.ts'

const { seeds, models, outcomes } = reference

test.each(seeds.cases)('reproduce .NET seed $seed, size $size, replicate $replicate', (row) => {
  const { size, replicate, firstChanged, firstUsual, gain, standardDeviation, gainStandardDeviation } = row
  const design = row.design === 'twoGroups' ? 'TwoSample' : 'OneSample'
  const input = { design, seed: BigInt(row.seed), gain, standardDeviation, gainStandardDeviation } as const
  const assumption = gainStandardDeviation === null ? 'fixed' : 'uncertain'
  const { analysisSeed, truth, data } = drawStudy(input, size, replicate, assumption)
  expect(typeof row.seed).toBe('string')
  expect(String(analysisSeed)).toBe(row.analysisSeed)
  expect(Math.abs(truth - row.trueGain)).toBeLessThanOrEqual(seeds.absoluteTolerance)
  function check(scores: number[] | null, expected: number[] | null) {
    if (!expected) {
      expect(scores).toBeNull()
      return
    }
    expect(scores).toHaveLength(size)
    expected.forEach((x, i) => expect(Math.abs((scores?.[i] ?? NaN) - x)).toBeLessThanOrEqual(seeds.absoluteTolerance))
  }
  check(data.changed, firstChanged)
  check(data.usual, firstUsual)
  if (design === 'OneSample')
    expect(drawStudy({ ...input, design: 'Paired' }, size, replicate, assumption).data).toEqual(data)
})

test('a numeric seed keeps the same high bits as its exact integer representation', () => {
  const seed = 2 ** 32 + 1
  const { analysisSeed } = studyStream(seed, 70, 0)
  expect(analysisSeed).toBe(studyStream(BigInt(seed), 70, 0).analysisSeed)
  expect(analysisSeed).not.toBe(studyStream(1, 70, 0).analysisSeed)
})

test.each([-1n, 2n ** 64n, Number.MAX_SAFE_INTEGER + 1, -1, 1.5])('refuse an invalid simulation seed %s', (seed) => {
  expect(() => studyStream(seed, 70, 0)).toThrow(RangeError)
})

function checkModelValue(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(models.tolerance * Math.max(1, Math.abs(expected)))
}

test.each(models.cases)('match the .NET $design log density and gradient at $coordinates', (row) => {
  const { usual, changed, parameters, coordinates } = row
  const dimensions = row.design === 'twoGroups' ? 3 : 2
  expect(coordinates).toHaveLength(dimensions)
  expect(row.gradient).toHaveLength(dimensions)
  const [gain, logNoise, center = 0] = coordinates
  if (gain === undefined || logNoise === undefined) throw new Error('Missing model coordinates.')
  checkModelValue(gain, parameters.gain)
  checkModelValue(Math.exp(logNoise), parameters.noise)
  if (usual) checkModelValue(center, parameters.center ?? NaN)
  const { logDensity, gradient } = model({ usual, changed }, row)([gain, logNoise, center])
  checkModelValue(logDensity, row.logDensity)
  row.gradient.forEach((slope, i) => checkModelValue(gradient[i] ?? NaN, slope))
  if (!usual) expect(gradient[2]).toBe(0)
})

test.each(outcomes.cases.filter((row) => row.expected))('match .NET counts and Wilson limits: $name', (row) => {
  const { expected } = row
  if (!expected) throw new Error('Expected a completed simulation.')
  const studies: Outcome[] = row.outcomes.map(({ trueGain: truth, status, probabilityOfGain, intervalWidth }) => {
    if (status === 'unsoundFit') return { truth, answer: null }
    if (status !== 'answered' || probabilityOfGain === null || intervalWidth === null)
      throw new Error('Expected a checked fit or a missing answer.')
    return { truth, answer: { probability: probabilityOfGain, width: intervalWidth } }
  })
  const counts = countGoals(studies, row)
  expect(counts.withoutAnswer).toBe(expected.withoutAnswer)
  for (const goal of ['claims', 'narrow', 'narrowClaims', 'success'] as const) {
    const actual = counts[goal]
    const target = expected.goals[goal]
    expect(actual.met).toBe(target.lowestCount)
    expect(actual.highest).toBe(target.highestCount / studies.length)
    expect(actual.lowest).toBe(target.lowestRate)
    expect(actual.highest).toBe(target.highestRate)
    expect(Math.abs(actual.lower - target.wilsonLower)).toBeLessThanOrEqual(outcomes.absoluteTolerance)
    expect(Math.abs(actual.upper - target.wilsonUpper)).toBeLessThanOrEqual(outcomes.absoluteTolerance)
  }
})
