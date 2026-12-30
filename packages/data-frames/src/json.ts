/** A JSON number kept as its text, such as `12.50`, because a JavaScript number would lose digits. */
export class JsonNumber {
  readonly text: string

  /** @throws SyntaxError if `text` isn't a number as JSON writes one. */
  constructor(text: string) {
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) throw new SyntaxError('Expected a JSON number.')
    this.text = text
  }

  toString(): string {
    return this.text
  }
}

/** What {@link parseJson} returns and {@link stringifyJson} takes. */
export type JsonValue =
  | null
  | boolean
  | number
  | bigint
  | string
  | JsonNumber
  | readonly JsonValue[]
  | { readonly [name: string]: JsonValue | undefined }

const DECIMAL_TAG = /^(?:na_)?decimal$/i

// Text without any of these holds nothing that JSON.parse would change: 16 digits in a row that make a whole number,
// a decimal tag, or an escape that could hide a tag.
const NEEDS_EXACT = /(?:^|[[,:\s])-?\d{16,}\s*(?:$|[,\]}])|"(?:na_)?decimal"|\\u00/i

/**
 * Parses JSON as `JSON.parse` does, except for numbers that a JavaScript number can't hold:
 *
 * - A whole number beyond `Number.MAX_SAFE_INTEGER` becomes a `bigint`.
 * - In an object whose `d` is `"decimal"` or `"na_decimal"`, each number inside its `v` becomes a {@link JsonNumber}. The
 *   `d` must come first, as it does in a data frame.
 *
 * @throws SyntaxError if `text` isn't JSON.
 */
export function parseJson(text: string): JsonValue {
  const value = JSON.parse(text) as JsonValue
  return NEEDS_EXACT.test(text) ? parseExact(text) : value
}

// JSON.parse has accepted the text, so this checks no syntax.
function parseExact(text: string): JsonValue {
  const token = /[^\s,:]/g
  const number = /[-+\d.eE]+/y
  let at = 0

  function next(): string {
    token.lastIndex = at
    at = (token.exec(text)?.index ?? text.length) + 1
    return text.charAt(at - 1)
  }

  function string(): string {
    const start = at - 1
    let end = text.indexOf('"', at)
    while (isEscaped(text, end)) end = text.indexOf('"', end + 1)
    at = end + 1
    return JSON.parse(text.slice(start, at)) as string
  }

  function value(first: string, decimals: boolean): JsonValue {
    switch (first) {
      case '"':
        return string()
      case '[': {
        const items: JsonValue[] = []
        for (let item = next(); item !== ']'; item = next()) items.push(value(item, decimals))
        return items
      }
      case '{': {
        const entries: [string, JsonValue][] = []
        let tagged = false
        for (let key = next(); key !== '}'; key = next()) {
          const name = string()
          const member = value(next(), decimals || (tagged && name === 'v'))
          if (name === 'd') tagged = typeof member === 'string' && DECIMAL_TAG.test(member)
          entries.push([name, member])
        }
        // Unlike an assignment, this keeps a property named __proto__.
        return Object.fromEntries(entries)
      }
      case 't':
        at += 3
        return true
      case 'f':
        at += 4
        return false
      case 'n':
        at += 3
        return null
      default: {
        number.lastIndex = at - 1
        const digits = number.exec(text)?.[0] ?? ''
        at = number.lastIndex
        if (decimals) return new JsonNumber(digits)
        const nearest = Number(digits)
        return Number.isSafeInteger(nearest) || /[.eE]/.test(digits) ? nearest : BigInt(digits)
      }
    }
  }

  return value(next(), false)
}

function isEscaped(text: string, quote: number): boolean {
  let start = quote
  while (text.charAt(start - 1) === '\\') start--
  return (quote - start) % 2 === 1
}

/**
 * Writes JSON as `JSON.stringify` does, and also writes the digits of each `bigint` and {@link JsonNumber}, and the sign
 * of a negative zero.
 *
 * @throws TypeError if a value has no JSON form, such as `NaN` or a `Date`.
 */
export function stringifyJson(value: JsonValue): string {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError(`JSON has no number ${value}.`)
  if (Object.is(value, -0)) return '-0'
  if (typeof value !== 'object' || value === null) {
    const text = JSON.stringify(value) as string | undefined
    if (text === undefined) throw new TypeError(`JSON has no ${typeof value}.`)
    return text
  }

  if (value instanceof JsonNumber) return value.text
  if (isArray(value)) return `[${value.map(stringifyJson).join(',')}]`

  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError('Expected a plain object.')
  const members = Object.entries(value).filter((entry): entry is [string, JsonValue] => entry[1] !== undefined)
  return `{${members.map(([name, member]) => `${JSON.stringify(name)}:${stringifyJson(member)}`).join(',')}}`
}

// Array.isArray doesn't narrow a readonly array.
function isArray(value: object): value is readonly JsonValue[] {
  return Array.isArray(value)
}
