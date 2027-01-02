import * as fc from 'fast-check'
import { describe, expect, expectTypeOf, test } from 'vitest'
import {
  createLabelLookup,
  DataFrameFormatError,
  getColumn,
  MAX_LENGTH,
  parseDataFrame,
  parseJson,
  readDataFrame,
  readSeries,
  stringifyDataFrame,
  stringifyJson,
  writeDataFrame,
  writeSeries,
  type DataFrame,
  type DataType,
  type Series,
} from '../src/index.ts'

const frame: DataFrame = {
  name: 'scores',
  columns: [
    { name: 'measure', type: 'uint64', values: [18_446_744_073_709_551_615n, 7n] },
    { name: 'score', type: 'na_float64', values: [1.5, null] },
    {
      name: 'stage',
      type: 'string',
      values: ['emerging', 'achieved'],
      categories: { values: ['emerging', 'achieved'], ordered: true },
      labels: new Map([
        ['emerging', 'Emerging'],
        ['achieved', 'Achieved'],
      ]),
    },
    { name: 'price', type: 'decimal', values: ['12.50', '0.1'] },
  ],
}

// A frame with one value, read from what JSON.parse gives.
const readParsed = (type: DataType, value: string): readonly unknown[] | undefined =>
  readDataFrame(JSON.parse(`{"col":[{"vec":{"d":"${type}","l":1,"v":[${value}]}}]}`)).columns[0]?.values

describe('a data frame', () => {
  test('is the same after it is written and read', () => {
    expect(parseDataFrame(stringifyDataFrame(frame))).toEqual(frame)
  })

  test('is the same inside a larger document', () => {
    const document = stringifyJson({ id: 9_007_199_254_740_993n, result: writeDataFrame(frame) })
    const { id, result } = parseJson(document) as { id: bigint; result: unknown }
    expect(id).toBe(9_007_199_254_740_993n)
    expect(readDataFrame(result)).toEqual(frame)
  })

  test('is refused if JSON.parse may have changed a number', () => {
    expect(readParsed('uint64', '9007199254740991')).toEqual([9_007_199_254_740_991n])
    expect(() => readParsed('uint64', '9007199254740993')).toThrow(DataFrameFormatError)
    expect(readParsed('decimal', '12.50')).toEqual(['12.5'])
    expect(readParsed('decimal', '0.000000123456789012345')).toEqual(['0.000000123456789012345'])
    expect(() => readParsed('decimal', '0.1234567890123456')).toThrow(DataFrameFormatError)
  })

  test('says where a value is wrong, without the value', () => {
    const wrong = '{"col":[{"vec":{"d":"int8","l":2,"v":[1,2]}},{"vec":{"d":"int8","l":2,"v":[1,300]}}]}'
    expect(() => parseDataFrame(wrong)).toThrow(new DataFrameFormatError('Column 1, value 1: expected a valid int8.'))
  })
})

describe('getColumn', () => {
  test('gives the column with its type', () => {
    const scores = getColumn(frame, 'score', 'na_float64')
    expectTypeOf(scores.values).toEqualTypeOf<readonly (number | null)[]>()
    expect(scores.values).toEqual([1.5, null])
  })

  test('refuses a name or a type that the frame does not have', () => {
    expect(() => getColumn(frame, 'other', 'string')).toThrow(
      new DataFrameFormatError('Data frame: there is no column with that name.'),
    )
    expect(() => getColumn(frame, 'score', 'float64')).toThrow(
      new DataFrameFormatError('Column 1: expected the type float64, not na_float64.'),
    )
  })
})

