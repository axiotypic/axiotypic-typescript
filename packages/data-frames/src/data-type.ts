import { JsonNumber, type JsonValue } from './json.ts'

/** The JavaScript value that holds one value of each type. The name of a type is its tag in the JSON. */
export interface DataTypeValues {
  float64: number
  /** The number as the JSON writes it, which can have more digits than a `float32` keeps. */
  float32: number
  /** The number as the JSON writes it, which can have more digits than a `float16` keeps. */
  float16: number
  int64: bigint
  uint64: bigint
  int32: number
  uint32: number
  int16: number
  uint16: number
  int8: number
  uint8: number
  /** Digits, such as `12.50`. Trailing zeros are kept. */
  decimal: string
  /** Milliseconds since the start of 1970 in UTC, as `Date` counts them. */
  datetime64: number
  /** An ISO 8601 date and time, such as `2024-02-29T09:30:00Z`. It can end in an offset, in `Z` or in neither. */
  datetime: string
  /** An ISO 8601 date and time, such as `2024-02-29T09:30:00+01:00`. */
  datetimeoffset: string
  /** `yyyy-MM-dd` */
  date: string
  bool: boolean
  /** One UTF-16 code unit. */
  char: string
  string: string
}

/** The type of a series. A type that starts with `na_` can hold missing values. */
export type DataType = keyof DataTypeValues | `na_${keyof DataTypeValues}`

/** The JavaScript value that holds one value of the type `D`. A missing value is `null`. */
export type ValueOf<D extends DataType> = D extends keyof DataTypeValues
  ? DataTypeValues[D]
  : D extends `na_${infer Base extends keyof DataTypeValues}`
    ? DataTypeValues[Base] | null
    : never

/** Any value of a series. */
export type Value = ValueOf<DataType>

/** Reads and writes the values of one type. */
export interface Codec {
  /** Gets the value that `json` holds, or `undefined` if the type has no such value. */
  read(json: unknown): Value | undefined
  /** Gets the JSON of a value. {@link Codec.read} then says whether it is valid. */
  write(value: Value): JsonValue
  /** Gets a key that is the same for the values that .NET takes to be equal, such as the decimals `1.0` and `1.00`. */
  key(value: Value): unknown
}

interface BaseCodec extends Codec {
  /** A missing number can be written as `"NaN"`, `"NA"` or `"NULL"`, as well as `null`. */
  readonly namesMissing?: boolean
  /** The number that .NET uses to mark a missing value, so that it can't be a value itself. */
  readonly reserved?: number | bigint
}

const itself = <T>(value: T): T => value

const FLOAT_NAMES: ReadonlyMap<string, number> = new Map([
  ['nan', Number.NaN],
  ['na', Number.NaN],
  ['infinity', Number.POSITIVE_INFINITY],
  ['-infinity', Number.NEGATIVE_INFINITY],
])

// `limit` is the smallest number that rounds to infinity: half a unit beyond the largest that the type holds. `round` gives
// what the type keeps of a number, because .NET compares only that.
function float(limit: number, round: (value: number) => number): BaseCodec {
  return {
    namesMissing: true,
    read(json) {
      if (typeof json === 'string') return FLOAT_NAMES.get(json.toLowerCase())
      const value = typeof json === 'bigint' ? Number(json) : json
      return typeof value === 'number' && Math.abs(value) < limit ? value : undefined
    },
    write: (value) => (Number.isFinite(value) ? value : String(value)),
    key: (value) => round(value as number),
  }
}

// Math.f16round does this, but only in browsers from 2025 on.
function roundToFloat16(value: number): number {
  if (!Number.isFinite(value)) return value
  let unit = 2 ** -24
  while (Math.abs(value) >= unit * 2048) unit *= 2
  const units = Math.abs(value) / unit
  const whole = Math.floor(units)
  const isUp = units - whole > 0.5 || (units - whole === 0.5 && whole % 2 === 1)
  return Math.sign(value) * (isUp ? whole + 1 : whole) * unit
}

