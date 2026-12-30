// Sums and ratios without rounding. A finite number is a whole number times a power of two, so `bigint` holds sums and
// products of them exactly, and a result rounds only at the end.

// From here down, a number has fewer than 53 bits.
const SMALLEST_NORMAL = 2 ** -1022

/** Numbers as whole multiples of 2 to the power of `exponent`. */
export interface ExactNumbers {
  readonly multiples: readonly bigint[]
  readonly exponent: number
}

/**
 * The size of a result before it is rounded, which is `digits` times 2 to the power of `exponent`. If it isn't exact, the
 * result is larger than that by less than one digit.
 */
export interface Unrounded {
  readonly isNegative: boolean
  readonly digits: bigint
  readonly isExact: boolean
  readonly exponent: number
}

/** Gets the numbers of a sample. A missing one is `NaN`. */
export function readNumbers(values: Iterable<number | null>): Float64Array<ArrayBuffer> {
  return Float64Array.from(values, (value) => value ?? NaN)
}

/** Gets the exact values of finite numbers, from an array with a buffer of its own. */
export function toExact(numbers: Float64Array<ArrayBuffer>): ExactNumbers {
  // A number has a sign bit, 11 bits for the exponent, then 52 digits. All but the smallest numbers have a leading 1 as well.
  const parts = Array.from(new BigUint64Array(numbers.buffer), (bits) => {
    const digits = bits & 0xf_ffff_ffff_ffffn
    const exponent = Number((bits >> 52n) & 0x7ffn)
    const size = exponent === 0 ? digits : digits | 0x10_0000_0000_0000n
    return { multiple: bits >> 63n === 0n ? size : -size, exponent: Math.max(exponent, 1) }
  })
  const lowest = parts.reduce((least, part) => (part.multiple === 0n ? least : Math.min(least, part.exponent)), 2046)
  return {
    multiples: parts.map(({ multiple, exponent }) => multiple << BigInt(exponent - lowest)),
    exponent: lowest - 1075,
  }
}

/** Adds whole numbers. */
export function sum(numbers: readonly bigint[]): bigint {
  return numbers.reduce((total, x) => total + x, 0n)
}

/** Multiplies each whole number by the one at the same place in another list, and adds the products. */
export function sumProducts(a: readonly bigint[], b: readonly bigint[]): bigint {
  return a.reduce((total, x, i) => total + x * (b[i] ?? 0n), 0n)
}

/**
 * Divides a whole number by a positive one and multiplies by 2 to the power of `exponent`. A result that isn't 0 has at least
 * 128 bits, and its exponent is even.
 */
export function divide(numerator: bigint, denominator: bigint, exponent: number): Unrounded {
  const isNegative = numerator < 0n
  const size = isNegative ? -numerator : numerator
  let shift = 132 + 4 * (denominator.toString(16).length - size.toString(16).length)
  if ((exponent - shift) % 2 !== 0) shift += 1
  const [top, bottom] = shift > 0 ? [size << BigInt(shift), denominator] : [size, denominator << BigInt(-shift)]
  const digits = top / bottom
  return { isNegative, digits, isExact: digits * bottom === top, exponent: exponent - shift }
}

/** Gets the square root of a quotient that isn't negative. A root that isn't 0 has at least 64 bits. */
export function squareRoot(square: Unrounded): Unrounded {
  if (square.digits === 0n) return square
  // The estimate has 52 correct bits. One step of Newton's method doubles that, and is never too low.
  const estimate = BigInt(Math.sqrt(Number(square.digits)))
  const root = (estimate + square.digits / estimate) / 2n
  const digits = root * root > square.digits ? root - 1n : root
  return {
    isNegative: false,
    digits,
    isExact: square.isExact && digits * digits === square.digits,
    exponent: square.exponent / 2,
  }
}

/** Rounds a result to the nearest number, which is 0 or infinite where it's out of range. */
export function toNumber({ isNegative, digits, isExact, exponent }: Unrounded): number {
  // The power of 2 can be infinite here, and 0 times that isn't a number.
  if (digits === 0n) return 0

  // A last bit of 1 stands for the rest of the digits. Then a result just over halfway between two numbers rounds up.
  const size = isExact ? digits : digits | 1n
  // One power of 2 alone can be out of range when the result isn't.
  const half = Math.trunc(exponent / 2)
  const rounded = Number(size) * 2 ** half * 2 ** (exponent - half)
  // The smallest numbers have fewer digits, so the last product has rounded the result a second time.
  const result = rounded > SMALLEST_NORMAL ? rounded : roundToMultiple(size, -1074 - exponent)
  return isNegative ? -result : result
}

/** Rounds `size` over 2 to the power of `bits` to a whole number, then multiplies it by the smallest number. */
function roundToMultiple(size: bigint, bits: number): number {
  const unit = 1n << BigInt(bits)
  const whole = size / unit
  const twice = 2n * (size % unit)
  const isUp = twice > unit || (twice === unit && whole % 2n === 1n)
  return Number(isUp ? whole + 1n : whole) * Number.MIN_VALUE
}
