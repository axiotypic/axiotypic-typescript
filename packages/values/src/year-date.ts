import { isCalendarDate, pad } from './calendar-date.ts'

/**
 * Reads the JSON of a `YearDate`, the .NET type for a date of which only the year may be known.
 *
 * @returns A date such as `2020-05-17`, a year such as `2020`, or an empty string if neither is known. `undefined` if the
 * JSON isn't valid. As text, these sort as they do in .NET: an empty value first, and a year before the dates in it.
 */
export function readYearDate(json: unknown): string | undefined {
  // Older versions wrote an empty value as the number 1, so the year 1 is the text 0001.
  if (json === 1) return ''
  if (typeof json === 'number') return Number.isInteger(json) && json > 1 && json <= 9999 ? pad(json, 4) : undefined
  return json === '' || isYear(json) || isCalendarDate(json) ? json : undefined
}

/**
 * Gets the JSON of a date, a year or an empty string, as .NET writes it.
 *
 * @throws RangeError - The text is none of these.
 */
export function writeYearDate(date: string): string | number {
  if (date !== '' && !isYear(date) && !isCalendarDate(date)) {
    throw new RangeError('Expected a date in the form yyyy-MM-dd, a year of four digits or an empty string.')
  }
  return isYear(date) && date !== '0001' ? Number(date) : date
}

function isYear(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}$/.test(value) && value !== '0000'
}
