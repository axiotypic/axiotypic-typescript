// Sums and ratios without rounding. A finite number is a whole number times a power of two, so `bigint` holds sums and
// products of them exactly, and a result rounds only at the end.

/** Numbers as whole multiples of 2 to the power of `exponent`. */
export interface ExactNumbers {
  readonly multiples: readonly bigint[]
  readonly exponent: number
}

/** `value` times 2 to the power of `exponent`, which can be too large or too small for a number. */
export interface ScaledNumber {
  readonly value: number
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
 * Divides a whole number by a positive one and multiplies by 2 to the power of `exponent`. The value is rounded once, and
 * its exponent is even.
 */
export function divide(numerator: bigint, denominator: bigint, exponent: number): ScaledNumber {
  const size = numerator < 0n ? -numerator : numerator
  // The quotient gets at least 64 bits, and a number holds 53.
  let shift = 68 + 4 * (denominator.toString(16).length - size.toString(16).length)
  if ((exponent - shift) % 2 !== 0) shift += 1
  const [top, bottom] = shift > 0 ? [size << BigInt(shift), denominator] : [size, denominator << BigInt(-shift)]
  // If there is a remainder, a last bit of 1 stands for it. Then a quotient just over halfway between two numbers rounds up.
  const quotient = (top / bottom) | (top % bottom === 0n ? 0n : 1n)
  return { value: Number(numerator < 0n ? -quotient : quotient), exponent: exponent - shift }
}

/** Gets the square root of a quotient. */
export function squareRoot({ value, exponent }: ScaledNumber): ScaledNumber {
  return { value: Math.sqrt(value), exponent: exponent / 2 }
}

/** Gets the number itself, which is 0 or infinite where it's out of range. */
export function toNumber({ value, exponent }: ScaledNumber): number {
  // The value has up to 72 bits. Between the two steps it stays in range, unless the result is out of range too.
  const half = Math.trunc(exponent / 2)
  return value * 2 ** half * 2 ** (exponent - half)
}
