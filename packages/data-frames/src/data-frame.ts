import { codecFor, type Codec, type DataType, type Value, type ValueOf } from './data-type.ts'
import { parseJson, stringifyJson, type JsonValue } from './json.ts'

/** The values that a categorical series can take. */
export interface Categories<D extends DataType = DataType> {
  /** The categories, each once. If they are ordered, they go from the lowest to the highest. */
  readonly values: readonly ValueOf<D>[]
  readonly ordered: boolean
}

/**
 * One column of a data frame. `Series<'int32'>` holds one type. `Series` holds any, and a check of `type` narrows it.
 */
export type Series<D extends DataType = DataType> = {
  readonly [T in D]: {
    readonly name?: string | undefined
    readonly type: T
    /** The values. A missing value is `null`, and only a type that starts with `na_` can hold one. */
    readonly values: readonly ValueOf<T>[]
    readonly categories?: Categories<T> | undefined
    /**
     * The label of each value that has one. No two values share a label. To find the label of a value, use
     * {@link createLabelLookup}.
     */
    readonly labels?: ReadonlyMap<ValueOf<T>, string> | undefined
  }
}[D]

/** A table of named columns. */
export interface DataFrame {
  readonly name?: string | undefined
  readonly columns: readonly Series[]
}

/** The JSON or the data frame breaks a rule of the format. The message says where, and never quotes a value. */
export class DataFrameFormatError extends Error {
  override readonly name = 'DataFrameFormatError'
}

/** The most values that a series, a set of categories or a set of labels can hold. */
export const MAX_LENGTH = 1_048_576

/**
 * Reads a data frame from JSON text.
 *
 * @throws SyntaxError if `text` isn't JSON.
 * @throws DataFrameFormatError if the JSON isn't a data frame.
 */
export function parseDataFrame(text: string): DataFrame {
  return readDataFrame(parseJson(text))
}

/**
 * Writes a data frame as JSON text.
 *
 * @throws DataFrameFormatError if the frame breaks a rule of the format, such as a value that its type can't hold.
 */
export function stringifyDataFrame(frame: DataFrame): string {
  return stringifyJson(writeDataFrame(frame))
}

/**
 * Reads a data frame that is part of a larger JSON document. Parse that document with {@link parseJson}: `JSON.parse`
 * rounds large whole numbers and long decimals, and this refuses a number that it may have rounded.
 *
 * @throws DataFrameFormatError if `json` isn't a data frame.
 */
export function readDataFrame(json: unknown): DataFrame {
  const where = 'Data frame'
  const { name, col = [] } = readObject(json, ['name', 'col'], where)
  const columns = readArray(col, `${where}, columns`).map((column, i) => readColumn(column, `Column ${i}`))
  checkColumns(columns, where)
  return { ...readName(name, where), columns }
}

/**
 * Gets the JSON of a data frame, to put in a larger document. Write that document with {@link stringifyJson}, because
 * `JSON.stringify` can't write a `bigint` or a decimal.
 *
 * @throws DataFrameFormatError if the frame breaks a rule of the format.
 */
export function writeDataFrame(frame: DataFrame): JsonValue {
  const where = 'Data frame'
  readName(frame.name, where)
  readArray(frame.columns, `${where}, columns`)
  checkColumns(frame.columns, where)
  return { name: frame.name, col: frame.columns.map((column, i) => writeColumn(column, `Column ${i}`)) }
}

/**
 * Reads one series that isn't in a data frame. See {@link readDataFrame}.
 *
 * @throws DataFrameFormatError if `json` isn't a series.
 */
export function readSeries(json: unknown): Series {
  return readColumn(json, 'Series')
}

/**
 * Gets the JSON of one series that isn't in a data frame. See {@link writeDataFrame}.
 *
 * @throws DataFrameFormatError if the series breaks a rule of the format.
 */
export function writeSeries(series: Series): JsonValue {
  return writeColumn(series, 'Series')
}

/**
 * Gets the first column with a name.
 *
 * @throws DataFrameFormatError if there is no such column, or if it has another type.
 */
