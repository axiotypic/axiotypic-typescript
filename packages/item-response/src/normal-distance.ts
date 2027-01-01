const SQRT_TWO_OVER_PI = Math.sqrt(2 / Math.PI)

// The share within 2 standard deviations is 0.954, so up to here neither it nor the rest loses many digits.
const SERIES_END = 2

// The continued fraction gives every digit from 2 standard deviations with this many terms, and sooner further out.
const FRACTION_TERMS = 200

/** Gets the distance from the mean, in standard deviations, that a share of a normal distribution is within. */
export function getNormalDistance(share: number): number {
  let distance = 0
  for (;;) {
    // The share outside falls more and more slowly, so Newton's method from 0 never passes the answer.
    const density = SQRT_TWO_OVER_PI * Math.exp((-distance * distance) / 2)
    const missing =
      distance < SERIES_END
        ? share - density * sumSeries(distance)
        : density * getFractionOutside(distance) - (1 - share)
    const step = missing / density
    distance += step
    if (step <= 1e-15 * distance) return distance
  }
}

/** Gets the share within a distance over the density there, which is `d + d³ / 3 + d⁵ / (3 · 5) + …`. */
function sumSeries(distance: number): number {
  let sum = distance
  let term = distance
  for (let odd = 3; term > 1e-17 * sum; odd += 2) {
    term *= (distance * distance) / odd
    sum += term
  }
  return sum
}

/** Gets the share outside a distance over the density there, which is `1 / (d + 1 / (d + 2 / (d + 3 / …)))`. */
function getFractionOutside(distance: number): number {
  let rest = distance
  for (let term = FRACTION_TERMS; term > 0; term--) rest = distance + term / rest
  return 1 / rest
}