function integer(minimum: number, maximum: number): BaseCodec {
  return {
    namesMissing: true,
    reserved: maximum,
    read: (json) =>
      Number.isSafeInteger(json) && (json as number) >= minimum && (json as number) <= maximum
        ? (json as number) + 0 // -0 becomes 0
        : undefined,
    write: itself,
    key: itself,
  }
}

function bigInteger(minimum: bigint, maximum: bigint): BaseCodec {
  return {
    namesMissing: true,
    reserved: maximum,
    read(json) {
      // A number beyond the safe integers was rounded when it was parsed, so its value is unknown.
      const value =
        json instanceof JsonNumber ? readWhole(json.text) : Number.isSafeInteger(json) ? BigInt(json as number) : json
      return typeof value === 'bigint' && value >= minimum && value <= maximum ? value : undefined
    },
    write: itself,
    key: itself,
  }
}

const MAX_COEFFICIENT = 2n ** 96n - 1n
const MAX_SCALE = 28
// Far more digits than a decimal keeps. Without a limit, hostile text could take minutes.
const MAX_DECIMAL_LENGTH = 1000

const decimal: Codec = {
  read(json) {
    if (json instanceof JsonNumber) return normalizeDecimal(json.text)
    // JSON.parse has already made the number a double, which keeps any 15 digits but not always more.
    if (typeof json !== 'number' || !Number.isFinite(json)) return undefined
    const text = String(json)
    return text.replace(/e.*/, '').replaceAll(/\D/g, '').replace(/^0+/, '').length > 15
      ? undefined
      : normalizeDecimal(text)
  },
  write(value) {
    try {
      return new JsonNumber(value as string)
    } catch {
      return value
    }
  },
  key: (value) => ((value as string).includes('.') ? (value as string).replace(/\.?0+$/, '') : value),
}

// Applies the exponent, and drops trailing zeros only where the number would not fit without that.
function normalizeDecimal(text: string): string | undefined {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE](.+))?$/.exec(text)
  if (!match || text.length > MAX_DECIMAL_LENGTH) return undefined
  const [, , whole = '', fraction = '', exponent = '0'] = match
  let sign = match[1] ?? ''
  let coefficient = BigInt(whole + fraction)
  let scale = fraction.length - Number(exponent)

  if (coefficient === 0n) {
    sign = ''
    scale = Math.min(Math.max(scale, 0), MAX_SCALE)
  } else if (scale < 0) {
    if (scale < -MAX_SCALE) return undefined
    coefficient *= 10n ** BigInt(-scale)
    scale = 0
  }

  while (scale > MAX_SCALE || coefficient > MAX_COEFFICIENT) {
    if (scale === 0 || coefficient % 10n !== 0n) return undefined
    coefficient /= 10n
    scale--
  }

  const digits = coefficient.toString().padStart(scale + 1, '0')
  const point = digits.length - scale
  return `${sign}${digits.slice(0, point)}${scale > 0 ? `.${digits.slice(point)}` : ''}`
}

// Gets the exact value of a number such as `9007199254740993.0` or `1e18`, if it is whole.
function readWhole(text: string): bigint | undefined {
  const [, digits] = /^(-?\d+)(?:\.0*)?$/.exec(normalizeDecimal(text) ?? '') ?? []
  return digits === undefined ? undefined : BigInt(digits)
}

// From the start of year 1 to the end of year 9999, in milliseconds since the start of 1970.
const MIN_TIME = -62_135_596_800_000
const MAX_TIME = 253_402_300_799_999

const DATE_TIME = /^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d)(?::(\d\d)(?:\.(\d{1,16}))?)?(Z|[+-]\d\d:\d\d)?)?$/

