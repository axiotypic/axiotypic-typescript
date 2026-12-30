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

// This package keeps the digits in the JSON, and .NET rounds them to the type.
const NOT_ROUNDED_HERE = new Set([
  'numbers that a float32 rounds',
  'numbers that a float16 rounds',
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
