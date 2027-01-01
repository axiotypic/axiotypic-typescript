import * as fc from 'fast-check'
import { describe, expect, expectTypeOf, test } from 'vitest'
import { parseJson, readSeries } from '../../data-frames/src/index.ts'
import {
  addDays,
  addMonths,
  compareDecimals,
  getAgeInMonths,
  getDateIn,
  getDaysBetween,
  isCalendarDate,
  parseDecimal,
  readAge,
  readYearDate,
  writeAge,
  writeYearDate,
} from '../src/index.ts'

const FIRST = '0001-01-01'
const LAST_DAY = 3_652_058
const dates = fc.integer({ min: 0, max: LAST_DAY }).map((days) => addDays(FIRST, days))

// Each text is one that JSON allows as a number.
const numbers = fc
  .record({
    sign: fc.constantFrom('', '-'),
    whole: fc.oneof(fc.bigInt({ min: 0n, max: 2n ** 97n }), fc.bigInt({ min: 0n, max: 99n })).map(String),
    fraction: fc.oneof(fc.constant(''), fc.stringMatching(/^[0-9]{1,30}$/), fc.stringMatching(/^[0-9]{1,3}0{0,40}$/)),
    exponent: fc.oneof(
      fc.constant(''),
      fc.integer({ min: -40, max: 40 }).map((power) => `e${power}`),
    ),
  })
  .map(({ sign, whole, fraction, exponent }) => sign + whole + (fraction && `.${fraction}`) + exponent)

// The value that a column of the data frame package holds, or undefined where that package refuses the text.
function readColumn(type: 'date' | 'decimal', json: string): unknown {
  try {
    return readSeries(parseJson(`{"vec":{"d":"${type}","l":1,"v":[${json}]}}`)).values[0]
  } catch {
    return undefined
  }
}

describe('dates', () => {
  test.each(['2026-12-30', '2024-02-29', FIRST, '9999-12-31'])('accepts %s', (date) => {
    expect(isCalendarDate(date)).toBe(true)
  })

  test.each([
    '2023-02-29',
    '2026-02-31',
    '2026-04-31',
    '2026-13-01',
    '2026-00-01',
    '2026-01-00',
    '0000-01-01',
    '2026-1-1',
    '+02026-01-01',
    '2026-01-01\n',
    '2026-01-01T00:00:00Z',
    '',
    20260101,
    null,
    undefined,
    new Date(0),
  ])('refuses %j', (value) => {
    expect(isCalendarDate(value)).toBe(false)
  })

  test('follows the calendar through every day of 400 years', () => {
    let date = '1800-01-01'
    for (let time = Date.UTC(1800, 0, 1); time < Date.UTC(2200, 0, 1); time += 86_400_000) {
      if (date !== new Date(time).toISOString().slice(0, 10) || !isCalendarDate(date)) expect.fail(date)
      date = addDays(date, 1)
    }
    expect(date).toBe('2200-01-01')
  })

  test('counts back the days that it adds', async () => {
    await fc.assert(
      fc.property(dates, dates, (from, to) => {
        expect(addDays(from, getDaysBetween(from, to))).toBe(to)
      }),
    )
  })

  test('takes the dates that a column of a data frame takes', async () => {
    const texts = fc.oneof(dates, fc.stringMatching(/^[0-2]\d{3}-[01]\d-[0-3]\d$/))
    await fc.assert(
      fc.property(texts, (text) => {
        expect(isCalendarDate(text)).toBe(readColumn('date', JSON.stringify(text)) !== undefined)
      }),
    )
  })

  test.each([0.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])('refuses to add %d', (count) => {
    expect(() => addDays('2026-01-01', count)).toThrow('Expected a whole number of days.')
    expect(() => addMonths('2026-01-01', count)).toThrow('Expected a whole number of months.')
  })

  test.each([Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER])(
    'refuses a result outside the calendar: %d',
    (count) => {
      expect(() => addDays('2026-01-01', count)).toThrow('The date is outside the years 1 to 9999.')
      expect(() => addMonths('2026-01-01', count)).toThrow('The date is outside the years 1 to 9999.')
    },
  )

  test('leaves text that is not a date as text in TypeScript', () => {
    const text = '2026-02-31' as string | undefined
    if (isCalendarDate(text)) expect.fail()
    expectTypeOf(text).toEqualTypeOf<string | undefined>()
  })

  test('gives the first and last day of the calendar, and no day beyond', () => {
    const first = Date.UTC(2001, 0, 1) - 730_485 * 86_400_000
    const end = Date.UTC(9999, 11, 31) + 86_400_000
    expect(getDateIn('UTC', new Date(first))).toBe('0001-01-01')
    expect(getDateIn('UTC', new Date(end - 1))).toBe('9999-12-31')
    expect(getDateIn('Asia/Tokyo', new Date(first - 1))).toBe('0001-01-01')
    expect(getDateIn('America/New_York', new Date(end))).toBe('9999-12-31')

    const outside = [
      ['UTC', first - 1],
      ['UTC', first - 366 * 86_400_000],
      ['America/New_York', first],
      ['UTC', end],
      ['Asia/Tokyo', end - 1],
      ['UTC', -8.64e15],
      ['UTC', 8.64e15],
      ['UTC', Number.NaN],
    ] as const
    for (const [zone, time] of outside) {
      expect(() => getDateIn(zone, new Date(time))).toThrow('The date is outside the years 1 to 9999.')
    }
  })

  test('uses the time and zone of each call', () => {
    const before = new Date('2026-03-29T22:59:59Z')
    const after = new Date('2026-03-29T23:00:00Z')
    expect(getDateIn('Europe/London', before)).toBe('2026-03-29')
    expect(getDateIn('Europe/London', after)).toBe('2026-03-30')
    expect(getDateIn('UTC', after)).toBe('2026-03-29')
    expect(getDateIn('Europe/London', after)).toBe('2026-03-30')
  })

  test.each([undefined, null, 0, '2026-01-01'])('refuses a time that is not a Date: %j', (time: unknown) => {
    expect(() => getDateIn('UTC', time as Date)).toThrow(RangeError)
  })

  test.each([undefined, null, '', 'Europe', 'Europe/London '])('refuses the time zone %j', (zone) => {
    expect(() => getDateIn(zone as string, new Date(0))).toThrow('Expected the name of a known time zone.')
  })

  test('requires the name of the zone as text', () => {
    // @ts-expect-error A JavaScript caller can pass a list of names.
    expect(() => getDateIn(['UTC'], new Date(0))).toThrow(RangeError)
  })
})

