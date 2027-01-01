# @axiotypic/data-frames

Reads and writes data frames in the JSON format of
[Axiotypic.DataFrames](https://github.com/axiotypic/axiotypic-dotnet), the .NET library. Every value stays exact: 64-bit
whole numbers are `bigint`, decimals keep their digits, and a missing value is `null`. The package has no dependencies.

```ts
import { getColumn, parseDataFrame, stringifyDataFrame, type DataFrame } from '@axiotypic/data-frames'

const frame: DataFrame = {
  name: 'words',
  columns: [
    { name: 'month', type: 'date', values: ['2026-10-01', '2026-11-01'] },
    { name: 'learned', type: 'na_int32', values: [12, null] },
  ],
}

const text = stringifyDataFrame(frame)

const learned = getColumn(parseDataFrame(text), 'learned', 'na_int32')
learned.values // readonly (number | null)[]
```

A frame is a plain object, so any code can build or change one. `parseDataFrame` and `stringifyDataFrame` check it by the
rules of the .NET library, and throw a `DataFrameFormatError` that says where the problem is. A column of a type that this
version doesn't know is such a problem, so no column disappears without an error.

## A frame inside other JSON

`JSON.parse` rounds large whole numbers, and `JSON.stringify` can't write a `bigint`. Use the functions here for a
document that contains a frame:

```ts
import { parseJson, readDataFrame, stringifyJson, writeDataFrame } from '@axiotypic/data-frames'

const body = stringifyJson({ id: 'a1', result: writeDataFrame(frame) })

const { result } = parseJson(body) as { result: unknown }
const received = readDataFrame(result)
```

`parseJson` returns a `bigint` for an integer written without a decimal point or exponent outside the safe integer
range. It keeps the digits of tagged decimals in a `JsonNumber`. It does the same for large numbers written with a
decimal point or exponent in a 64-bit integer series. Other numbers are `number` values.

## Types

Each type can also start with `na_`, such as `na_int32`. Only then can a value be missing.

| Type | Value in JavaScript |
| --- | --- |
| `float64`, `float32`, `float16` | `number` |
| `int32`, `uint32`, `int16`, `uint16`, `int8`, `uint8` | `number` |
| `int64`, `uint64` | `bigint` |
| `decimal` | `string` of digits, such as `12.50` |
| `date`, `datetime`, `datetimeoffset` | `string` in ISO 8601 form |
| `datetime64` | `number` of milliseconds since the start of 1970, as in `Date` |
| `bool` | `boolean` |
| `char`, `string` | `string` |

If a series has `categories`, every value except a missing value or `NaN` must occur in that list. An empty list
therefore allows only missing values or `NaN`. Omit `categories` to allow any value of the type.

A series can also have `labels`. Equal values can have different digits, such as `0.5` and `0.50`.
Use `createLabelLookup` to find their shared label.

```ts
import { createLabelLookup } from '@axiotypic/data-frames'

const getLabel = createLabelLookup(learned)
const labels = learned.values.map(getLabel) // (string | undefined)[]
```

## Differences from .NET

The .NET repository describes [the format](https://github.com/axiotypic/axiotypic-dotnet/blob/main/docs/data-frame-json.md)
and has test cases that the libraries in every language share. This package passes them, apart from these differences:

- **Repeated properties.** .NET refuses JSON that repeats a property. `JSON.parse` keeps the last one, so this package
  can't see the first.
- **Numbers that are almost whole,** such as `1.00000000000000001`. In a column of whole numbers, .NET refuses one.
  `JSON.parse` rounds it before this package can see the fraction. A fraction that `number` can hold is refused here too.
- **Lengths written as `1.0` or `1e0`.** .NET refuses one. `JSON.parse` gives the same number for it as for `1`, so this
  package accepts it. The length must still be right.
- **`float32` and `float16`.** A value keeps the digits in the JSON. .NET rounds it to the type. Two categories or labels
  that round to the same value are refused here too. JavaScript rounds a number with very many digits twice, so in rare
  cases it can round to a neighbor. This package then refuses two categories or labels that .NET accepts.
- **`datetimeoffset` without an offset.** This package refuses it. .NET takes the offset of the machine that reads it.
- **Labels that look like array indexes,** such as `"1"`. JavaScript moves them before the others, in numeric order. Each
  label keeps its value.
- **Text of the JSON.** Escapes and the form of a number can differ, such as `1e+21` for `1E+21`. The values are the same.
- **Collections of frames** aren't supported.
