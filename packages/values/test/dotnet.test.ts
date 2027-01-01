// Checks that this package gives the results that eng/test-data/record-values.cs recorded from .NET. The shared cases have
// what an age or a date or year can look like.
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
  writeAge,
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
