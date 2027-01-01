import type { AbilityLikelihood } from './ability-likelihood.ts'
import type { AbilityPrior, Curve } from './ability-prior.ts'
import type { ScoreMethod } from './ability-score.ts'
import type { BentNormal } from './bent-normal.ts'
import { PeakSearch, type Point, RISE } from './peak-search.ts'
import { solveFalling } from './root-finding.ts'

// A normal curve that has fallen by this much is 9 standard deviations from its peak.
const LOG_DENSITY_RANGE = 40

// The largest value of p(1 - p)(1 - 2p) is 1 over this.
const MOMENT_RATIO = 6 * Math.sqrt(3)

// How many steps a sum takes for each standard error, for the smallest error that the items and the curve can give.
const STEPS_PER_ERROR = 2

const DIRECTIONS = [-1, 1] as const

interface Estimate {
  readonly value: number
  readonly error: number
}

const NO_ESTIMATE: Estimate = { value: NaN, error: NaN }

/** Works out the value and the error of a score. Only the first two methods use the prior. */
export function estimateAbility(likelihood: AbilityLikelihood, prior: AbilityPrior, method: ScoreMethod): Estimate {
  switch (method) {
    case 'PosteriorMean':
      return getPosteriorMean(likelihood, prior)
    case 'PosteriorMode':
      return getPosteriorMode(likelihood, prior)
    case 'WeightedLikelihood':
      return likelihood.count === 0 ? NO_ESTIMATE : getWeightedLikelihood(likelihood)
    case 'MaximumLikelihood':
    default:
      return likelihood.hasPeak ? withInformationError(likelihood, getPeak(likelihood)) : NO_ESTIMATE
  }
}

/** Gets the mean and the standard deviation of the posterior. */
function getPosteriorMean(likelihood: AbilityLikelihood, prior: AbilityPrior): Estimate {
  if (likelihood.count === 0) return { value: prior.mean, error: prior.standardDeviation }

  const parts = prior.curves.map((curve) => integrate(likelihood, curve, prior.shape))
  const largest = parts.reduce((highest, { logWeight }) => Math.max(highest, logWeight), -Infinity)
  const weights = parts.map(({ logWeight }) => Math.exp(logWeight - largest))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const average = (getValue: (part: Integral) => number): number =>
    parts.reduce((sum, part, i) => sum + (weights[i] ?? 0) * getValue(part), 0) / total
  const mean = average((part) => part.mean)
  return { value: mean, error: Math.sqrt(average((part) => part.variance + (part.mean - mean) ** 2)) }
}

interface Integral {
  readonly logWeight: number
  readonly mean: number
  readonly variance: number
}

/**
 * Adds up one curve of the prior times the likelihood. The sum goes outward from a high point in equal steps, which is
 * very accurate for a smooth curve that falls to zero on both sides.
 */
function integrate(likelihood: AbilityLikelihood, curve: Curve, shape: BentNormal | undefined): Integral {
  const { mean: center, standardDeviation: scale } = curve
  // Without a shape this is the highest point of the posterior.
  const start = getCurveMode(likelihood, center, scale)
  const getLogDensity = (ability: number): number => {
    const distance = (ability - center) / scale
    return likelihood.getLogLikelihood(ability) + (shape?.getBend(distance) ?? 0) - (distance * distance) / 2
  }

  // Neither the curve, a single steep item nor the bend can change faster than this step can follow. The bend has its
  // nearest pole at π / 2 from the real line, like an item with a discrimination of 2.
  const curvature = (shape?.largestCurvature ?? 1) / (scale * scale)
  const sharpest = Math.max(
    Math.sqrt(likelihood.sumOfSquares / 4 + curvature),
    likelihood.steepest,
    shape === undefined ? 0 : 2 / scale,
  )
  const step = 1 / (STEPS_PER_ERROR * sharpest)

  let highest = getLogDensity(start)
  const nodes = [{ offset: 0, log: highest }]
  for (const direction of DIRECTIONS) {
    for (let i = 1; ; i++) {
      const offset = direction * i * step
      const log = getLogDensity(start + offset)
      if (
        highest - log > LOG_DENSITY_RANGE &&
        onlyFalls(likelihood, center, scale, shape?.largestSlope ?? 0, start + offset, direction)
      ) {
        break
      }
      highest = Math.max(highest, log)
      nodes.push({ offset, log })
    }
  }

  let total = 0
  let first = 0
  let second = 0
  for (const { offset, log } of nodes) {
    const density = Math.exp(log - highest)
    total += density
    first += density * offset
    second += density * offset * offset
  }
  const shift = first / total
  return {
    logWeight: curve.logWeight - Math.log(scale) + highest + Math.log(total * step),
    mean: start + shift,
    variance: second / total - shift * shift,
  }
}

/**
 * Says whether a curve times the likelihood only falls from here on. The part without the bend is concave, so its slope
 * only gets steeper. It is enough that it already falls faster than the bend can rise.
 */
