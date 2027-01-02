import { StudentTDistribution } from '@axiotypic/statistics'

// Gauss-Legendre points and weights on [0, 1]. Newton's method finds the roots of the
// Legendre polynomial on [-1, 1]. Map each root and halve its weight for the shorter interval.
export function quadrature(order: number) {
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
  const logDensity = (a: number) => d * Math.log(Math.cos(a)) + (d - 1) * Math.log(Math.sin(a))
  const highest = logDensity(peak)
  const terms = angles.map(({ point, weight }) => {
    const a = start + point * (end - start)
    return {
      weight: weight * Math.exp(logDensity(a) - highest),
      scale: Math.sin(a) * Math.sqrt(together / d),
      shift: Math.cos(a) * Math.sqrt(together),
    }
  })
  const total = terms.reduce((sum, term) => sum + term.weight, 0)
  for (const term of terms) term.weight /= total

  // Effect is in units of the regression spread, before dividing by the study size.
  function above(limit: number, effect: number) {
    let sum = 0
    for (const { weight, scale, shift } of terms) sum += weight * t.upperProbability(scale * limit - shift * effect)
    return Math.min(sum, 1)
  }

  function density(value: number, effect: number) {
    let sum = 0
    for (const { weight, scale, shift } of terms) sum += weight * scale * t.density(scale * value - shift * effect)
    return sum
  }

  // Integrate the estimate over the significant tail. For a t density f with v degrees
  // of freedom, the integral of x f(x) above u is (v + u²) f(u) / (v - 1).
  function partialMean(limit: number, effect: number) {
    let sum = 0
    for (const { weight, scale, shift } of terms) {
      const u = scale * limit - shift * effect
      const moment = ((together + u * u) * t.density(u)) / (together - 1)
      sum += weight * (effect * t.upperProbability(u) + moment / shift)
    }
    return sum
  }

  return { above, density, partialMean }
}
