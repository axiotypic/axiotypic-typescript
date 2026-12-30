import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { JsonNumber, parseJson, stringifyJson, type JsonValue } from '../src/index.ts'

// Any of these makes parseJson read the text itself instead of returning what JSON.parse gives.
const LARGE = '12345678901234567890'

// What JSON.parse gives, but with a bigint for each whole number that isn't safe.
const expectedFrom = (json: string): unknown =>
  JSON.parse(json, (_, value: unknown) =>
    Number.isInteger(value) && !Number.isSafeInteger(value) && /^-?\d+$/.test(String(value))
      ? BigInt(String(value))
      : value,
  )

const spaced = (json: string): string => json.replaceAll(/"(?:[^"\\]|\\.)*"|[[\]{},:]/g, (token) => ` ${token}\n\t`)

describe('parseJson', () => {
  test('gives what JSON.parse gives, apart from large numbers', async () => {
    await fc.assert(
      fc.property(fc.jsonValue({ stringUnit: 'binary' }), (value) => {
        const json = JSON.stringify(value)
        expect(parseJson(json)).toEqual(expectedFrom(json))
      }),
    )
  })

  test('gives the same beside a large number', async () => {
    await fc.assert(
      fc.property(fc.jsonValue({ stringUnit: 'binary' }), (value) => {
        const json = JSON.stringify(value)
        const expected = [expectedFrom(json), BigInt(LARGE)]
        expect(parseJson(`[${json},${LARGE}]`)).toEqual(expected)
        expect(parseJson(spaced(`[${json},${LARGE}]`))).toEqual(expected)
      }),
      { numRuns: 1000 },
    )
  })

  test.each<[string, JsonValue]>([
    ['9007199254740991', 9_007_199_254_740_991],
    ['9007199254740993', 9_007_199_254_740_993n],
    ['-9007199254740993', -9_007_199_254_740_993n],
    [' 9007199254740993 ', 9_007_199_254_740_993n],
    ['{"id":18446744073709551615}', { id: 18_446_744_073_709_551_615n }],
    ['[9007199254740993,0.30000000000000004]', [9_007_199_254_740_993n, 0.300_000_000_000_000_04]],
    ['[9007199254740993,1e21]', [9_007_199_254_740_993n, 1e21]],
    ['"9007199254740993"', '9007199254740993'],
    ['["\\\\",9007199254740993,"\\"[1,"]', ['\\', 9_007_199_254_740_993n, '"[1,']],
  ])('keeps the value of %s', (json, expected) => {
    expect(parseJson(json)).toEqual(expected)
  })

  test('keeps the text of a tagged decimal, and only that', () => {
    expect(parseJson('{"price":1.50,"cell":{"d":"decimal","l":1,"v":1.50}}')).toEqual({
      price: 1.5,
      cell: { d: 'decimal', l: 1, v: new JsonNumber('1.50') },
    })
    // cspell:ignore ecimal
    expect(parseJson(String.raw`{"d":"\u0064ecimal","v":[1.50]}`)).toEqual({
      d: 'decimal',
      v: [new JsonNumber('1.50')],
    })
  })

  test('keeps a property named __proto__', () => {
    const parsed = parseJson(`{"__proto__":{"a":1},"id":${LARGE}}`) as object
    expect(Object.keys(parsed)).toEqual(['__proto__', 'id'])
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype)
  })

  test.each(['', '{', '[1,]', '01', `[${LARGE},]`, `[${LARGE}`, `{"a" ${LARGE}}`])('rejects %j', (json) => {
    expect(() => parseJson(json)).toThrow(SyntaxError)
  })

  test('reads a long string beside a large number', () => {
    const text = `${'a'.repeat(5_000_000)}\\"`
    expect(parseJson(`["${text}",${LARGE}]`)).toEqual([`${'a'.repeat(5_000_000)}"`, BigInt(LARGE)])
  })
})

describe('stringifyJson', () => {
  test('gives what JSON.stringify gives for plain JSON', async () => {
    await fc.assert(
      fc.property(fc.jsonValue({ stringUnit: 'binary' }), (value) => {
        const plain = JSON.parse(JSON.stringify(value)) as JsonValue
        expect(stringifyJson(plain)).toBe(JSON.stringify(plain))
      }),
    )
  })

  test('writes the digits of large and decimal numbers', () => {
    expect(stringifyJson({ id: 2n ** 64n - 1n, price: new JsonNumber('1.50'), none: undefined, zero: -0 })).toBe(
      '{"id":18446744073709551615,"price":1.50,"zero":-0}',
    )
  })

  test.each([Number.NaN, Number.POSITIVE_INFINITY, new Date(0), new Map(), undefined, () => 1])(
    'refuses %s, which has no JSON',
    (value) => {
      expect(() => stringifyJson([value as unknown as JsonValue])).toThrow(TypeError)
    },
  )
})

test.each(['', '1.', '.5', '01', '+1', '1e', 'NaN', '1 ', '1]'])('%j is not a JsonNumber', (text) => {
  expect(() => new JsonNumber(text)).toThrow(SyntaxError)
})
