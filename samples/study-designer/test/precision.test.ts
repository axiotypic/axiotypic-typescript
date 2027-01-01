import { expect, test } from 'vitest'
import reference from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { compareSizes } from '../src/precision.ts'

test.each(reference.plans)('matches the standard error for $design at size $size', (plan) => {
  const { design, size, standardDeviation } = plan
  if (design !== 'TwoSample' && design !== 'OneSample' && design !== 'Paired') throw new Error('Unknown design.')
  const { rows } = compareSizes({ design, size, standardDeviation })
  const selected = rows.find((row) => row.size === size)
  expect(selected?.standardError).toBeCloseTo(plan.standardError, 12)
  expect(selected?.people).toBe(design === 'TwoSample' ? 2 * size : size)
})

test('small studies compare distinct whole sizes and never fewer than two observations', () => {
  const { rows } = compareSizes({ design: 'Paired', size: 2, standardDeviation: 4 })
  expect(rows.map((row) => row.size)).toEqual([2, 3])
  expect(rows[0]?.change).toBe(0)
})

test('invalid sizes and spreads cannot reach the calculation', () => {
  const plan = { design: 'OneSample', size: 3, standardDeviation: 4 } as const
  for (const size of [1, 2.5, 100_001, NaN]) expect(() => compareSizes({ ...plan, size })).toThrow(RangeError)
  for (const standardDeviation of [0, 0.0001, Infinity, NaN]) {
    expect(() => compareSizes({ ...plan, standardDeviation })).toThrow(RangeError)
  }
})
