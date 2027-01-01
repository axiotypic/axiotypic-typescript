import { expect, test } from 'vitest'
import reference from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { drawStudy } from '../src/bayesian/generate.ts'
import { studyStream } from '../src/bayesian/philox.ts'

// PhiloxStreams.Create with NumericsStudySimulation, then NextUInt64 and Standard.Sample in .NET.
test.each([
  [
    1702,
    70,
    199,
    368439802159385131n,
    [1.5182963448553102, -0.27251891804874506, 1.5239921095593227, 0.22983976336677703],
  ],
  [0, 2, 1, 7052110733669162646n, [-0.7874738169737676, -0.670866038421293, -2.2128552490331743, -0.10502688949357476]],
  [
    2147483647,
    1000,
    9999,
    11004158966302139196n,
    [-0.1754572270622705, -0.43814317241553447, 1.3875545796526028, -0.5945492405719706],
  ],
] as const)(
  'analysis seed and normal draws match .NET at seed %i, size %i, replicate %i',
  (seed, size, index, analysisSeed, expected) => {
    const stream = studyStream(seed, size, index)
    expect(stream.analysisSeed).toBe(analysisSeed)
    for (const value of expected) expect(Math.abs(stream.normal() - value)).toBeLessThan(1e-12)
  },
)

test.each(reference.simulations)('the .NET study scores match (two groups: $twoGroups)', (row) => {
  const { seed, size, standardDeviation, gain, gainStandardDeviation } = row
  const design = row.twoGroups ? 'TwoSample' : 'OneSample'
  const input = { seed, design, standardDeviation, gain, gainStandardDeviation } as const
  for (const study of row.studies) {
    const { data, truth, analysisSeed } = drawStudy(input, size, study.index, 'uncertain')
    expect(String(analysisSeed)).toBe(study.analysisSeed)
    expect(Math.abs(truth - study.truth)).toBeLessThan(1e-12)
    for (const key of ['usual', 'changed'] as const) {
      const scores = study[key]
      if (!scores) expect(data[key]).toBeNull()
      else {
        expect(data[key]).toHaveLength(scores.length)
        scores.forEach((score, i) => expect(Math.abs((data[key]?.[i] ?? NaN) - score)).toBeLessThan(1e-12))
      }
    }
  }
})

test('one group and paired changes share errors, and fixed gains consume no extra draw', () => {
  const input = { seed: 1702, design: 'OneSample', standardDeviation: 10, gain: 5, gainStandardDeviation: 3 } as const
  const zero = drawStudy(input, 4, 0, 'zero')
  const fixed = drawStudy(input, 4, 0, 'fixed')
  expect(zero.analysisSeed).toEqual(fixed.analysisSeed)
  expect(zero.truth).toBe(0)
  expect(fixed.truth).toBe(5)
  expect(zero.data.changed[0]).toBeCloseTo(-2.83479790605248, 12)
  expect(fixed.data.changed).toEqual(zero.data.changed.map((x) => x + 5))
  expect(drawStudy({ ...input, design: 'Paired' }, 4, 0, 'fixed')).toEqual(fixed)
})
