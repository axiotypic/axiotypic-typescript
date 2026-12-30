// The parts that the distributions share. The methods are those of Axiotypic.Numerics in .NET.

/** The square root of 2π. */
export const SQRT_TWO_PI = 2.5066282746310007

/** The natural logarithm of the square root of 2π. */
export const LOG_SQRT_TWO_PI = 0.9189385332046727

// A sum ends when a term changes it by less than this. The terms left out can add up to several times the last one.
const NEGLIGIBLE = 2 ** -58

/** Gets `exp(exponent) factor`, also where the exponential alone is too small for a number. */
export function scaledExp(exponent: number, factor: number): number {
  return exponent > -700 ? Math.exp(exponent) * factor : Math.exp(exponent + Math.log(factor))
}

/** Gets the natural logarithm of `a b / c`, also where the product is too small or too large for a number. */
export function logRatio(a: number, b: number, c: number): number {
  const product = a * b
  return product > 1e-290 && product < 1e290 ? Math.log(product / c) : Math.log(a) + Math.log(b) - Math.log(c)
}

/** Gets what `a b` loses when it rounds, by Dekker's method, or 0 where that is out of range. */
export function roundingOfProduct(a: number, b: number): number {
  const product = a * b
  const [highA, highB] = [highHalf(a), highHalf(b)]
  const [lowA, lowB] = [a - highA, b - highB]
  const rounding = highA * highB - product + highA * lowB + lowA * highB + lowA * lowB
  return Number.isFinite(rounding) ? rounding : 0
}

/** Gets the half of the digits of a number at its front. */
function highHalf(value: number): number {
  // The product below would be too large for a number.
  if (Math.abs(value) > 2 ** 990) return highHalf(value * 2 ** -53) * 2 ** 53
  const shifted = value * (2 ** 27 + 1)
  return shifted - (shifted - value)
}

/**
 * Gets `x - ln(1 + x)`, which is never negative. Near zero the two are almost equal, so this takes the difference before it
 * calculates either.
 *
 * @param x - A number above -1.
 * @param logarithm - The natural logarithm of `1 + x`. An `x` from -0.5 to 0.5 doesn't need it.
 */
export function deviance(x: number, logarithm = 0): number {
  if (Math.abs(x) > 0.5) return x - logarithm
  // ln(1 + x) is 2 atanh(s).
  const s = x / (2 + x)
  const square = s * s
  return s * (x - 2 * square * atanhTail(square))
}

/** Gets the natural logarithm of `Γ(z)` over Stirling's `√(2π / z) (z / e)ᶻ`, for a `z` of 0.005 or more. */
export function stirlingError(z: number): number {
  let sum = 0
  let n = z
  if (n < 0.5) {
    sum = (n + 0.5) * Math.log((n + 1) / n) - 1
    n++
  }
  // Each step up to 12 adds (n + 1/2) ln((n + 1) / n) - 1, as a series of positive terms.
  for (; n < 12; n++) {
    const square = (2 * n + 1) ** -2
    sum += square * atanhTail(square)
  }
  const s = n ** -2
  const series =
    1 / 12 - s * (1 / 360 - s * (1 / 1260 - s * (1 / 1680 - s * (1 / 1188 - s * (691 / 360_360 - s / 156)))))
  return sum + series / n
}

/** Sums `1/3 + s/5 + s²/7 + …` for an `s` from 0 to 1/4. */
function atanhTail(s: number): number {
  let sum = 0
  for (let i = s > 0.05 ? 26 : s > 0.002 ? 12 : 5; i >= 0; i--) sum = sum * s + 1 / (2 * i + 3)
  return sum
}

/** Sums `1 + r(1) + r(1) r(2) + …`, whose terms are positive and in the end fall. */
export function sumSeries(ratio: (n: number) => number): number {
  let sum = 1
  let term = 1
  for (let n = 1; term > sum * NEGLIGIBLE; n++) {
    term *= ratio(n)
    sum += term
  }
  return sum
}

/**
 * Evaluates `first + n(1) / (d(1) + n(2) / (d(2) + …))` from the front, by Steed's method. It adds a correction for each term,
 * so the roundings of hundreds of terms don't build up as they do in a product.
 */
export function continuedFraction(
  first: number,
  numerator: (m: number) => number,
  denominator: (m: number) => number,
): number {
  let inverse = 1 / denominator(1)
  let correction = numerator(1) * inverse
  let sum = first + correction
  for (let m = 2; Math.abs(correction) > Math.abs(sum) * NEGLIGIBLE; m++) {
    const top = numerator(m)
    const next = 1 / (top * inverse + denominator(m))
    correction *= -top * inverse * next
    inverse = next
    sum += correction
  }
  return sum
}

/** The smallest curvature that `integrateTail` takes. Below it, a series or a continued fraction ends soon. */
export const SMALLEST_CURVATURE = 1000

/**
 * Integrates the density of a beta distribution below `x`, over `xᵃ yᵇ / B(a, b)`, where `y` is `1 - x`. At `x (1 - y r)`
 * the exponent is the sum of three terms that are never positive, so nothing cancels.
 *
 * A gamma distribution is the limit where one shape is infinite. For its lower tail, give an `x` of 0, a `y` of 1 and a `b` of
 * 0. For its upper tail, give an `x` of 1, a `y` of 0 and an `a` of 0.
 *
 * @param shortfall - `a y - b x`, which isn't negative.
 * @param curvature - `a y² + b x²`, which is `SMALLEST_CURVATURE` or more.
 */
export function integrateTail(
  a: number,
  b: number,
  x: number,
  y: number,
  shortfall: number,
  curvature: number,
): number {
  // Past an exponent of about -44 the rest is less than 1e-17 of the whole. Up to there, 32 nodes leave an error below
  // 1e-17 for the smallest curvature.
  const depth = 44
  // Both parts of the sum are halved, because a large shortfall twice over can be too large for a number.
  const half = depth / 2 / (shortfall / 2 + Math.hypot(shortfall / 2, Math.sqrt((depth * curvature) / 2)))
  rule ??= createRule(32)
  let sum = 0
  for (const [node, weight] of rule) {
    const r = half * (1 + node)
    const exponent = -shortfall * r - a * deviance(-y * r) - b * deviance(x * r)
    sum += (weight * Math.exp(exponent)) / ((1 - y * r) * (1 + x * r))
  }
  return half * sum
}

let rule: readonly (readonly [node: number, weight: number])[] | undefined

/** Gets the nodes and weights of the Gauss-Legendre rule of a length, by Newton's method. */
function createRule(length: number): readonly (readonly [node: number, weight: number])[] {
  return Array.from({ length }, (_, i) => {
    let node = Math.cos((Math.PI * (i + 0.75)) / (length + 0.5))
    let slope = 1
    // Each step squares the error, so from that start this is more than enough.
    for (let step = 0; step < 6; step++) {
      let [value, previous] = [1, 0]
      for (let n = 1; n <= length; n++) {
        ;[value, previous] = [((2 * n - 1) * node * value - (n - 1) * previous) / n, value]
      }
      slope = (length * (previous - node * value)) / (1 - node * node)
      node -= value / slope
    }
    return [node, 2 / ((1 - node * node) * slope * slope)] as const
  })
}
