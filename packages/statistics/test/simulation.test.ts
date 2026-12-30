// Checks how often a 95% interval holds the true value, in samples from a population whose value is known. The README gives
// these results.
import { describe, expect, test } from 'vitest'
import { fitLine, type Interval, NormalDistribution, StudentTDistribution, summarize } from '../src/index.ts'

const SAMPLES = 10_000

/** Creates a source of numbers between 0 and 1 that is the same in each run and each browser. */
function createRandom(seed: number): () => number {
  let state = seed
  return () => {
    // This is Mulberry32.
    state = (state + 0x6d2b79f5) | 0
    let bits = Math.imul(state ^ (state >>> 15), state | 1)
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61)
    return (((bits ^ (bits >>> 14)) >>> 0) + 0.5) / 2 ** 32
  }
}

/** Draws a count from a Poisson distribution, by the chance of each count in turn. */
function drawCount(random: () => number, mean: number): number {
  let rest = random()
  let count = 0
  for (let chance = Math.exp(-mean); rest > chance && count < 1000; chance *= mean / count) {
    rest -= chance
    count += 1
  }
  return count
}

/** Gets the share of the samples whose interval holds a value, in percent. */
function getShare(value: number, getInterval: () => Interval): number {
  let held = 0
  for (let i = 0; i < SAMPLES; i++) {
    const { lower, upper } = getInterval()
    if (lower <= value && value <= upper) held += 1
  }
  return (100 * held) / SAMPLES
}

describe('a line through separate readings', () => {
  const error = new NormalDistribution(0, 4)

  test.each([
    { name: '3 readings', days: [0, 30, 60] },
    { name: '6 readings at uneven times', days: [0, 2, 9, 30, 31, 90] },
    { name: '24 readings', days: Array.from({ length: 24 }, (_, i) => 30 * i) },
  ])('has intervals that hold the true slope in 95% of samples, for $name', ({ days }) => {
    const random = createRandom(days.length)
    const share = getShare(0.1, () =>
      fitLine(
        days,
        days.map((day) => 20 + 0.1 * day + error.quantile(random())),
      ).getSlopeInterval(),
    )
    // This is four times the standard error of the share.
    expect(Math.abs(share - 95)).toBeLessThan(0.9)
  })
})

// A count of 1 a month is far from a normal distribution, so its interval holds the true mean a little less often.
describe.each([
  { rate: 1, months: 6, ofMean: 93, ofLine: 62 },
  { rate: 1, months: 24, ofMean: 94, ofLine: 26 },
  { rate: 8, months: 6, ofMean: 95, ofLine: 63 },
  { rate: 8, months: 12, ofMean: 95, ofLine: 40 },
  { rate: 8, months: 24, ofMean: 95, ofLine: 26 },
])('$months months with a mean of $rate new a month', ({ rate, months, ofMean, ofLine }) => {
  const drawGains = (random: () => number): number[] => Array.from({ length: months }, () => drawCount(random, rate))

  test(`has the true mean in ${ofMean}% of the intervals for the mean of the new counts`, () => {
    const random = createRandom(months * 100 + rate)
    const share = getShare(rate, () => {
      const { mean, standardDeviation } = summarize(drawGains(random))
      if (standardDeviation === 0) return { lower: mean, upper: mean }
      return new StudentTDistribution(months - 1, mean, standardDeviation / Math.sqrt(months)).getInterval(0.95)
    })
    expect(Math.abs(share - ofMean)).toBeLessThan(1)
  })

  test(`has the true mean in only ${ofLine}% of the intervals for a line through the running total`, () => {
    const random = createRandom(months * 100 + rate)
    const share = getShare(rate, () => {
      let total = 0
      const totals = drawGains(random).map((gain) => (total += gain))
      return fitLine(totals.keys(), totals).getSlopeInterval()
    })
    expect(Math.abs(share - ofLine)).toBeLessThan(2)
  })
})