describe('ages', () => {
  test('counts a birthday in February in a year that lacks the day', () => {
    expect(getAgeInMonths('2024-02-29', '2025-02-27')).toBe(11)
    expect(getAgeInMonths('2024-02-29', '2025-02-28')).toBe(12)
    // The months count from 28 February 2027, as they do in .NET.
    expect(getAgeInMonths('2024-02-29', '2028-02-27')).toBe(47)
    expect(getAgeInMonths('2024-02-29', '2028-02-28')).toBe(48)
  })

  test('is 0 until a whole month before the date of birth', () => {
    expect(getAgeInMonths('2026-12-30', '2026-12-30')).toBe(0)
    expect(getAgeInMonths('2026-12-30', '2026-12-29')).toBe(0)
    expect(getAgeInMonths('2026-12-30', '2026-12-01')).toBe(0)
    expect(getAgeInMonths('2026-12-30', '2026-11-30')).toBe(-1)
  })

  test('never falls as time passes', async () => {
    await fc.assert(
      fc.property(dates, fc.integer({ min: -2000, max: 2000 }), (birthDate, days) => {
        const at = getDaysBetween(FIRST, birthDate) + days
        fc.pre(at >= 0 && at < LAST_DAY)
        const on = addDays(birthDate, days)
        expect(getAgeInMonths(birthDate, addDays(on, 1))).toBeGreaterThanOrEqual(getAgeInMonths(birthDate, on))
      }),
    )
  })

  test('reads back every age that it writes', async () => {
    await fc.assert(
      fc.property(fc.integer(), (months) => {
        expect(readAge(writeAge(months))).toBe(months)
      }),
    )
  })

  test.each([27, null, undefined, ['2:3']])('refuses the JSON %j', (json) => {
    expect(readAge(json)).toBeUndefined()
  })

  test.each([0.5, Number.NaN, 2 ** 31, -(2 ** 31) - 1])('refuses to write %d months', (months) => {
    expect(() => writeAge(months)).toThrow(RangeError)
  })
})