function onlyFalls(
  likelihood: AbilityLikelihood,
  center: number,
  scale: number,
  largestSlope: number,
  ability: number,
  direction: -1 | 1,
): boolean {
  const slope = likelihood.getSlope(ability) - (ability - center) / (scale * scale)
  return direction * slope + largestSlope / scale <= 0
}

/** Gets the highest point of the likelihood times a normal curve, which has one peak. */
function getCurveMode(likelihood: AbilityLikelihood, mean: number, deviation: number): number {
  const variance = deviation * deviation
  // The slope of the likelihood falls as ability rises, so its value at the mean limits how far the mode can be.
  const end = mean + variance * likelihood.getSlope(mean)
  return solveFalling(
    (ability) => likelihood.getSlope(ability) - (ability - mean) / variance,
    Math.min(mean, end),
    Math.max(mean, end),
  )
}

/** Gets the highest point of the posterior, and an error from its second derivative there. */
function getPosteriorMode(likelihood: AbilityLikelihood, prior: AbilityPrior): Estimate {
  const { curves, shape } = prior
  const [first, second] = curves
  if (first === undefined) return NO_ESTIMATE
  if (shape !== undefined) return getBentMode(likelihood, shape, first)
  if (second !== undefined) return getMixtureMode(likelihood, curves)

  const mode = getCurveMode(likelihood, first.mean, first.standardDeviation)
  return { value: mode, error: 1 / Math.sqrt(likelihood.getInformation(mode) + 1 / first.standardDeviation ** 2) }
}

/** Gets the logarithm of one curve of a prior, without the constant that all curves share. */
function getLogPrior(curve: Curve, ability: number): number {
  const distance = (ability - curve.mean) / curve.standardDeviation
  return curve.logWeight - Math.log(curve.standardDeviation) - (distance * distance) / 2
}

/** Gets the highest point of the posterior for a mix of curves, which can have a peak for each. */
function getMixtureMode(likelihood: AbilityLikelihood, curves: readonly Curve[]): Estimate {
  // The logarithm of the prior and its first two derivatives.
  const getPrior = (ability: number): { value: number; slope: number; curvature: number } => {
    const logs = curves.map((curve) => getLogPrior(curve, ability))
    const nearest = logs.reduce((a, b) => Math.max(a, b))
    let total = 0
    let first = 0
    let second = 0
    for (const [i, { mean, standardDeviation }] of curves.entries()) {
      const part = Math.exp((logs[i] ?? -Infinity) - nearest)
      const precision = 1 / (standardDeviation * standardDeviation)
      const slope = (mean - ability) * precision
      total += part
      first += part * slope
      second += part * (slope * slope - precision)
    }
    first /= total
    return { value: nearest + Math.log(total), slope: first, curvature: second / total - first * first }
  }

  const precisions = curves.map(({ standardDeviation }) => 1 / (standardDeviation * standardDeviation))
  const sharpest = precisions.reduce((a, b) => Math.max(a, b))
  const flattest = precisions.reduce((a, b) => Math.min(a, b))

  // The third derivative of the logarithm of a sum of curves is the third central moment of their slopes, minus three
  // times the covariance of their slopes and precisions. The ranges of the two over the step limit both.
  const getLargestThirdDerivative = (ability: number, step: number): number => {
    const slopes = curves.map(({ mean }, i) => (mean - ability) * (precisions[i] ?? NaN))
    const range = slopes.reduce((a, b) => Math.max(a, b)) - slopes.reduce((a, b) => Math.min(a, b))
    return getLargestMoment(range + step * (sharpest - flattest), sharpest - flattest)
  }

  const shortest = 0.5 / Math.sqrt(likelihood.sumOfSquares / 4 + sharpest)
  const evaluate = (ability: number): Point => {
    const { value, slope, curvature } = getPrior(ability)
    const information = likelihood.getInformation(ability)
    const step = Math.max(shortest, likelihood.getStep(information, 1, sharpest))
    return {
      value: value + likelihood.getLogLikelihood(ability),
      slope: slope + likelihood.getSlope(ability),
      secondDerivative: curvature - information,
      step,
      thirdDerivative: likelihood.getLargestThirdDerivative(information) + getLargestThirdDerivative(ability, step),
    }
  }

  // The posterior is a sum with one term for each curve of the prior, and each term has one peak. At the highest point
  // of the sum, some term is at least the highest term over the number of terms. So only look there.
  const getTerm = (curve: Curve, ability: number): number =>
    getLogPrior(curve, ability) + likelihood.getLogLikelihood(ability)
  const terms = curves.map((curve) => {
    const mode = getCurveMode(likelihood, curve.mean, curve.standardDeviation)
    return { curve, mode, height: getTerm(curve, mode) }
  })
  const floor = terms.reduce((highest, { height }) => Math.max(highest, height), -Infinity) - Math.log(terms.length)
  const search = new PeakSearch(evaluate)
  for (const { curve, mode, height } of terms) {
    if (height < floor) continue
    for (const direction of DIRECTIONS) search.walk(mode, direction, (ability) => getTerm(curve, ability) < floor)
  }
  return withCurvatureError(evaluate, search.getHighest())
}

