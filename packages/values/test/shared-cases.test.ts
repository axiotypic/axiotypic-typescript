// Checks the ages and the dates or years that the libraries in every language share.
import { describe, expect, test } from 'vitest'
import cases from '../../../test-data/axiotypic-dotnet/values-cases.json' with { type: 'json' }
import { readAge, readYearDate, writeAge, writeYearDate } from '../src/index.ts'

interface Case {
  readonly name: string
  readonly json: string
  readonly writes?: string
  readonly rejected?: boolean
}

interface TextCase {
  readonly name: string
  readonly text: string
  readonly writes?: string
  readonly rejected?: boolean
}

describe('an age', () => {
  test.each(cases.ageInMonths as readonly Case[])('$name', ({ json, writes = json, rejected }) => {
    const months = readAge(JSON.parse(json))
    if (rejected === true) expect(months).toBeUndefined()
    else expect(months === undefined ? undefined : writeAge(months)).toBe(JSON.parse(writes))
  })

  // The text of an age hides the sign of a zero.
  test('has no negative zero', () => {
    expect(readAge('-0:-0')).toBe(0)
  })
})

// .NET also reads other ways to write a date, but never writes them.
const REFUSED_HERE = new Set([
  'month with one digit',
  'spaces around',
  'date with slashes',
  'month before the day',
  'date with the name of a month',
  'date and time in UTC',
  'date and time that is the day before in UTC',
  'date and time that is the day after in UTC',
  'end of a day',
  'time that rounds to the next day',
  '1024 characters with white space',
])

// JSON.parse gives the same number for these as for 2020.
const ACCEPTED_HERE = new Set(['year and a fraction of zero', 'year with an exponent'])

describe('a date or year', () => {
  test('the lists of differences name real cases', () => {
    const accepted = new Map((cases.yearDate as readonly Case[]).map(({ name, rejected }) => [name, rejected !== true]))
    expect([...REFUSED_HERE].filter((name) => accepted.get(name) !== true)).toEqual([])
    expect([...ACCEPTED_HERE].filter((name) => accepted.get(name) !== false)).toEqual([])
  })

  test.each(cases.yearDate as readonly Case[])('$name', ({ name, json, writes = json, rejected }) => {
    const value = readYearDate(JSON.parse(json))
    if (ACCEPTED_HERE.has(name)) expect([value, rejected]).toEqual(['2020', true])
    else if (rejected === true || REFUSED_HERE.has(name)) expect(value).toBeUndefined()
    else expect(value === undefined ? undefined : writeYearDate(value)).toBe(JSON.parse(writes))
  })

  // The value that this package gives is the text form in .NET.
  test.each(cases.yearDateText as readonly TextCase[])('as text: $name', ({ name, text, writes = text, rejected }) => {
    expect(readYearDate(text)).toBe(rejected === true || REFUSED_HERE.has(name) ? undefined : writes)
  })
})