describe('createLabelLookup', () => {
  test('finds the label of a value with other digits', () => {
    const json = '{"lbl":{"d":"decimal","l":1,"v":{"Half":0.50}},"vec":{"d":"decimal","l":2,"v":[0.5,0.25]}}'
    const series = readSeries(parseJson(json)) as Series<'decimal'>
    expect(series.values.map(createLabelLookup(series))).toEqual(['Half', undefined])
    // The digits themselves stay as they were.
    expect([...(series.labels ?? [])]).toEqual([['0.50', 'Half']])
  })

  test('finds the label of the same time with another offset', () => {
    const labels = new Map([['2024-02-29T09:30:00+01:00', 'Start']])
    const getLabel = createLabelLookup({ type: 'datetimeoffset', values: [], labels })
    expect(getLabel('2024-02-29T08:30:00+00:00')).toBe('Start')
    expect(getLabel('2024-02-29T09:30:00+00:00')).toBeUndefined()
  })

  test('distinguishes dates even when the time is omitted', () => {
    const labels = new Map([['2024-02-29', 'Start']])
    const getLabel = createLabelLookup({ type: 'datetime', values: [], labels })
    expect(getLabel('2024-02-28T24:00')).toBe('Start')
    expect(getLabel('2024-03-01')).toBeUndefined()
  })

  test('compares values in a plain series as it would after reading the series', () => {
    const times = new Map([['2024-02-29T09:30:00.100+01:00', 'Start']])
    const timeLabel = createLabelLookup({ type: 'datetimeoffset', values: [], labels: times })
    expect(timeLabel('2024-02-29T08:30:00.1Z')).toBe('Start')
    expect(timeLabel('2024-02-29T08:30:00.1000001Z')).toBeUndefined()
    const decimals = new Map([
      ['5e-1', 'Half'],
      ['-0.0', 'Zero'],
    ])
    const decimalLabel = createLabelLookup({ type: 'decimal', values: [], labels: decimals })
    expect(decimalLabel('0.50')).toBe('Half')
    expect(decimalLabel('0')).toBe('Zero')
    const missing = new Map([[null, 'Missing']])
    expect(createLabelLookup({ type: 'na_float32', values: [], labels: missing })(NaN)).toBe('Missing')
  })

  test('finds the label of a missing value, and none in a series without labels', () => {
    expect(createLabelLookup({ type: 'na_int32', values: [], labels: new Map([[null, 'Unknown']]) })(null)).toBe(
      'Unknown',
    )
    expect(createLabelLookup({ type: 'na_int32', values: [] })(null)).toBeUndefined()
  })

  test('rounds a float16 as IEEE 754 says', async () => {
    const { f16round } = Math as unknown as { readonly f16round: (value: number) => number }
    // Two bits more than a float16 keeps, which gives every kind of tie. At 65520, the type ends.
    const numbers = fc
      .tuple(fc.integer({ min: -8191, max: 8191 }), fc.integer({ min: -26, max: 3 }))
      .map(([digits, exponent]) => digits * 2 ** exponent)
      .filter((value) => Math.abs(value) < 65_520)
    await fc.assert(
      fc.property(numbers, (value) => {
        const getLabel = createLabelLookup({ type: 'float16', values: [], labels: new Map([[value, 'here']]) })
        const rounded = f16round(value)
        expect(getLabel(rounded)).toBe('here')
        expect(getLabel(rounded + Math.max(Math.abs(rounded) / 512, 2 ** -24))).toBeUndefined()
      }),
      { numRuns: 2000 },
    )
  })
})

test('a check of the type narrows a series', () => {
  for (const column of frame.columns) {
    if (column.type === 'uint64') expectTypeOf(column.values).toEqualTypeOf<readonly bigint[]>()
    if (column.type === 'na_bool') expectTypeOf(column.values).toEqualTypeOf<readonly (boolean | null)[]>()
  }
})

