# @axiotypic/values

Reads, writes and calculates with dates, ages and decimals in the forms that
[Axiotypic.Values](https://github.com/axiotypic/axiotypic-dotnet), the .NET library, uses in JSON. Every value is a plain
string or number, so it can go straight into JSON, a `Map` or a data frame. The package has no dependencies.

```ts
import { getAgeInMonths, getDateIn, writeAge } from '@axiotypic/values'

const date = getDateIn('Europe/London', new Date('2026-12-30T12:00:00Z')) // 2026-12-30
const months = getAgeInMonths('2024-09-17', date) // 27
const json = writeAge(months) // 2:3
```

## Dates

A date is text in the form `yyyy-MM-dd`, from `0001-01-01` to `9999-12-31`. It has no time and no time zone. Dates as text
sort in the order of the days, so compare them with `<` and sort them with `toSorted()`.

| Function | What it does |
| --- | --- |
| `isCalendarDate` | Checks that a value is a date, and that the calendar has that day |
| `addDays`, `addMonths` | Get a later date, or an earlier one if the number is negative |
| `getDaysBetween` | Counts the days from one date to another |
| `getDateIn` | Gets the date in a time zone at a moment, such as today |

One month after `2026-01-31` is `2026-02-28`, because February is too short.

For `YearDate`, the .NET type for a date of which only the year may be known, call `readYearDate` and `writeYearDate`. The
value is a date, a year such as `2020`, or an empty string.

## Ages

An age is a number of complete months. In JSON, .NET writes it as `years:months`.

| Function | What it does |
| --- | --- |
| `getAgeInMonths` | Counts the complete months from a date of birth to another date |
| `readAge`, `writeAge` | Read and write the JSON of `AgeInMonths` |

Someone born on `2024-02-29` is a year old on `2025-02-28`. The months then count from day 28, as they do in
[NodaTime](https://nodatime.org), so that person is four on `2028-02-28`, a day before the birthday.

If the birth date is less than a month away, the age is 0. Exactly one month before birth, it is −1.
Compare the dates with `<` to check whether the birth date is in the future.

## Decimals

A decimal is text of digits, such as `12.50`, because `number` can't hold most of them exactly.

| Function | What it does |
| --- | --- |
| `parseDecimal` | Checks that the .NET type `decimal` holds a number exactly, and writes it without an exponent |
| `compareDecimals` | Compares two decimals by value, so that `1.5` equals `1.50` |

`Intl.NumberFormat` formats this text without rounding it to a `number` first. The package does no arithmetic with
decimals. Use a library such as [big.js](https://github.com/MikeMcl/big.js) for that.

## Values that aren't valid

`readAge`, `readYearDate` and `parseDecimal` return `undefined` for invalid input. `isCalendarDate` returns `false`.
The other functions throw a `RangeError`. The message never contains the value.

## Differences from .NET

Tests compare this package with cases that the libraries in every language share, and with results recorded from .NET.
These differences remain:

- **Other ways to write a date.** `YearDate` in .NET also reads a date with a month of one digit, slashes, the name of a
  month, a time or spaces around it, such as `17 May 2020` and `2020-05-17T10:00:00Z`. It never writes one.
  `readYearDate` refuses them all.
- **Years such as `2020.0` and `2.02e3`.** .NET refuses these in JSON. `JSON.parse` gives the same number for them as for
  `2020`.
- **Decimals with too many digits.** .NET rounds one. This package refuses it, as it does text of more than 1,000
  characters.
- **Time zones.** The browser or Node.js has its own copy of the rules for each zone, which can be older or newer than the
  copy on a server.
