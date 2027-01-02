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

// JSON.parse keeps the last of two properties with one name, rounds a number that is almost whole, and gives the same
// number for 1.0 and 1e0 as for 1.
const ACCEPTED_HERE = new Set([
  'a repeated type',
  'repeated values',
  'a repeated name',
  'repeated columns',
  'int32: 1e-999999999',
  'int64: 1e-999999999',
  'int32: 1.00000000000000001',
  ...['a length', 'a number of categories', 'a number of labels'].flatMap((length) => [
    `${length} with a fraction`,
    `${length} with an exponent`,
  ]),
])

// JSON.parse rounds the second category to a number that Math.fround then rounds to the first.
const REJECTED_HERE = new Set(['float32 categories that are equal only if they are rounded twice'])

// This package keeps the digits in the JSON, and .NET rounds them to the type.
const NOT_ROUNDED_HERE = new Set([
  'numbers that a float32 rounds',
  'numbers that a float16 rounds',
  'numbers in the middle of two float32 values',
  'numbers in the middle of two float16 values',
  'a number just above the middle of two float32 values',
  'a number just above the middle of two float16 values',
  'float32 values that round to a category',
  'float16 values that round to a category',
  'a na_float16 value that rounds to a category',
])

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
    if (REJECTED_HERE.has(name)) expect(() => roundTrip(c.json)).toThrow(DataFrameFormatError)
    else if (NOT_ROUNDED_HERE.has(name)) expect(roundTrip(c.json)).toBe(JSON.stringify(JSON.parse(c.json)))
    else expect(roundTrip(c.json)).toBe(normalize(c.writes ?? c.json))
  })

  test.each(all.filter((c) => c.rejected === true).map((c) => [c.name, c] as const))('rejects %s', (name, c) => {
    if (ACCEPTED_HERE.has(name)) expect(() => roundTrip(c.json)).not.toThrow()
    else expect(() => roundTrip(c.json)).toThrow(DataFrameFormatError)
  })
})

test('the lists of differences name real cases', () => {
  const names = new Set([...cases.series, ...cases.frames].map(({ name }) => name))
  expect([...ACCEPTED_HERE, ...REJECTED_HERE, ...NOT_ROUNDED_HERE].filter((name) => !names.has(name))).toEqual([])
})

// Each case builds and parses just over a million entries, including distinct names for the labels.
test.each(cases.limits)('the limit: $name', { timeout: 30_000 }, ({ json, item, count, rejected }) => {
  const items = Array.from({ length: count }, (_, i) => item.replaceAll('#', String(i))).join(',')
  const read = (): unknown => readSeries(parseJson(json.replaceAll('$', () => items)))
  if (rejected === true) expect(read).toThrow(DataFrameFormatError)
  else expect(read).not.toThrow()
})

test.each([
  ['records-analysis-frame', frame, frameRoundTrip],
  ['records-analysis-numeric-edge-cases', numericEdgeCases, frameRoundTrip],
  ['records-analysis-ordinal', ordinal, frameRoundTrip],
  ['na-decimal', naDecimal, seriesRoundTrip],
])('writes %s back unchanged', (_, json, roundTrip) => {
  expect(roundTrip(json)).toBe(json.trimEnd())
})
