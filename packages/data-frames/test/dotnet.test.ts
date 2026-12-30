// Checks that this package reads and writes what .NET does, with data that axiotypic-dotnet checks too.
import { describe, expect, test } from 'vitest'
import cases from '../../../test-data/axiotypic-dotnet/json-cases.json' with { type: 'json' }
import naDecimal from '../../../test-data/axiotypic-dotnet/na-decimal.json?raw'
import frame from '../../../test-data/axiotypic-dotnet/records-analysis-frame.json?raw'
import numericEdgeCases from '../../../test-data/axiotypic-dotnet/records-analysis-numeric-edge-cases.json?raw'
import ordinal from '../../../test-data/axiotypic-dotnet/records-analysis-ordinal.json?raw'
import {
  DataFrameFormatError,
  parseDataFrame,
  parseJson,
  readSeries,
  stringifyDataFrame,
  stringifyJson,
  writeSeries,
} from '../src/index.ts'

interface Case {
  readonly name: string
  readonly json: string
  readonly writes?: string
  readonly rejected?: boolean
}

const seriesRoundTrip = (json: string): string => stringifyJson(writeSeries(readSeries(parseJson(json))))
const frameRoundTrip = (json: string): string => stringifyDataFrame(parseDataFrame(json))

// JSON.parse keeps the last of two properties with one name, and rounds a number that is almost whole.
const ACCEPTED_HERE = new Set([
  'a repeated type',
  'repeated values',
  'a repeated name',
  'repeated columns',
  'int32: 1e-999999999',
  'int64: 1e-999999999',
  'int32: 1.00000000000000001',
])

// .NET gives these results too, but the shared cases don't have them.
const vector = (type: string, value: string): string => `{"vec":{"d":"${type}","l":1,"v":[${value}]}}`
const withCategories = (type: string, categories: readonly string[], value: string): string =>
  `{"cat":{"d":"${type}","l":${categories.length},"v":[${categories.join(',')}]},"vec":{"d":"${type}","l":1,"v":[${value}]}}`

describe('a value that the shared cases do not have', () => {
  test.each([
    ['int64', '9007199254740993.0', '9007199254740993'],
    ['int64', '9.007199254740993e15', '9007199254740993'],
    ['int64', '90071992547409930e-1', '9007199254740993'],
    ['int64', '-9223372036854775808.0', '-9223372036854775808'],
    ['na_int64', '1e18', '1000000000000000000'],
    ['uint64', '1.8446744073709551615e19', '18446744073709551615'],
    ['datetime', '"0001-01-01T00:00:00Z"', '"0001-01-01T00:00:00Z"'],
    ['datetimeoffset', '"0001-01-01T01:00:00+01:00"', '"0001-01-01T01:00:00+01:00"'],
    ['datetimeoffset', '"9999-12-31T22:59:59.9999999-01:00"', '"9999-12-31T22:59:59.9999999-01:00"'],
  ])('accepts the %s %s', (type, value, writes) => {
    expect(seriesRoundTrip(vector(type, value))).toBe(vector(type, writes))
  })

  test.each([
    ['int64', '9007199254740993.5'],
    ['int64', '9.223372036854775808e18'],
    ['int64', '1e400'],
    ['int64', '1e99999999999'],
    ['na_int64', '9223372036854775807.0'],
    ['uint64', '18446744073709551616.0'],
    ['datetime', '"0001-01-01T00:00:00+01:00"'],
    ['datetimeoffset', '"0001-01-01T00:59:59.9999999+01:00"'],
    ['datetimeoffset', '"9999-12-31T23:00:00-01:00"'],
  ])('refuses the %s %s', (type, value) => {
    expect(() => seriesRoundTrip(vector(type, value))).toThrow(DataFrameFormatError)
  })

  test.each([
    ['float32', '16777216', '16777217'],
    ['float32', '0.1', '0.10000000149011612'],
    ['float16', '2048', '2049'],
    ['float16', '0', '1e-9'],
    ['na_float16', '5.960464477539063e-8', '4e-8'],
  ])('takes the %s %s to be equal to %s', (type, one, other) => {
    expect(() => seriesRoundTrip(withCategories(type, [one, other], one))).toThrow('a category is repeated')
    expect(seriesRoundTrip(withCategories(type, [one], other))).toBe(normalize(withCategories(type, [one], other)))
  })
})

// This package keeps the digits in the JSON, and .NET rounds them to the type.
const NOT_ROUNDED_HERE = new Set(['numbers that a float32 rounds', 'numbers that a float16 rounds'])

// .NET escapes more characters, and writes 1E+21 where JavaScript writes 1e+21.
function normalize(json: string): string {
  return json.replaceAll(/"(?:[^"\\]|\\.)*"|-?\d[\d.]*[eE][+-]?\d+/g, (token) =>
    token.startsWith('"') ? JSON.stringify(JSON.parse(token)) : String(Number(token)),
  )
}

describe.each([
  ['series', cases.series as readonly Case[], seriesRoundTrip],
  ['frame', cases.frames as readonly Case[], frameRoundTrip],
])('%s', (_, all, roundTrip) => {
  test.each(all.filter((c) => c.rejected !== true).map((c) => [c.name, c] as const))('accepts %s', (name, c) => {
    const expected = NOT_ROUNDED_HERE.has(name) ? c.json : (c.writes ?? c.json)
    expect(roundTrip(c.json)).toBe(normalize(expected))
  })

  test.each(all.filter((c) => c.rejected === true).map((c) => [c.name, c] as const))('rejects %s', (name, c) => {
    if (ACCEPTED_HERE.has(name)) expect(() => roundTrip(c.json)).not.toThrow()
    else expect(() => roundTrip(c.json)).toThrow(DataFrameFormatError)
  })
})

test.each([
  ['records-analysis-frame', frame, frameRoundTrip],
  ['records-analysis-numeric-edge-cases', numericEdgeCases, frameRoundTrip],
  ['records-analysis-ordinal', ordinal, frameRoundTrip],
  ['na-decimal', naDecimal, seriesRoundTrip],
])('writes %s back unchanged', (_, json, roundTrip) => {
  expect(roundTrip(json)).toBe(json.trimEnd())
})
