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
const INT64_TAG = /^(?:na_)?u?int64$/i

// Text without any of these holds nothing that JSON.parse would change: 16 digits in a row that make a whole number,
// a decimal tag, or an escape that could hide a tag.
const NEEDS_EXACT = /(?:^|[[,:\s])-?\d{16,}\s*(?:$|[,\]}])|"(?:na_)?decimal"|\\u00/i

// A large whole number can also have a fraction or an exponent. That matters only beside a tag for 64-bit whole numbers.
const HAS_INT64 = /"(?:na_)?u?int64"/i
const MAY_BE_LARGE = /\d{16}\.|\d[eE]/

/**
 * Parses JSON as `JSON.parse` does, except for numbers that a JavaScript number can't hold:
 *
 * - A whole number beyond `Number.MAX_SAFE_INTEGER` becomes a `bigint`.
 * - In an object whose `d` is `"decimal"` or `"na_decimal"`, each number inside its `v` becomes a {@link JsonNumber}. The
 *   `d` must come first, as it does in a data frame.
 * - In the same way, where `d` is a type of 64-bit whole number, a number beyond `Number.MAX_SAFE_INTEGER` that has a
 *   fraction or an exponent becomes a {@link JsonNumber}.
 *
 * @throws SyntaxError if `text` isn't JSON. The message never contains the text.
 */
export function parseJson(text: string): JsonValue {
  const value = parseNative(text)
  return NEEDS_EXACT.test(text) || (HAS_INT64.test(text) && MAY_BE_LARGE.test(text)) ? parseExact(text) : value
}

function parseNative(text: string): JsonValue {
  try {
    return JSON.parse(text) as JsonValue
  } catch {
    // The message of the original error can quote the text, so this doesn't keep it as the cause.
    throw new SyntaxError('Expected valid JSON.')
  }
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

  // `tag` is the kind of type whose values this is among, if they need more than a JavaScript number.
  function value(first: string, tag?: 'decimal' | 'int64'): JsonValue {
    switch (first) {
      case '"':
        return string()
      case '[': {
        const items: JsonValue[] = []
        for (let item = next(); item !== ']'; item = next()) items.push(value(item, tag))
        return items
      }
      case '{': {
        const entries: [string, JsonValue][] = []
        let own: typeof tag
        for (let key = next(); key !== '}'; key = next()) {
          const name = string()
          const member = value(next(), tag ?? (name === 'v' ? own : undefined))
          if (name === 'd') own = getTag(member)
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
        if (tag === 'decimal') return new JsonNumber(digits)
        const nearest = Number(digits)
        if (!/[.eE]/.test(digits)) return Number.isSafeInteger(nearest) ? nearest : BigInt(digits)
        return tag === 'int64' && Math.abs(nearest) > Number.MAX_SAFE_INTEGER ? new JsonNumber(digits) : nearest
      }
    }
  }

  return value(next())
}

function getTag(type: JsonValue): 'decimal' | 'int64' | undefined {
  if (typeof type !== 'string') return undefined
  return DECIMAL_TAG.test(type) ? 'decimal' : INT64_TAG.test(type) ? 'int64' : undefined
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
 * @throws TypeError if a value has no JSON form, such as `NaN`, a `Date` or an empty slot of an array.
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
  // Unlike `map`, this visits an empty slot.
  if (isArray(value)) return `[${Array.from(value, stringifyJson).join(',')}]`

  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError('Expected a plain object.')
  const members = Object.entries(value).filter((entry): entry is [string, JsonValue] => entry[1] !== undefined)
  return `{${members.map(([name, member]) => `${JSON.stringify(name)}:${stringifyJson(member)}`).join(',')}}`
}

// Array.isArray doesn't narrow a readonly array.
function isArray(value: object): value is readonly JsonValue[] {
  return Array.isArray(value)
}
