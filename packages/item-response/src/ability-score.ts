import { getNormalDistance } from './normal-distance.ts'

/**
 * How to turn answers into a score. The first two start from the prior of the bank, and the others use the answers
 * alone.
 *
 * - `PosteriorMean` is the mean of the abilities that the answers and the prior allow. It has the smallest error for a
 *   person from the population of the prior, and always exists.
 * - `PosteriorMode` is the most likely of those abilities.
 * - `WeightedLikelihood` is Warm's estimate. It exists for every person with an answer.
 * - `MaximumLikelihood` is the ability that makes the answers most likely. It doesn't exist if all the answers are the
 *   same.
 */
export type ScoreMethod = 'PosteriorMean' | 'PosteriorMode' | 'WeightedLikelihood' | 'MaximumLikelihood'

/** The two ends of a range. */
export interface Interval {
  readonly lower: number
  readonly upper: number
}

/** A person's score, which is an estimate of their ability on the scale of the bank. */
export interface AbilityScore {
  /** The estimate, or `NaN` if the answers give no finite one. */
  readonly value: number

  /**
   * How far the estimate is likely to be from the ability, as a standard deviation. It is `NaN` if there is no
   * estimate, and `Infinity` if it's too large for a number.
   *
   * It treats the values of the items as exact. Values from a fit to a few hundred people are not, so the true error is
   * then larger.
   */
  readonly standardError: number

  readonly method: ScoreMethod

  /** The number of answers that the score comes from. */
  readonly answerCount: number

  /** Whether there is a finite estimate. */
  readonly hasValue: boolean

  /**
   * Gets a range around the estimate from a normal distribution. It is approximate, and its ends are `NaN` if there is
   * no estimate.
   *
   * @param level - How often such a range holds the ability, which is 0.95 if you give none.
   * @throws RangeError - The level isn't between 0 and 1, or is one of them.
   */
  readonly getInterval: (level?: number) => Interval
}

/** Creates a score from its value and its standard error. */
export function createScore(
  value: number,
  standardError: number,
  method: ScoreMethod,
  answerCount: number,
): AbilityScore {
  return {
    value,
    standardError,
    method,
    answerCount,
    hasValue: !Number.isNaN(value),
    getInterval: (level = 0.95) => {
      if (!(level > 0 && level < 1)) {
        throw new RangeError('The level must be between 0 and 1, and neither of them.')
      }
      const distance = standardError * getNormalDistance(level)
      return { lower: value - distance, upper: value + distance }
    },
  }
}
