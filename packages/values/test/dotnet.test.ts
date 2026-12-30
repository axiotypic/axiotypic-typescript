// Checks that this package gives the results that eng/test-data/record-values.cs recorded from .NET.
import { describe, expect, test } from 'vitest'
import data from '../../../test-data/recorded/values.json' with { type: 'json' }
import {
  addDays,
  addMonths,
  compareDecimals,
  getAgeInMonths,
  getDateIn,
  getDaysBetween,
  parseDecimal,
  readAge,
  readYearDate,
  writeAge,
  writeYearDate,
} from '../src/index.ts'

// .NET refuses the input where the data has no result.
function attempt(get: () => string): string | null {
  try {
    return get()
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

describe('an age', () => {
  test.each(data.ages)('reads $json as $months months', ({ json, months, writes }) => {
    expect(readAge(json) ?? null).toBe(months)
    if (months !== null) expect(writeAge(months)).toBe(writes)
  })
})

describe('a date or year', () => {
  // .NET also reads other ways to write a date, but never writes them.
  const REFUSED_HERE = new Set([
    '"2020-5-17"',
    '"2020-05-17 "',
    '"17 May 2020"',
    '"05/17/2020"',
    '"2020/05/17"',
    '"2020-05-17T01:00:00+05:00"',
    '"2020-05-17T24:00"',
    '"2020-05-17T10:00:00Z"',
  ])
  // JSON.parse gives the same number for these as for 2020.
  const ACCEPTED_HERE = new Set(['2020.0', '2.02e3'])

  test.each(data.yearDates)('reads $json', ({ json, text, writes }) => {
    const value = readYearDate(JSON.parse(json))
    if (REFUSED_HERE.has(json)) expect([value, text]).toEqual([undefined, '2020-05-17'])
    else if (ACCEPTED_HERE.has(json)) expect([value, text]).toEqual(['2020', null])
    else {
      expect(value ?? null).toBe(text)
      if (value !== undefined) expect(JSON.stringify(writeYearDate(value))).toBe(writes)
    }
  })
})

// These have hundreds of cases each, so each test compares them all at once.
test('adds days', () => {
  expect(data.addDays.map(({ date, days }) => ({ date, days, result: attempt(() => addDays(date, days)) }))).toEqual(
    data.addDays,
  )
})

test('adds months', () => {
  expect(
    data.addMonths.map(({ date, months }) => ({ date, months, result: attempt(() => addMonths(date, months)) })),
  ).toEqual(data.addMonths)
})

test('counts the days and the complete months between two dates', () => {
  expect(
    data.between.map(({ from, to }) => ({
      from,
      to,
      days: getDaysBetween(from, to),
      months: getAgeInMonths(from, to),
    })),
  ).toEqual(data.between)
})

test('gets the date in a time zone', () => {
  expect(data.zones.map(({ zone, time }) => ({ zone, time, date: getDateIn(zone, new Date(time)) }))).toEqual(
    data.zones,
  )
})

test('reads decimals', () => {
  expect(data.decimals.map(({ text }) => ({ text, result: parseDecimal(text) }))).toEqual(data.decimals)
})

test('compares decimals', () => {
  expect(data.comparisons.map(({ left, right }) => ({ left, right, result: compareDecimals(left, right) }))).toEqual(
    data.comparisons,
  )
})
