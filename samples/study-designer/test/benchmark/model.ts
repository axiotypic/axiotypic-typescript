import type { Scores } from './data.ts'

// Gain, log noise and (for two groups only) center. A zero third coordinate keeps the same layout for both.
export type Vector = [number, number, number]

function summarize(values: number[]) {
  const n = values.length
  const mean = values.reduce((a, b) => a + b, 0) / n
  const squares = values.reduce((sum, x) => sum + (x - mean) ** 2, 0)
  return { n, mean, squares }
}

export function model(data: Scores) {
  const a = summarize(data.changed)
  const b = data.usual ? summarize(data.usual) : null
  const count = a.n + (b?.n ?? 0)
  const within = a.squares + (b?.squares ?? 0)

  // A normal likelihood needs only count, mean and the sum of squared deviations in each group.
  return ([gain, logNoise, center]: Vector) => {
    const variance = Math.exp(2 * logNoise)
    const changed = a.mean - (b ? center + gain / 2 : gain)
    const usual = b ? b.mean - (center - gain / 2) : 0
    const left = a.n * changed
    const right = (b?.n ?? 0) * usual
    const residual = (within + left * changed + right * usual) / variance
    // The noise prior is half normal. Changing variables to log noise adds logNoise to the log density.
    const penalty = gain ** 2 / 25 + (variance + center ** 2) / 400
    const logDensity = (1 - count) * logNoise - (residual + penalty) / 2
    const gradient: Vector = [
      (b ? (left - right) / 2 : left) / variance - gain / 25,
      1 - count + residual - variance / 400,
      b ? (left + right) / variance - center / 400 : 0,
    ]
    return { logDensity, gradient }
  }
}
