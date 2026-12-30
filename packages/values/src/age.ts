// .NET holds the months, and each part of the text, in an Int32.
const MIN = -(2 ** 31)
const MAX = 2 ** 31 - 1
// .NET reads no longer text from JSON.
const MAX_LENGTH = 1024

/**
 * Reads the JSON of an `AgeInMonths`, the .NET type for an age. It is text in the form `years:months`, such as `2:3`.
 *
 * @returns The age in months, or `undefined` if the JSON isn't valid.
 */
export function readAge(json: unknown): number | undefined {
  if (typeof json !== 'string' || json.length > MAX_LENGTH) return undefined
  const parts = json.split(':').map(readPart)
  const [years, months] = parts
  if (parts.length !== 2 || years === undefined || months === undefined) return undefined
  const total = years * 12 + months
  return isInt32(total) ? total : undefined
}

/**
 * Gets the JSON of an age in months, as .NET writes it: 27 months is `2:3`.
 *
 * @throws RangeError - The number isn't whole, or is outside the range of an `Int32`.
 */
export function writeAge(months: number): string {
  if (!isInt32(months)) throw new RangeError('Expected a whole number of months in the range of an Int32.')
  return `${Math.trunc(months / 12)}:${months % 12}`
}

// Reads what Int32.Parse does: digits, which can have a sign before them and white space around both.
function readPart(text: string): number | undefined {
  const [, digits] = /^[\t-\r ]*([+-]?\d+)[\t-\r ]*$/.exec(text) ?? []
  const value = Number(digits) + 0 // -0 becomes 0
  return isInt32(value) ? value : undefined
}

function isInt32(value: number): boolean {
  return Number.isInteger(value) && value >= MIN && value <= MAX
}
