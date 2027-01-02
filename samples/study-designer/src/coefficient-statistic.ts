import { StudentTDistribution } from '@axiotypic/statistics'

// Gauss-Legendre points and weights on [0, 1]. Newton's method finds the roots of the
// Legendre polynomial on [-1, 1]. Map each root and halve its weight for the shorter interval.
function quadrature(order: number) {
  return Array.from({ length: order }, (_, i) => {
    let root = Math.cos((Math.PI * (i + 0.75)) / (order + 0.5))
    let slope = 1
    for (let step = 0; step < 6; step++) {
      let previous = 0
      let current = 1
      for (let n = 1; n <= order; n++) {
        const next = ((2 * n - 1) * root * current - (n - 1) * previous) / n
        previous = current
        current = next
      }
      slope = (order * (previous - root * current)) / (1 - root * root)
      root -= current / slope
    }
    return { point: (1 + root) / 2, weight: 1 / ((1 - root * root) * slope * slope) }
  })
}

const coarse = quadrature(12)
const fine = quadrature(24)

// With few people and a strict significance level, the rise in power can be steep
// even within one interval. Split it until the two estimates agree.
export function integrate(f: (x: number) => number, start: number, end: number, depth = 0): number {
  function estimate(rule: typeof fine) {
    let sum = 0
    for (const { point, weight } of rule) sum += weight * f(start + (end - start) * point)
    return (end - start) * sum
  }
  const value = estimate(fine)
  if (depth >= 16 || Math.abs(value - estimate(coarse)) < 1e-11) return value
  const middle = (start + end) / 2
  return integrate(f, start, middle, depth + 1) + integrate(f, middle, end, depth + 1)
}

const angles = quadrature(48)

// See CoefficientStatistic in the .NET sample. With normal variables, the sums of squares
// left in the cause and outcome are independent chi-squared variables with d + 1 and d
// degrees of freedom. Write their square roots as r cos(a) and r sin(a). The angle a is
// independent of r. At each angle a shifted, scaled t distribution accounts for r.
export function coefficientStatistic(d: number) {
  const together = 2 * d + 1
  const t = new StudentTDistribution(together)
  const peak = Math.atan(Math.sqrt((d - 1) / d))
  const reach = 3.5 / Math.sqrt(d + 1)
  const start = Math.max(0, peak - reach)
  const end = Math.min(Math.PI / 2, peak + reach)
  const logWeight = (a: number) => d * Math.log(Math.cos(a)) + (d - 1) * Math.log(Math.sin(a))
  const highest = logWeight(peak)
  const sineFactor = Math.sqrt(together / d)
  const cosineFactor = Math.sqrt(together)
  function atAngle(a: number, weight: number) {
    return {
      weight: weight * Math.exp(logWeight(a) - highest),
      scale: Math.sin(a) * sineFactor,
      shift: Math.cos(a) * cosineFactor,
    }
  }
  const terms = angles.map(({ point, weight }) => atAngle(start + point * (end - start), weight))
  const total = terms.reduce((sum, term) => sum + term.weight, 0)
  for (const term of terms) term.weight /= total

  // The t argument is A sin(a) - B cos(a). Near its zero it changes at a rate
  // of hypot(A, B) per radian. A strict test can put nearly the whole change
  // in tail probability between two of the fixed angles.
  function average(limit: number, effect: number, value: (u: number, shift: number) => number) {
    const a = sineFactor * limit
    const b = cosineFactor * effect
    const rate = Math.hypot(a, b)
    let sum = 0
    // Keep the fixed rule when there are at least three angles per unit of change on average.
    if (rate * (end - start) <= angles.length / 3) {
      for (const { weight, scale, shift } of terms) sum += weight * value(scale * limit - shift * effect, shift)
      return sum
    }

    // Split around the transition so both quadrature rules sample it even
    // when it is too narrow for either rule to detect on the full interval.
    const center = Math.atan2(b, a)
    const radius = 8 / rate
    function weighted(angle: number) {
      const { weight, scale, shift } = atAngle(angle, 1)
      return (weight / total) * value(scale * limit - shift * effect, shift)
    }
    let left = start
    for (const bound of [center - radius, center, center + radius, end]) {
      const right = Math.min(end, bound)
      if (right <= left) continue
      sum += integrate(weighted, left, right)
      left = right
    }
    return sum / (end - start)
  }

  // Effect is in units of the regression spread, before dividing by the study size.
  function above(limit: number, effect: number) {
    return Math.min(
      average(limit, effect, (u) => t.upperProbability(u)),
      1,
    )
  }

  function logDensity(value: number, effect: number) {
    // At large sizes every density can round to zero away from the peak.
    // Subtract the largest log term before exponentiating to keep their relative sizes.
    const logs = terms.map(
      ({ weight, scale, shift }) => Math.log(weight * scale) + t.logDensity(scale * value - shift * effect),
    )
    const largest = Math.max(...logs)
    if (largest === -Infinity) return largest
    return largest + Math.log(logs.reduce((sum, log) => sum + Math.exp(log - largest), 0))
  }

  // Integrate the estimate over the significant tail. For a t density f with v degrees
  // of freedom, the integral of x f(x) above u is (v + u²) f(u) / (v - 1).
  function partialMean(limit: number, effect: number) {
    // Keep the integration tolerance relative to the scale of a large effect.
    const unit = Math.max(1, Math.abs(effect))
    return (
      unit *
      average(limit, effect, (u, shift) => {
        const moment = ((together + u * u) * t.density(u)) / (together - 1)
        return (effect * t.upperProbability(u) + moment / shift) / unit
      })
    )
  }

  return { above, logDensity, partialMean }
}