describe('writing', () => {
  test('checks an empty category list before omitting it', () => {
    const categories = { values: [], ordered: false }
    expect(() => writeSeries({ type: 'int32', values: [1], categories })).toThrow(DataFrameFormatError)
    expect(writeSeries({ type: 'na_int32', values: [null], categories })).toEqual({
      vec: { d: 'na_int32', l: 1, v: [null] },
    })
  })

  test.each<[string, Series]>([
    ['a value outside the type', { type: 'uint8', values: [256] }],
    ['a fraction in a whole-number type', { type: 'int32', values: [1.5] }],
    ['text that is not a decimal', { type: 'decimal', values: ['1,50'] }],
    ['text that is not a date', { type: 'date', values: ['2023-02-29'] }],
    ['a time without the offset that its type needs', { type: 'datetimeoffset', values: ['2024-02-29T09:30:00'] }],
    ['half of a surrogate pair', { type: 'string', values: ['\uD800'] }],
    ['a value outside the categories', { type: 'int32', values: [2], categories: { values: [1], ordered: false } }],
    ['a repeated label', { type: 'int32', values: [], labels: new Map([[1, 'One'], [2, 'One']]) }], // prettier-ignore
    ['a missing value in a type without them', { type: 'int32', values: [null as unknown as number] }],
    ['a type that does not exist', { type: 'toString' as 'int32', values: [] }],
  ])('refuses %s', (_, series) => {
    expect(() => writeSeries(series)).toThrow(DataFrameFormatError)
  })

  test('refuses an array with an empty slot', () => {
    // `map` and `some` skip an empty slot, so nothing would check it.
    const sparse = [1]
    sparse[2] = 3
    const categories = { values: sparse, ordered: false }
    expect(() => writeSeries({ type: 'int32', values: sparse })).toThrow('there is nothing at index 1')
    expect(() => writeSeries({ type: 'na_int32', values: sparse })).toThrow('there is nothing at index 1')
    expect(() => writeSeries({ type: 'int32', values: [1], categories })).toThrow('there is nothing at index 1')
    expect(() => readSeries({ vec: { d: 'int32', l: 3, v: sparse } })).toThrow('there is nothing at index 1')

    const columns: Series[] = []
    columns[1] = { type: 'int32', values: [] }
    expect(() => writeDataFrame({ columns })).toThrow('Data frame, columns: there is nothing at index 0')
    expect(() => readDataFrame({ col: columns })).toThrow('Data frame, columns: there is nothing at index 0')
  })

  test('refuses columns of different lengths', () => {
    const columns: Series[] = [
      { type: 'int32', values: [1] },
      { type: 'int32', values: [] },
    ]
    expect(() => writeDataFrame({ columns })).toThrow('the columns have different lengths')
  })

  test('takes as many values as .NET does, and no more', () => {
    const values = Array.from({ length: MAX_LENGTH }, () => 1)
    expect(() => writeSeries({ type: 'uint8', values })).not.toThrow()
    expect(() => writeSeries({ type: 'uint8', values: [...values, 1] })).toThrow('there can be at most 1048576')
  })
})

const whole = (bits: number, signed: boolean): fc.Arbitrary<number> =>
  signed
    ? fc.integer({ min: -(2 ** (bits - 1)), max: 2 ** (bits - 1) - 2 })
    : fc.integer({ min: 0, max: 2 ** bits - 2 })
const time = fc.date({
  min: new Date('0001-01-01T00:00:00Z'),
  max: new Date('9999-12-31T00:00:00Z'),
  noInvalidDate: true,
})
const text = fc.string({ unit: 'binary' }).filter((value) => value.isWellFormed())

const VALUES: Record<string, fc.Arbitrary<unknown>> = {
  float64: fc.double({ noNaN: true }),
  float32: fc.float({ noNaN: true }),
  float16: fc.integer({ min: -2048, max: 2048 }).map((n) => n / 8),
  int64: fc.bigInt({ min: -(2n ** 63n), max: 2n ** 63n - 2n }),
  uint64: fc.bigInt({ min: 0n, max: 2n ** 64n - 2n }),
  int32: whole(32, true),
  uint32: whole(32, false),
  int16: whole(16, true),
  uint16: whole(16, false),
  int8: whole(8, true),
  uint8: whole(8, false),
  decimal: fc
    .tuple(fc.bigInt({ min: 1n, max: 2n ** 96n - 1n }), fc.integer({ min: 0, max: 28 }), fc.boolean())
    .map(([digits, scale, negative]) => {
      const padded = digits.toString().padStart(scale + 1, '0')
      const point = padded.length - scale
      return `${negative ? '-' : ''}${padded.slice(0, point)}${scale > 0 ? `.${padded.slice(point)}` : ''}`
    }),
  datetime64: time.map((date) => date.getTime()),
  datetime: time.map((date) => date.toISOString().replace(/\.?0*Z$/, 'Z')),
  datetimeoffset: time.map((date) => date.toISOString().replace(/\.?0*Z$/, '-05:30')),
  date: time.map((date) => date.toISOString().slice(0, 10)),
  bool: fc.boolean(),
  char: fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }).filter((c) => c.length === 1 && c.isWellFormed()),
  string: text,
}

const anySeries = fc
  .tuple(fc.constantFrom(...Object.keys(VALUES)), fc.boolean())
  .chain(([base, missing]) =>
    fc.record({
      name: text,
      type: fc.constant((missing ? `na_${base}` : base) as DataType),
      values: fc.array(missing ? fc.option(VALUES[base] ?? fc.constant(null)) : (VALUES[base] ?? fc.constant(null))),
    }),
  )
  .map((series) => series as Series)

test('a series of any type is the same after it is written and read', async () => {
  await fc.assert(
    fc.property(anySeries, (series) => {
      expect(parseDataFrame(stringifyDataFrame({ columns: [series] })).columns).toEqual([series])
    }),
    { numRuns: 2000 },
  )
})
