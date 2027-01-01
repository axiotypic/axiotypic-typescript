import { expect } from 'vitest'
import type { ScoreMethod } from '../src/index.ts'

export const METHODS: readonly ScoreMethod[] = [
  'PosteriorMean',
  'PosteriorMode',
  'WeightedLikelihood',
  'MaximumLikelihood',
]

export function nameItems(count: number): readonly string[] {
  return Array.from({ length: count }, (_, i) => `item ${i}`)
}

/** Checks that a number is within a difference of another. A missing number isn't. */
export function expectNear(actual = NaN, expected = NaN, difference: number): void {
  expect(
    Math.abs(actual - expected),
    `the difference between ${actual} and the expected ${expected}`,
  ).toBeLessThanOrEqual(difference)
}

/** Creates random numbers from 0 to 1 that are the same in every run. */
export function createRandom(seed: number): () => number {
  let state = seed
  return () => {
    // The generator of Lehmer with the multiplier of Park and Miller
    state = (state * 48_271) % 2_147_483_647
    return state / 2_147_483_647
  }
}
