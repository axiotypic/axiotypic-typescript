// From the start of year 1 to the start of the last day of year 9999, in milliseconds since the start of 1970.
const MIN_TIME = -62_135_596_800_000
const MAX_TIME = 253_402_214_400_000
const DAY = 86_400_000

/**
 * Whether a value is a day of the Gregorian calendar in the form `yyyy-MM-dd`, from `0001-01-01` to `9999-12-31`.
 *
 * The type is narrower than `string`, so that TypeScript still takes a value that isn't a date to be possible text.
 */
export function isCalendarDate(value: unknown): value is `${number}-${number}-${number}` {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false
  const [year, month, day] = split(value)
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= getDaysInMonth(year, month)
}

/**
 * Gets the date that is a number of days after another, or before it if the number is negative.
 *
 * @throws RangeError - The date isn't valid, the number isn't whole, or the result is outside the years 1 to 9999.
 */
export function addDays(date: string, days: number): string {
  requireWhole(days, 'days')
  const time = toTime(date) + days * DAY
  if (time < MIN_TIME || time > MAX_TIME) throw outOfRange()
  return new Date(time).toISOString().slice(0, 10)
}

/**
 * Gets the same day of the month a number of months later, or earlier if the number is negative. In a month that is too
 * short, that is its last day, so one month after `2026-01-31` is `2026-02-28`.
 *
 * @throws RangeError - The date isn't valid, the number isn't whole, or the result is outside the years 1 to 9999.
 */
export function addMonths(date: string, months: number): string {
  requireDate(date)
  requireWhole(months, 'months')
  const [year, month, day] = split(date)
  const total = year * 12 + month - 1 + months
  const newYear = Math.floor(total / 12)
  const newMonth = total - newYear * 12 + 1
  if (newYear < 1 || newYear > 9999) throw outOfRange()
  return [pad(newYear, 4), pad(newMonth, 2), pad(Math.min(day, getDaysInMonth(newYear, newMonth)), 2)].join('-')
}

/**
 * Counts the days from one date to another. The number is negative if `to` is the earlier.
 *
 * @throws RangeError - One of the dates isn't valid.
 */
export function getDaysBetween(from: string, to: string): number {
  return (toTime(to) - toTime(from)) / DAY
}

/**
 * Counts the complete months of an age.
 *
 * It counts the years first and then the months, as `Period.Between` in NodaTime does. An anniversary that a month is too
 * short for falls on its last day. After a birthday that moves from 29 to 28 February, the months count from day 28. So
 * someone born on `2024-02-29` is four on `2028-02-28`, a day before the birthday.
 *
 * Before the date of birth, the number is 0 until a whole month before, and then negative. To find a date of birth in the
 * future, compare the two dates.
 *
 * @param birthDate - The date of birth.
 * @param on - The date to give the age on.
 * @throws RangeError - One of the dates isn't valid.
 */
export function getAgeInMonths(birthDate: string, on: string): number {
  requireDate(birthDate)
  requireDate(on)
  const [birthYear] = split(birthDate)
  const [year, month] = split(on)
  const years = countComplete(birthDate, on, year - birthYear, 12)
  const birthday = addMonths(birthDate, years * 12)
  const [birthdayYear, birthdayMonth] = split(birthday)
  return years * 12 + countComplete(birthday, on, (year - birthdayYear) * 12 + month - birthdayMonth, 1)
}

/**
 * Gets the date in a time zone at a moment, such as today's date for a person there.
 *
 * @param timeZone - The name of the zone, such as `Europe/London` or `UTC`.
 * @param time - The moment. For today's date, pass `new Date()`.
 * @throws RangeError - The zone or time isn't valid, or the date there is outside the years 1 to 9999.
 */
export function getDateIn(timeZone: string, time: Date): string {
  const format = getFormat(timeZone)
  let instant: number
  try {
    // A Date from another window passes this check too.
    instant = Date.prototype.getTime.call(time)
  } catch {
    throw new RangeError('Expected a Date.')
  }
  if (Number.isNaN(instant)) throw outOfRange()
  const parts = format.formatToParts(instant)
  const read = (type: string): string => parts.find((part) => part.type === type)?.value ?? ''
  const date = [read('year').padStart(4, '0'), read('month').padStart(2, '0'), read('day').padStart(2, '0')].join('-')
  // The year before year 1 is 1 BC, so only the era tells them apart.
  if (read('era').startsWith('B') || !isCalendarDate(date)) throw outOfRange()
  return date
}

// `count` spans of `length` months reach the month of `to`, so only the last of them can be incomplete.
function countComplete(from: string, to: string, count: number, length: number): number {
  // Dates as text sort in the order of the days.
  const end = addMonths(from, count * length)
  if (to >= from) return end > to ? count - 1 : count
  return end < to ? count + 1 : count
}

// Reuse the formatter across a series of dates in one zone.
let lastFormat: { timeZone: string; format: Intl.DateTimeFormat } | undefined

function getFormat(timeZone: string): Intl.DateTimeFormat {
  const message = 'Expected the name of a known time zone.'
  // Intl takes undefined to mean the zone of the device.
  if (typeof timeZone !== 'string') throw new RangeError(message)
  if (lastFormat?.timeZone === timeZone) return lastFormat.format
  try {
    const format = new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', {
      timeZone,
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    })
    lastFormat = { timeZone, format }
    return format
  } catch {
    // The error of the browser quotes the name.
    throw new RangeError(message)
  }
}

function getDaysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

function split(date: string): readonly [year: number, month: number, day: number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8))]
}

function toTime(date: string): number {
  requireDate(date)
  return Date.parse(`${date}T00:00:00Z`)
}

/** Writes a number with zeros in front. */
export function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

function requireDate(date: string): void {
  if (!isCalendarDate(date)) throw new RangeError('Expected a date in the form yyyy-MM-dd.')
}

function requireWhole(value: number, unit: string): void {
  if (!Number.isSafeInteger(value)) throw new RangeError(`Expected a whole number of ${unit}.`)
}

function outOfRange(): RangeError {
  return new RangeError('The date is outside the years 1 to 9999.')
}
