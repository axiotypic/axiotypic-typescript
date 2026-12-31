import { type Interval, requireLevel } from './continuous-distribution.ts'
import { StudentTDistribution } from './student-t-distribution.ts'

/**
 * Gets a confidence interval from Student's t distribution. Its ends are `NaN` if the estimate isn't finite or its
 * standard error isn't known.
 */
export function getConfidenceInterval(
  estimate: number,
  standardError: number,
  degreesOfFreedom: number,
  level: number,
): Interval {
  requireLevel(level)
  if (!Number.isFinite(estimate) || Number.isNaN(standardError)) return { lower: NaN, upper: NaN }
  if (standardError === 0 || standardError === Infinity) {
    return { lower: estimate - standardError, upper: estimate + standardError }
  }
  return new StudentTDistribution(degreesOfFreedom, estimate, standardError).getInterval(level)
}
