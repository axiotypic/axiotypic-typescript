const MAX_COEFFICIENT = 2n ** 96n - 1n
const MAX_SCALE = 28
// Far more digits than a decimal keeps. Without a limit, hostile text could take minutes.
const MAX_LENGTH = 1000

interface Decimal {
  /** The digits as a whole number, which is the value times ten to the power of `scale`. */
  readonly coefficient: bigint
  /** The number of digits after the point. */
  readonly scale: number
}

/**
 * Reads a number that the .NET type `decimal` holds exactly: up to 28 or 29 digits, with up to 28 after the point.
 *
 * It takes digits with an optional sign, point and exponent, such as `12.50`, `.5` or `-1.5e3`, and never rounds.
 *
 * @returns The digits without an exponent, or `undefined` if a `decimal` can't hold the number exactly. Zeros at the end
 * stay, as they do in .NET, so `12.50` isn't the same text as `12.5`. Compare them with {@link compareDecimals}.
 */
export function parseDecimal(text: string): `${number}` | undefined {
  const value = read(text)
  if (value === undefined) return undefined
  const { coefficient, scale } = value
  const digits = String(coefficient < 0n ? -coefficient : coefficient).padStart(scale + 1, '0')
  const point = digits.length - scale
  const fraction = scale > 0 ? `.${digits.slice(point)}` : ''
  return `${coefficient < 0n ? '-' : ''}${digits.slice(0, point)}${fraction}` as `${number}`
}

/**
 * Compares two decimals by their exact values. It can sort an array of them.
 *
 * @returns A negative number if the first is less, a positive one if it is greater, or 0 if they are equal, as `1.5` and
 * `1.50` are.
 * @throws RangeError - A `decimal` can't hold one of them exactly.
 */
export function compareDecimals(left: string, right: string): number {
  const a = read(left)
  const b = read(right)
  if (a === undefined || b === undefined) throw new RangeError('Expected two decimals.')
  const scale = Math.max(a.scale, b.scale)
  const difference = a.coefficient * 10n ** BigInt(scale - a.scale) - b.coefficient * 10n ** BigInt(scale - b.scale)
  return difference < 0n ? -1 : difference > 0n ? 1 : 0
}

// Applies the exponent, and drops zeros at the end only where the number would not fit without that.
function read(text: string): Decimal | undefined {
  if (typeof text !== 'string' || text.length > MAX_LENGTH) return undefined
  // The digits can all be on one side of the point.
  const match = /^([+-]?)(?=\.?\d)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text)
  if (!match) return undefined
  const [, sign, whole = '', fraction = '', exponent = '0'] = match
  let coefficient = BigInt(whole + fraction)
  let scale = fraction.length - Number(exponent)

  if (coefficient === 0n) return { coefficient, scale: Math.min(Math.max(scale, 0), MAX_SCALE) }
  if (scale < 0) {
    if (scale < -MAX_SCALE) return undefined
    coefficient *= 10n ** BigInt(-scale)
    scale = 0
  }

  while (scale > MAX_SCALE || coefficient > MAX_COEFFICIENT) {
    if (scale === 0 || coefficient % 10n !== 0n) return undefined
    coefficient /= 10n
    scale--
  }
  return { coefficient: sign === '-' ? -coefficient : coefficient, scale }
}