// Gives equal dates and times one form, the one that .NET writes: with seconds, and with a fraction of up to seven
// digits only where it isn't zero.
function normalizeDateTime(text: string): { readonly local: string; readonly offset: string } | undefined {
  const [, date, clock = '00:00', seconds = '00', digits = '', offset = ''] = DATE_TIME.exec(text) ?? []
  if (date === undefined || !isDay(date)) return undefined
  const time = `${clock}:${seconds}`
  if (time.slice(3, 5) > '59' || seconds > '59' || (time > '23:59:59' && time !== '24:00:00')) return undefined
  if (offset.length > 1 && (offset.slice(1) > '14:00' || offset.slice(4) > '59')) return undefined

  const fraction = digits.slice(0, 7).replace(/0+$/, '')
  let local = `${date}T${time}`
  if (time === '24:00:00') {
    const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString()
    if (fraction !== '' || next.length !== 24) return undefined
    local = next.slice(0, 19)
  }

  // The offset can move the time in UTC out of the years that .NET has, even if the local time is within them.
  const utc = Date.parse(local + (offset || 'Z'))
  return utc >= MIN_TIME && utc <= MAX_TIME ? { local: local + (fraction && `.${fraction}`), offset } : undefined
}

// The time in UTC, to the 100 nanoseconds that .NET keeps.
function instant(value: Value): string {
  const [, whole = '', fraction = '', offset = ''] = /^(.{19})(\.\d+)?(.*)$/.exec(String(value)) ?? []
  return `${Date.parse(whole + (offset || 'Z'))}${fraction}`
}

const dateTime: Codec = {
  read(json) {
    const time = typeof json === 'string' ? normalizeDateTime(json) : undefined
    return time && time.local + time.offset
  },
  write: itself,
  key: instant,
}

const dateTimeOffset: Codec = {
  read(json) {
    const time = typeof json === 'string' ? normalizeDateTime(json) : undefined
    // .NET takes a time without an offset to be in the zone of whoever reads it, so its value isn't known here.
    return time && time.offset !== '' ? time.local + time.offset.replace('Z', '+00:00') : undefined
  },
  write: itself,
  key: instant,
}

function isDay(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`)
  // Date.parse accepts 31 February in some browsers and moves it into March.
  return !Number.isNaN(time) && text > '0001' && new Date(time).toISOString().startsWith(text)
}

function textWhere(isValid: (json: string) => boolean): Codec {
  return { read: (json) => (typeof json === 'string' && isValid(json) ? json : undefined), write: itself, key: itself }
}

const CODECS: Record<keyof DataTypeValues, BaseCodec> = {
  float64: float(Number.POSITIVE_INFINITY, itself),
  float32: float(2 ** 128 - 2 ** 103, Math.fround),
  float16: float(65_520, roundToFloat16),
  int64: bigInteger(-(2n ** 63n), 2n ** 63n - 1n),
  uint64: bigInteger(0n, 2n ** 64n - 1n),
  int32: integer(-(2 ** 31), 2 ** 31 - 1),
  uint32: integer(0, 2 ** 32 - 1),
  int16: integer(-(2 ** 15), 2 ** 15 - 1),
  uint16: integer(0, 2 ** 16 - 1),
  int8: integer(-128, 127),
  uint8: integer(0, 255),
  decimal,
  datetime64: integer(MIN_TIME, MAX_TIME),
  datetime: dateTime,
  datetimeoffset: dateTimeOffset,
  date: textWhere((json) => /^\d{4}-\d\d-\d\d$/.test(json) && isDay(json)),
  bool: { read: (json) => (typeof json === 'boolean' ? json : undefined), write: itself, key: itself },
  char: textWhere((json) => json.length === 1 && json.isWellFormed()),
  string: textWhere((json) => json.isWellFormed()),
}

const MISSING_NAMES: ReadonlySet<string> = new Set(['nan', 'na', 'null'])

/** Gets the codec for a type, or `undefined` if `type` isn't the name of one. */
export function codecFor(type: string): Codec | undefined {
  const base = type.replace(/^na_/, '')
  if (!isBaseType(base)) return undefined
  const codec = CODECS[base]
  if (base === type) return codec
  return {
    read(json) {
      if (json === null) return null
      if (codec.namesMissing && typeof json === 'string' && MISSING_NAMES.has(json.toLowerCase())) return null
      const value = codec.read(json)
      return value === codec.reserved ? undefined : value
    },
    write: (value) => (value === null || Number.isNaN(value) ? null : codec.write(value)),
    key: (value) => (value === null ? null : codec.key(value)),
  }
}

function isBaseType(name: string): name is keyof DataTypeValues {
  return Object.hasOwn(CODECS, name)
}
