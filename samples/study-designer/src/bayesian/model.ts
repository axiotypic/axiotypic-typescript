// A single group supplies observations or paired changes. Only two groups supply usual scores.
export interface Scores {
  changed: number[]
  usual: number[] | null
}

export interface Prior {
  priorMean: number
  priorStandardDeviation: number
  standardDeviation: number
}

// Gain, log noise and (for two groups only) center. A zero third coordinate keeps the same layout for both.
export type Vector = [number, number, number]

function summarize(values: number[]) {
  const n = values.length
  const message = 'Supply at least two finite scores per group.'
  if (n < 2) throw new RangeError(message)
  let total = 0
  // Iteration visits empty slots as undefined, so a missing score cannot inflate the count.
  for (const value of values) {
    if (!Number.isFinite(value)) throw new RangeError(message)
    total += value
  }
  const mean = total / n
  const squares = values.reduce((sum, x) => sum + (x - mean) ** 2, 0)
  return { n, mean, squares }
}

export function model(data: Scores, prior: Prior) {
  const { priorMean, priorStandardDeviation, standardDeviation } = prior
  if (
    !Number.isFinite(priorMean) ||
    ![priorStandardDeviation, standardDeviation].every((x) => Number.isFinite(x) && x > 0)
  ) {
    throw new RangeError('Supply a finite prior mean and positive, finite standard deviations.')
  }
  if (data.usual !== null && data.usual.length !== data.changed.length) {
    throw new RangeError('Supply the same number of scores in each group.')
  }
  const gainVariance = priorStandardDeviation ** 2
  const scaleSquared = (2 * standardDeviation) ** 2
  const a = summarize(data.changed)
  const b = data.usual ? summarize(data.usual) : null
  const count = a.n + (b?.n ?? 0)
  const within = a.squares + (b?.squares ?? 0)
  // Each score and prior contributes a normal density. The half-normal noise
  // prior doubles the density on the positive half of the line.
  const scalePriors = b ? 2 : 1 // Noise and, for two groups, the center.
  const constant =
    Math.LN2 -
    ((count + 1 + scalePriors) * Math.log(2 * Math.PI)) / 2 -
    Math.log(priorStandardDeviation) -
    scalePriors * Math.log(2 * standardDeviation)

  // A normal likelihood needs only count, mean and the sum of squared deviations in each group.
  return ([gain, logNoise, center]: Vector) => {
    const variance = Math.exp(2 * logNoise)
    const changed = a.mean - (b ? center + gain / 2 : gain)
    const usual = b ? b.mean - (center - gain / 2) : 0
    const left = a.n * changed
    const right = (b?.n ?? 0) * usual
    const residual = (within + left * changed + right * usual) / variance
    // The noise prior is half normal. Changing variables to log noise adds logNoise to the log density.
    const penalty = (gain - priorMean) ** 2 / gainVariance + (variance + (b ? center ** 2 : 0)) / scaleSquared
    const logDensity = constant + (1 - count) * logNoise - (residual + penalty) / 2
    const gradient: Vector = [
      (b ? (left - right) / 2 : left) / variance - (gain - priorMean) / gainVariance,
      1 - count + residual - variance / scaleSquared,
      b ? (left + right) / variance - center / scaleSquared : 0,
    ]
    return { logDensity, gradient }
  }
}