describe('dates of which only the year may be known', () => {
  test('sorts as text in the order of .NET', () => {
    const sorted = ['', '0001', '2019-12-31', '2020', '2020-01-01', '2020-01-02', '2021']
    expect(sorted.toReversed().toSorted()).toEqual(sorted)
  })

  test.each(['0000', '20', '2020-02-30', ' ', '2020\n'])('refuses to write %j', (date) => {
    expect(() => writeYearDate(date)).toThrow(RangeError)
  })

  test.each([Number.NaN, 1.5, 10_000, 2020n, undefined])('refuses the value %s', (json) => {
    expect(readYearDate(json)).toBeUndefined()
  })
})

describe('decimals', () => {
  test('requires text, even if converting a value to text would give digits', () => {
    const values: unknown[] = [undefined, null, 1, ['1'], new Uint8Array([1])]
    for (const value of values) {
      expect(parseDecimal(value as string)).toBeUndefined()
      expect(() => compareDecimals(value as string, '1')).toThrow(RangeError)
    }
  })

  test.each([
    '',
    ' 1',
    '1 ',
    '.',
    '-.',
    '.e1',
    '1.2.3',
    '1,5',
    '--1',
    '1e',
    '1e1.5',
    'NaN',
    'Infinity',
    '0x10',
    '\u0661',
    '79228162514264337593543950336',
    '-79228162514264337593543950336',
    '1e29',
    '1e-29',
    '0.12345678901234567890123456789',
    `1e${'9'.repeat(500)}`,
    `1e-${'9'.repeat(500)}`,
    // .NET reads this as 1, but no text this long comes from it.
    `${'0'.repeat(1000)}1`,
  ])('refuses %s', (text) => {
    expect(parseDecimal(text)).toBeUndefined()
    expect(() => compareDecimals(text, '1')).toThrow('Expected two decimals.')
    expect(() => compareDecimals('1', text)).toThrow('Expected two decimals.')
  })

  test('drops zeros only where the number would not fit with them', () => {
    expect(parseDecimal('1.50')).toBe('1.50')
    expect(parseDecimal(`1.5${'0'.repeat(40)}`)).toBe(`1.5${'0'.repeat(27)}`)
    expect(parseDecimal('79228162514264337593543950335.0')).toBe('79228162514264337593543950335')
    expect(parseDecimal('-0.00')).toBe('0.00')
    expect(parseDecimal(`0e-${'9'.repeat(500)}`)).toBe(`0.${'0'.repeat(28)}`)
  })

  // The data frame package has the same rules, which the cases shared with .NET cover.
  test('takes and gives the decimals that a column of a data frame does', async () => {
    await fc.assert(
      fc.property(numbers, (text) => {
        expect(parseDecimal(text)).toBe(readColumn('decimal', text))
      }),
      { numRuns: 1000 },
    )
  })

  test('sorts by value', () => {
    expect(['10', '9', '-1', '1.50', '-1.5', '0'].toSorted(compareDecimals)).toEqual([
      '-1.5',
      '-1',
      '0',
      '1.50',
      '9',
      '10',
    ])
  })

  test('gives text that Intl formats without rounding it to a double', () => {
    const value = parseDecimal('9007199254740993.10') ?? expect.fail()
    expectTypeOf(value).toEqualTypeOf<`${number}`>()
    const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 })
    expect(format.format(value)).toBe('9,007,199,254,740,993.10')
  })
})

test('keeps the data out of every error', () => {
  const calls = [
    () => addDays('secret', 1),
    () => addMonths('secret', 1),
    () => getDaysBetween('2026-01-01', 'secret'),
    () => getAgeInMonths('secret', '2026-01-01'),
    () => getAgeInMonths('2026-01-01', 'secret'),
    () => getDateIn('secret', new Date(0)),
    () => writeYearDate('secret'),
    () => compareDecimals('secret', '1'),
  ]
  for (const call of calls) {
    expect(call).toThrow(RangeError)
    expect(call).not.toThrow(/secret/)
  }
})
