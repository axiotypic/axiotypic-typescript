// The upper tail of the standard normal distribution and its inverse.
//
// The tables are Chebyshev series. A script in axiotypic-dotnet derives them from the definitions:
// numerics/test/Axiotypic.Numerics.Tests/ReferenceValues/coefficients.py.

import { LOG_SQRT_TWO_PI, roundingOfProduct, SQRT_TWO_PI } from './special-functions.ts'

/** (y + 5) exp(y²/2) Q(y) for y ≥ 0, by (y - 5) / (y + 5), where Q is the upper tail. */
const SCALED_TAIL = [
  1.0849974311281507, -0.9451212330235238, 0.3395428248397067, -0.10080114900127923, 0.02434161739194819,
  -0.0045780677530837645, 0.0005962634793872587, -3.0034572403998326e-5, -6.9582080289731465e-6, 1.6616222750752958e-6,
  -4.290591277534993e-8, -3.778472668407595e-8, 4.656555405437076e-9, 7.26731898119583e-10, -1.8760709560447877e-10,
  -1.3548475355194411e-11, 6.754835393421352e-12, 2.838977484396001e-13, -2.470501242836461e-13, -9.045031546661597e-15,
  9.451160470558186e-15, 4.824922074102907e-16, -3.745297709234046e-16, -3.173853729642393e-17, 1.4864637521144193e-17,
  2.0976412341660176e-18,
]

/** The quantile of 1/2 + q over q, for |q| ≤ 0.375, by q² from 0 to 0.140625. */
const CENTRAL_QUANTILE = [
  2.75626240773562, 0.2762559100066958, 0.030207156709674277, 0.004124957243077576, 0.000626201371068278,
  0.00010112940123524067, 1.7007480612069465e-5, 2.9431496228783427e-6, 5.202354291607284e-7, 9.347554480275329e-8,
  1.701559969437519e-8, 3.1303632648441214e-9, 5.809730753368261e-10, 1.0862533348615106e-10, 2.04385966455798e-11,
  3.866716242507591e-12, 7.350256475202629e-13, 1.4030836200438666e-13, 2.688310341937328e-14, 5.1679344407063756e-15,
  9.964365188597695e-16, 1.9264240320283895e-16, 3.7334957521841835e-17,
]

/** The y with Q(y) = exp(-r²), by r from √ln 8 to 4. */
const NEAR_QUANTILE = [
  3.2006126740954515, 2.0064560096383626, -0.035367472977311784, 0.00675391207582317, -0.0013401932437814002,
  0.0002733018892641462, -5.696397659367705e-5, 1.209531664531863e-5, -2.610094947938607e-6, 5.712691639250314e-7,
  -1.2658414826762845e-7, 2.8349988245606195e-8, -6.40797193673161e-9, 1.459908166080502e-9, -3.348838799243469e-10,
  7.727347228371944e-11, -1.7922770054041998e-11, 4.175858620413588e-12, -9.768453398969244e-13, 2.293272167218061e-13,
  -5.4010122149125867e-14, 1.2756990854625396e-14, -3.0210493906308116e-15, 7.171377288387592e-16,
  -1.706059260433621e-16, 4.06681947724721e-17, -9.71217444832752e-18,
]

/** The y with Q(y) = exp(-r²), by r from 4 to 10. */
const MIDDLE_QUANTILE = [
  9.553165534767034, 4.351749896708337, -0.01951752531227656, 0.0036717541275253828, -0.0007102893838372542,
  0.0001398935497784146, -2.7903430174258618e-5, 5.618836214546447e-6, -1.1399776873452423e-6, 2.327203156164715e-7,
  -4.7760691275723926e-8, 9.847689287966438e-9, -2.039072036167709e-9, 4.238612141775365e-10, -8.842993238611571e-11,
  1.851279169088908e-11, -3.888360032302196e-12, 8.192466867738957e-13, -1.731217203914592e-13, 3.6687087133317285e-14,
  -7.79535847024908e-15, 1.6605674175777586e-15, -3.5457745017368395e-16, 7.588173905407781e-17,
]

