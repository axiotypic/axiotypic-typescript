import { getConfidenceInterval } from './confidence-interval.ts'
import type { Interval } from './continuous-distribution.ts'
import { divide, readNumbers, squareRoot, sum, toExact, toNumber } from './exact-numbers.ts'

/**
 * How fast a running total grows, from the gains between readings.
 *
 * This is right only if the gains are independent, the true rate stays the same, and the variance of a gain is a fixed
 * multiple of its mean. If every gain is 0, nothing shows how much a gain varies. Then the rate is 0, and the standard
 * error, the dispersion and the ends of the interval are `NaN`.
 */
export interface GrowthRate {
  /** The average gain in one unit of time. It doesn't show whether the growth speeds up or slows down. */
  readonly rate: number
  readonly standardError: number

  /**
   * The estimate of the variance of a gain over its mean, which is 1 for counts from a Poisson distribution. A few gains can
   * look steadier than that by chance, so it is never less than 1.
   */
  readonly dispersion: number

  /** The number of gains less one. */
  readonly degreesOfFreedom: number

  /**
   * Gets the confidence interval for the rate. A total that never falls can't have a negative rate, so a lower end below 0
   * becomes 0.
   *
   * The interval is approximate. If the gains add up to only a few, it misses the true rate too often, and is then mostly too
   * low.
   *
   * @param level - How often such an interval holds the true rate, which is 0.95 if you give none.
   * @throws RangeError - The level isn't between 0 and 1, or is one of them.
   */
  readonly getInterval: (level?: number) => Interval
}

/**
 * Estimates how fast a running total grows.
 *
 * A gain is a total less the one before it. The first total isn't a gain, because it holds everything that came before the
 * first reading. Leave it out.
 *
 * @param gains - The gain in each period, a whole number from 0 to `Number.MAX_SAFE_INTEGER`. If a total can fall,
 * this method doesn't suit it.
 * @param times - The length of each period, in any unit. The periods must not overlap.
 * @throws RangeError - The lists have different lengths or fewer than two gains, a gain is negative or isn't a safe integer,
 * or a time isn't positive and finite.
 */
export function estimateGrowthRate(gains: Iterable<number>, times: Iterable<number>): GrowthRate {
  const counts = Array.from(gains)
  const lengths = readNumbers(times)
  if (lengths.length !== counts.length) throw new RangeError('There must be as many times as gains.')
  if (counts.length < 2) throw new RangeError('A growth rate needs at least two gains.')
  if (!counts.every((gain) => Number.isSafeInteger(gain) && gain >= 0)) {
    throw new RangeError('Each gain must be a whole number from 0 to Number.MAX_SAFE_INTEGER.')
  }
  if (!lengths.every((time) => time > 0 && time < Infinity)) {
    throw new RangeError('Each time must be a positive finite number.')
  }

  const { multiples, exponent } = toExact(lengths)
  const wholeGains = counts.map(BigInt)
  const totalGain = sum(wholeGains)
  const totalTime = sum(multiples)
  const rate = toNumber(divide(totalGain, totalTime, -exponent))
  const degreesOfFreedom = counts.length - 1
  if (totalGain === 0n) return createGrowthRate(rate, NaN, NaN, degreesOfFreedom)

  // The dispersion is the sum of (gain - expected)² / expected over the degrees of freedom, where the expected gain is
  // totalGain time / totalTime. Each term here is times totalGain totalTime, which leaves only the time to divide by. That
  // drops a fraction, which is nothing beside the 128 extra bits of a spread that has a dispersion of 1 or more.
  const extraBits = 128n
  const spread = multiples.reduce((total, time, i) => {
    const distance = (wholeGains[i] ?? 0n) * totalTime - totalGain * time
    return total + ((distance * distance) << extraBits) / time
  }, 0n)
  const degrees = BigInt(degreesOfFreedom) << extraBits
  const leastSpread = degrees * totalGain * totalTime
  const heldSpread = spread > leastSpread ? spread : leastSpread

  // The variance of the rate is the dispersion times the rate over the total time.
  const variance = divide(heldSpread, degrees * totalTime ** 3n, -2 * exponent)
  const dispersion = toNumber(divide(heldSpread, leastSpread, 0))
  return createGrowthRate(rate, toNumber(squareRoot(variance)), dispersion, degreesOfFreedom)
}

function createGrowthRate(
  rate: number,
  standardError: number,
  dispersion: number,
  degreesOfFreedom: number,
): GrowthRate {
  return {
    rate,
    standardError,
    dispersion,
    degreesOfFreedom,
    getInterval: (level = 0.95) => {
      const { lower, upper } = getConfidenceInterval(rate, standardError, degreesOfFreedom, level)
      return { lower: Math.max(lower, 0), upper }
    },
  }
}
