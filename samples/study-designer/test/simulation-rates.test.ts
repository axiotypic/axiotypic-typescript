import { expect, test } from 'vitest'
import { summarizeSize, type Outcome } from '../src/bayesian/rates.ts'

const rules = { claimAbove: 0.975, narrowWidth: 7 }
const claim = { probability: 0.976, width: 7 }
const borderline = { probability: 0.975, width: 7 }
const wide = { probability: 0.98, width: 7.01 }

test('a claim needs more than the threshold, and the width limit is inclusive', () => {
  const zero = [claim, borderline, borderline, borderline].map((answer) => ({ truth: 0, answer }))
  const fixed = [claim, borderline, wide, null].map((answer) => ({ truth: 5, answer }))
  const row = summarizeSize(70, rules, { zero, fixed, uncertain: null })
  expect(row).toMatchObject({
    size: 70,
    studies: 8,
    withoutAnswer: 1,
    success: null,
    uncertainNarrowClaims: null,
    falseClaims: { met: 1, lowest: 0.25, highest: 0.25, middle: 0.25 },
    claims: { met: 2, lowest: 0.5, highest: 0.75, middle: 0.625 },
    narrowClaims: { met: 1, lowest: 0.25, highest: 0.5 },
    narrow: { met: 2, lowest: 0.5, highest: 0.75 },
  })
  // ProportionInterval.Wilson in .NET for 2 and 3 out of 4.
  expect(row.claims.lower).toBeCloseTo(0.1500389891521495, 14)
  expect(row.claims.upper).toBeCloseTo(0.9544127391902993, 14)
})

test('only missing fits with a positive true gain can raise the success rate', () => {
  const uncertain: Outcome[] = [
    { truth: 2, answer: wide },
    { truth: -1, answer: claim },
    { truth: 0, answer: null },
    { truth: 1, answer: null },
  ]
  const zero = uncertain.map(() => ({ truth: 0, answer: null }))
  const fixed = uncertain.map(() => ({ truth: 5, answer: claim }))
  const row = summarizeSize(70, rules, { zero, fixed, uncertain })
  expect(row).toMatchObject({
    studies: 12,
    withoutAnswer: 6,
    falseClaims: { lowest: 0, highest: 1, lower: 0, upper: 1 },
    claims: { lowest: 1, highest: 1, upper: 1 },
    success: { met: 1, lowest: 0.25, highest: 0.5, middle: 0.375 },
    uncertainNarrowClaims: { met: 1, lowest: 0.25, highest: 0.75 },
  })
  expect(row.success?.lower).toBeCloseTo(0.045587260809700554, 14)
  expect(row.success?.upper).toBeCloseTo(0.8499610108478505, 14)
})