export function getColumn<D extends DataType>(frame: DataFrame, name: string, type: D): Series<D> {
  const i = frame.columns.findIndex((candidate) => candidate.name === name)
  const column = frame.columns[i]
  if (!column) fail('Data frame', 'there is no column with that name')
  if (column.type !== type) fail(`Column ${i}`, `expected the type ${type}, not ${column.type}`)
  return column as Series<D>
}

/**
 * Gets a function that finds the label of a value, or gives `undefined` if the value has none.
 *
 * `labels.get` finds only the same text or digits. This compares values as .NET does, so the label of the decimal `0.50`
 * is also that of `0.5`.
 */
export function createLabelLookup<D extends DataType>(series: Series<D>): (value: ValueOf<D>) => string | undefined {
  const codec = codecFor(series.type)
  if (!codec) fail('Series', 'the type is not supported')
  if (!series.labels?.size) return () => undefined
  const { key } = codec
  if (!key) {
    const labels = new Map(series.labels)
    return (value) => labels.get(value)
  }
  // A caller can build a series by hand. Apply the same normalization as a round trip through JSON.
  const lookupKey = (value: Value) => {
    const normalized = codec.read(codec.write(value))
    return normalized === undefined ? undefined : key(normalized)
  }
  const labels = new Map<unknown, string>()
  for (const [value, label] of series.labels) {
    const id = lookupKey(value)
    if (id !== undefined) labels.set(id, label)
  }
  return (value) => labels.get(lookupKey(value))
}

function readColumn(json: unknown, where: string): Series {
  const { name, cat, lbl, vec } = readObject(json, ['name', 'cat', 'lbl', 'vec'], where)
  const { type, values } = readVector(vec, ['d', 'l', 'v'], where)
  const categories = cat === undefined || cat === null ? undefined : readCategories(cat, type, values, where)
  const labels = lbl === undefined || lbl === null ? undefined : readLabels(lbl, type, `${where}, labels`)

  // The codec of `type` read every value, which the compiler can't follow.
  return {
    ...readName(name, where),
    type,
    values,
    ...(categories?.values.length && { categories }),
    ...(labels?.size && { labels }),
  } as Series
}

function checkColumns(columns: readonly Series[], where: string): void {
  const length = columns[0]?.values.length
  if (columns.some((column) => column.values.length !== length)) fail(where, 'the columns have different lengths')
}

function readCategories(json: unknown, type: DataType, items: readonly Value[], column: string): Categories {
  const where = `${column}, categories`
  const { codec, values, ord = false } = readVector(json, ['d', 'l', 'ord', 'v'], where, type)
  if (typeof ord !== 'boolean') fail(where, '"ord" must be true or false')
  if (ord && values.some(isMissing)) fail(where, 'an ordered set has no place for a missing value')
  const key = codec.key ?? ((value: Value) => value)
  const keys = new Set<unknown>()
  for (const value of values) keys.add(key(value))
  if (keys.size !== values.length) fail(where, 'a category is repeated')
  const other = items.findIndex((value) => !isMissing(value) && !keys.has(key(value)))
  if (other !== -1) fail(`${column}, value ${other}`, "it isn't one of the categories")
  return { values, ordered: ord }
}

function readLabels(json: unknown, type: DataType, where: string): ReadonlyMap<Value, string> {
  const { d, l, v } = readObject(json, ['d', 'l', 'v'], where)
  const { codec } = readType(d, where, type)
  if (v === undefined ? l !== 0 : Object.keys(json as object).indexOf('v') !== 2)
    fail(where, '"d" and "l" must come before "v"')
  if (typeof l === 'number') checkLength(l, where)
  const items = v === undefined ? {} : readObject(v, undefined, where)
  const names = Object.keys(items)
  if (l !== names.length) fail(where, '"l" must be the number of labels, and none can be repeated')

  const labels = new Map<Value, string>()
  const keys = codec.key && new Set<unknown>()
  for (const label of names) {
    if (!label.isWellFormed()) fail(where, 'a label has half of a surrogate pair')
    const value = readValue(items[label], type, codec, where)
    if (codec.key) keys?.add(codec.key(value))
    labels.set(value, label)
  }
  if ((keys ?? labels).size !== names.length) fail(where, 'a value is repeated')
  return labels
}