/** The y with Q(y) = exp(-r²), by r from 10 to 27.5. */
const FAR_QUANTILE = [
  26.3449961516424, 12.439147366567832, -0.01356481292672657, 0.002956370306165688, -0.0006586260832312742,
  0.00014881823768766683, -3.396255865449165e-5, 7.80873784855996e-6, -1.805857611040415e-6, 4.1957790693236244e-7,
  -9.786071801869674e-8, 2.289817079083932e-8, -5.372563976675409e-9, 1.2635338824876413e-9, -2.9777305987400683e-10,
  7.030246345154369e-11, -1.6624737620020296e-11, 3.937002308384589e-12, -9.335608683957605e-13, 2.2163324395737915e-13,
  -5.2674400235173296e-14, 1.2531424146183625e-14, -2.9840531800933055e-15, 7.111999634094721e-16,
  -1.6964205265007537e-16,
]

// The series for the center of the quantile covers probabilities within this distance of 1/2.
const CENTER_WIDTH = 0.375
const SQRT_LOG_EIGHT = 1.4420268866008827

/** Gets the probability above a `y` that isn't negative, as an exponent and what to multiply its exponential by. */
export function getNormalTail(y: number): readonly [exponent: number, factor: number] {
  return [getNormalExponent(y), getScaledNormalTail(y, correctSquare(y))]
}

/** Gets the upper probability at a nonnegative y times exp(y² / 2), even when the probability rounds to zero. */
export function getScaledNormalTail(y: number, correction = 1): number {
  return (correction * sumChebyshev(SCALED_TAIL, 1 - 10 / (y + 5))) / (y + 5)
}

/** Gets the density at `y` of the distribution with this standard deviation and a mean of 0, in units of it. */
export function getNormalDensity(y: number, standardDeviation: number): number {
  const exponent = getNormalExponent(y)
  // The division by the standard deviation is last, because 1 over a small one can be too large for a number.
  return exponent > -700
    ? (Math.exp(exponent) * correctSquare(y)) / SQRT_TWO_PI / standardDeviation
    : Math.exp(exponent - LOG_SQRT_TWO_PI - Math.log(standardDeviation)) * correctSquare(y)
}

/** Gets `-y² / 2`, also where the square alone is too large for a number. */
export function getNormalExponent(y: number): number {
  return -(y / 2) * y
}

/** Gets the value with a probability above it, from 0 to 0.5. */
export function getUpperNormalQuantile(probability: number): number {
  return 0.5 - probability <= CENTER_WIDTH ? getCentralQuantile(0.5 - probability) : getTailQuantile(probability)
}

/**
 * Gets the distance from zero that a value is within, with a probability from 0 to 1. This keeps the digits of a small
 * probability, which a tail close to a half loses.
 */
export function getNormalDistance(probability: number): number {
  return probability <= 0.5 ? getCentralQuantile(probability / 2) : getUpperNormalQuantile((1 - probability) / 2)
}

/** Gets what to multiply `exp(-y² / 2)` by to correct it for the rounding of the square. */
function correctSquare(y: number): number {
  // Further out only the logarithm of the result fits in a number, and that rounds by more than this corrects. The rounding
  // of the square can also be more than 2 there.
  return y < 64 ? 1 - roundingOfProduct(y, y) / 2 : 1
}

function getCentralQuantile(fromCenter: number): number {
  const middle = (CENTER_WIDTH * CENTER_WIDTH) / 2
  return fromCenter * sumChebyshev(CENTRAL_QUANTILE, (fromCenter * fromCenter - middle) / middle)
}

function getTailQuantile(probability: number): number {
  if (probability === 0) return Infinity
  const r = Math.sqrt(-Math.log(probability))
  return r <= 4
    ? sumChebyshev(NEAR_QUANTILE, scale(r, SQRT_LOG_EIGHT, 4))
    : r <= 10
      ? sumChebyshev(MIDDLE_QUANTILE, scale(r, 4, 10))
      : sumChebyshev(FAR_QUANTILE, scale(r, 10, 27.5))
}

/** Gets where a value is between two others, from -1 to 1. */
function scale(value: number, low: number, high: number): number {
  return (value - low - (high - value)) / (high - low)
}

/** Sums a Chebyshev series by Clenshaw's recurrence. */
function sumChebyshev(series: readonly number[], x: number): number {
  let next = 0
  let afterNext = 0
  for (let i = series.length - 1; i > 0; i--) {
    ;[next, afterNext] = [2 * x * next + ((series[i] ?? 0) - afterNext), next]
  }
  return x * next + ((series[0] ?? 0) - afterNext)
}