/** Gets the highest point of the posterior for a bent curve, which can have two peaks. */
function getBentMode(
  likelihood: AbilityLikelihood,
  shape: BentNormal,
  { mean: center, standardDeviation: scale }: Curve,
): Estimate {
  const sharpest = shape.largestCurvature / (scale * scale)
  const shortest = 0.5 / Math.sqrt(likelihood.sumOfSquares / 4 + sharpest)
  const evaluate = (ability: number): Point => {
    const distance = (ability - center) / scale
    const { slope, curvature } = shape.getBendDerivatives(distance)
    const information = likelihood.getInformation(ability)
    return {
      value: likelihood.getLogLikelihood(ability) + shape.getBend(distance) - (distance * distance) / 2,
      slope: likelihood.getSlope(ability) + (slope - distance) / scale,
      secondDerivative: (curvature - 1) / (scale * scale) - information,
      step: Math.max(shortest, likelihood.getStep(information, 1, sharpest)),
      thirdDerivative: likelihood.getLargestThirdDerivative(information) + shape.largestThirdDerivative / scale ** 3,
    }
  }

  const start = getCurveMode(likelihood, center, scale)
  const search = new PeakSearch(evaluate)
  for (const direction of DIRECTIONS) {
    search.walk(
      start,
      direction,
      (ability, best) =>
        evaluate(ability).value < best - RISE &&
        onlyFalls(likelihood, center, scale, shape.largestSlope, ability, direction),
    )
  }
  return withCurvatureError(evaluate, search.getHighest())
}

/** Gets the highest point of the likelihood times the square root of the information. */
function getWeightedLikelihood(likelihood: AbilityLikelihood): Estimate {
  // The likelihood alone has one peak, but items that lie far apart give the information several. Each item takes at
  // most a quarter of its squared discrimination from the second derivative, and half the logarithm of the information
  // takes at most a quarter of the largest one. Half of 1 over the square root of that total is the shortest step.
  const { steepest } = likelihood
  const shortest = 1 / Math.sqrt(likelihood.sumOfSquares + steepest * steepest)

  // The information is a sum with one term for each item. The logarithm of a term has a slope from -a to a, a second
  // derivative from -a² / 2 to 0, and a third derivative of at most 2a³ / (6√3).
  const largestChange = getLargestMoment(2 * steepest, (steepest * steepest) / 2) + (2 * steepest ** 3) / MOMENT_RATIO
  const evaluate = (ability: number): Point => {
    // At most, the likelihood takes the information from the second derivative and half its logarithm takes the
    // information of the strongest item. Together that is less than twice the information.
    const log = likelihood.getLogInformation(ability)
    const information = Math.exp(log.value)
    return {
      value: likelihood.getLogLikelihood(ability) + log.value / 2,
      slope: likelihood.getSlope(ability) + log.slope / 2,
      secondDerivative: log.curvature / 2 - information,
      step: Math.max(shortest, likelihood.getStep(information, 2, 0)),
      thirdDerivative: likelihood.getLargestThirdDerivative(information) + largestChange / 2,
    }
  }

  // If the answers are all the same, the highest point is near or beyond the last item in the direction that they
  // point.
  const isYes = likelihood.yesCount > 0
  const start = likelihood.hasPeak ? getPeak(likelihood) : isYes ? likelihood.hardest : likelihood.easiest
  const search = new PeakSearch(evaluate)
  for (const direction of DIRECTIONS) {
    // Going away from its peak, the likelihood only falls. If the answers are all the same it can also rise toward 1,
    // whose logarithm is 0.
    const canRise = !likelihood.hasPeak && direction > 0 === isYes
    search.walk(start, direction, (ability, best) => {
      const limit = canRise ? 0 : likelihood.getLogLikelihood(ability)
      return limit + likelihood.getLogInformation(ability, direction).value / 2 < best - RISE
    })
  }
  return withInformationError(likelihood, search.getHighest())
}

/** Gets the highest point of a likelihood that has one. */
function getPeak(likelihood: AbilityLikelihood): number {
  const [lower, upper] = likelihood.getPeakRange()
  return solveFalling((ability) => likelihood.getLogSlopeRatio(ability), lower, upper)
}

/** Adds the error from the information. Its logarithm gives a finite error where the information itself rounds to 0. */
function withInformationError(likelihood: AbilityLikelihood, value: number): Estimate {
  return { value, error: Math.exp(-likelihood.getLogInformation(value).value / 2) }
}

/** Adds the error from the second derivative. At a flat peak, rounding can give a positive one. */
function withCurvatureError(evaluate: (ability: number) => Point, value: number): Estimate {
  return { value, error: 1 / Math.sqrt(Math.max(-evaluate(value).secondDerivative, 0)) }
}

/** Gets the largest third central moment of a value with a given range, plus three times its largest covariance. */
function getLargestMoment(range: number, otherRange: number): number {
  return range ** 3 / MOMENT_RATIO + (3 * range * otherRange) / 4
}