interface Vector {
  readonly type: DataType
  readonly codec: Codec
  readonly values: readonly Value[]
  readonly ord?: unknown
}

function readVector(json: unknown, names: readonly string[], where: string, expected?: DataType): Vector {
  const { d, l, ord, v } = readObject(json, names, where)
  const { type, codec } = readType(d, where, expected)
  // .NET reads the values as they arrive, so it needs their type first.
  const order = Object.keys(json as object)
  if (order.indexOf('v') < order.indexOf('d')) fail(where, '"d" must come before "v"')
  const items = readArray(v, `${where}, values`)
  if (l !== undefined && l !== items.length) fail(where, '"l" must be the number of values')
  checkLength(items.length, where)
  return { type, codec, ord, values: items.map((item, i) => readValue(item, type, codec, `${where}, value ${i}`)) }
}

function readType(
  json: unknown,
  where: string,
  expected?: DataType,
): { readonly type: DataType; readonly codec: Codec } {
  if (typeof json !== 'string') fail(where, '"d" must name a type')
  const type = json.toLowerCase() as DataType
  const codec = codecFor(type)
  if (!codec) fail(where, 'the type is not supported')
  if (expected !== undefined && type !== expected)
    fail(where, `expected the type of the series, ${expected}, not ${type}`)
  return { type, codec }
}

function readValue(json: unknown, type: DataType, codec: Codec, where: string): Value {
  const value = codec.read(json)
  if (value === undefined) fail(where, `expected a valid ${type}`)
  return value
}

function readName(json: unknown, where: string): { readonly name?: string } {
  if (json === undefined || json === null) return {}
  if (typeof json !== 'string' || !json.isWellFormed()) fail(where, '"name" must be text')
  return { name: json }
}

function readObject(json: unknown, names: readonly string[] | undefined, where: string): Record<string, unknown> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) fail(where, 'expected an object')
  if (names && Object.keys(json).some((name) => !names.includes(name))) {
    fail(where, `expected no properties but ${names.join(', ')}`)
  }
  return json as Record<string, unknown>
}

function readArray(json: unknown, where: string): readonly unknown[] {
  if (!Array.isArray(json)) fail(where, 'expected an array')
  // An empty slot reads as undefined, but `map` and `some` would skip it.
  const empty = json.findIndex((item) => item === undefined)
  if (empty !== -1) fail(where, `there is nothing at index ${empty}`)
  return json
}

function checkLength(length: number, where: string): void {
  if (length > MAX_LENGTH) fail(where, `there can be at most ${MAX_LENGTH}`)
}

function isMissing(value: Value): boolean {
  return value === null || Number.isNaN(value)
}

function writeColumn(series: Series, where: string): JsonValue {
  const { name, type: d, categories, labels } = series
  const codec = codecFor(d)
  if (!codec) fail(where, 'the type is not supported')
  const vector = (values: readonly Value[]): JsonValue[] => values.map((value) => codec.write(value))
  const lbl = labels && Object.fromEntries([...labels].map(([value, label]) => [label, codec.write(value)]))
  const json = {
    name,
    cat: categories
      ? { d, l: categories.values.length, ord: categories.ordered || undefined, v: vector(categories.values) }
      : undefined,
    lbl: labels?.size ? { d, l: labels.size, v: lbl } : undefined,
    vec: { d, l: series.values.length, v: vector(series.values) },
  }

  // What this can read, .NET can read. That checks the series once, by the same rules in both directions.
  readColumn(json, where)
  // An empty set allows only missing values. Omit it once the check has passed.
  if (json.cat?.l === 0) json.cat = undefined
  return json
}

function fail(where: string, problem: string): never {
  throw new DataFrameFormatError(`${where}: ${problem}.`)
}
