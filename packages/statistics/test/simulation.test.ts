// Checks how often a 95% interval holds the true value, in samples from a population whose value is known. The README gives
// these results.
import { describe, expect, test } from 'vitest'
import { estimateGrowthRate, fitLine, GammaDistribution, type Interval, NormalDistribution } from '../src/index.ts'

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

/** The gains of one person, and the time that each took. */
interface Growth {
  readonly gains: number[]
  readonly times: number[]
}

/** Draws gains whose variance is a multiple of their mean, in periods of half a month to two months. */
function drawGrowth(random: () => number, rate: number, dispersion: number, count: number): Growth {
  const times = Array.from({ length: count }, () => 0.5 + 1.5 * random())
  const gains = times.map((time) => {
    const mean = rate * time
    // A mean from this gamma distribution makes the variance of the count a multiple of its own mean.
    const drawn =
      dispersion === 1 ? mean : new GammaDistribution(mean / (dispersion - 1), 1 / (dispersion - 1)).quantile(random())
    return drawCount(random, drawn)
  })
  return { gains, times }
}

/** Gets the running total of some numbers. */
function accumulate(numbers: number[]): number[] {
  let total = 0
  return numbers.map((value) => (total += value))
}

/** Gets the difference to allow from a share that .NET found in 20,000 samples. It is four times its standard error. */
function getAllowance(share: number): number {
  return 4 * Math.sqrt(share * (100 - share) * (1 / SAMPLES + 1 / 20_000)) + 0.05
}

// The shares are those of the .NET tests, which come from a separate simulation with NumPy and SciPy.
describe.each([
  { rate: 6, dispersion: 1, count: 6, ofRate: 98.9, ofLine: 62.7 },
  { rate: 6, dispersion: 1, count: 12, ofRate: 97.7, ofLine: 39.4 },
  { rate: 6, dispersion: 1, count: 24, ofRate: 96.8, ofLine: 27 },
  { rate: 6, dispersion: 3, count: 6, ofRate: 94, ofLine: 60.5 },
  { rate: 6, dispersion: 3, count: 12, ofRate: 93.9, ofLine: 39.4 },
  { rate: 6, dispersion: 3, count: 24, ofRate: 93.8, ofLine: 26.2 },
  // This shows a limit of the method.
  { rate: 1, dispersion: 3, count: 12, ofRate: 88.1, ofLine: undefined },
])('$count gains at $rate a month with a dispersion of $dispersion', ({ rate, dispersion, count, ofRate, ofLine }) => {
  test(`has the true rate in ${ofRate}% of the intervals for the rate`, () => {
    const random = createRandom(100 * count + 10 * dispersion + rate)
    const share = getShare(rate, () => {
      const { gains, times } = drawGrowth(random, rate, dispersion, count)
      return estimateGrowthRate(gains, times).getInterval()
    })
    expect(Math.abs(share - ofRate)).toBeLessThan(getAllowance(ofRate))
  })

  test.runIf(ofLine !== undefined)(`has the true rate in ${ofLine}% of the intervals for a line`, () => {
    const random = createRandom(100 * count + 10 * dispersion + rate)
    const share = getShare(rate, () => {
      const { gains, times } = drawGrowth(random, rate, dispersion, count)
      return fitLine(accumulate(times), accumulate(gains)).getSlopeInterval()
    })
    expect(Math.abs(share - (ofLine ?? NaN))).toBeLessThan(getAllowance(ofLine ?? NaN))
  })
})

// .NET calculates these shares, which leave out the samples without any gain.
test.each([
  { count: 7, total: 3.5, expected: 89.1 },
  { count: 24, total: 3.1, expected: 85.3 },
  { count: 24, total: 10, expected: 94.4 },
])('$count steady gains that add up to $total have the true rate in $expected%', ({ count, total, expected }) => {
  const random = createRandom(count + total)
  const times = Array.from({ length: count }, () => total / count)
  const share = getShare(1, () => {
    for (;;) {
      const gains = times.map((time) => drawCount(random, time))
      if (gains.some((gain) => gain > 0)) return estimateGrowthRate(gains, times).getInterval()
    }
  })
  expect(Math.abs(share - expected)).toBeLessThan(getAllowance(expected))
})
