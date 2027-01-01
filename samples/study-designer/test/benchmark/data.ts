import type { Scores } from '../../src/bayesian/model.ts'
import type { Study } from '../../src/bayesian/sampler.ts'

export const prior = { priorMean: 0, priorStandardDeviation: 5, standardDeviation: 10 }

// Keep the same trial data as the original benchmark, independent of the analysis seed.
function randomSource(seed: number) {
  let state = seed
  const uniform = () => {
    // Mulberry32, with the midpoint of each bin to keep the logarithm finite.
    state = (state + 0x6d2b79f5) | 0
    let x = Math.imul(state ^ (state >>> 15), state | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return (((x ^ (x >>> 14)) >>> 0) + 0.5) / 2 ** 32
  }
  const normal = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform())
  return { uniform, normal }
}

export function scores(two: boolean, size: number, gain: number, seed: number): Scores {
  const { normal } = randomSource(seed)
  const group = (mean: number) => Array.from({ length: size }, () => mean + 10 * normal())
  const usual = two ? group(-gain / 2) : null
  return { changed: group(two ? gain / 2 : gain), usual }
}

export function batch(two: boolean, repeats: number) {
  const jobs: Study[] = []
  const { normal } = randomSource(10_000 + 1702)
  for (let i = 0; i < repeats; i++) {
    for (const size of [50, 70, 90]) {
      for (const gain of [0, 5, 5 + 3 * normal()]) {
        const seed = 1702 + jobs.length
        jobs.push({ data: scores(two, size, gain, seed), prior, seed: BigInt(100_000 + seed) })
      }
    }
  }
  return jobs
}
