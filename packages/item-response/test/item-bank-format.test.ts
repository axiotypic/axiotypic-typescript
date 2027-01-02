import { describe, expect, test } from 'vitest'
import bentUrl from '../../../test-data/axiotypic-dotnet/bent.v1.bank?url&inline'
import mixtureUrl from '../../../test-data/axiotypic-dotnet/mixture.v1.bank?url&inline'
import normalUrl from '../../../test-data/axiotypic-dotnet/normal.v1.bank?url&inline'
import { AbilityPrior, ItemBank, ItemBankFormatError, readItemBank } from '../src/index.ts'
import { getSha256 } from '../src/sha-256.ts'
import { FILE_ARRAYS, makeBentPrior, makeContent, makeFile } from './saved-banks.ts'
import { expectNear, METHODS } from './support.ts'

const names = ['ball', 'dog', 'milk']
const values = FILE_ARRAYS

const NORMAL = '{"kind":"normal","mean":0.5,"standardDeviation":1.25}'
const MIXTURE =
  '{"kind":"mixture","curves":[{"weight":0.6,"logWeight":-0.5108256237659907,"mean":-0.4,"standardDeviation":0.9},' +
  '{"weight":0.4,"logWeight":-0.916290731874155,"mean":0.8,"standardDeviation":0.6}]}'
const BENT = '{"kind":"bentNormal","tilt":-1.2,"split":2.5,"center":1.1670966107428549,"scale":0.5768527171790574}'

const files = [
  ['normal', normalUrl, NORMAL, AbilityPrior.normal(0.5, 1.25)],
  ['mixture', mixtureUrl, MIXTURE, AbilityPrior.mixture([300, 200], [-0.4, 0.8], [0.9, 0.6])],
  ['bent', bentUrl, BENT, makeBentPrior(-1.2, 2.5)],
] as const

function decode(url: string): Uint8Array {
  return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (character) => character.charCodeAt(0))
}

function expectError(word: string, bytes: Uint8Array): void {
  expect(() => readItemBank(bytes)).toThrow(ItemBankFormatError)
  expect(() => readItemBank(bytes)).toThrow(new RegExp(`^${word}\\. `))
}

/** Replaces a text that must be there. */
function replace(content: string, old: string, replacement: string): string {
  expect(content).toContain(old)
  return content.replaceAll(old, replacement)
}

/** Moves every array but the first, as if 8 bytes came after that one. */
function leaveGap(header: string): string {
  return header.replaceAll(/"data_offsets":\[(\d+),(\d+)\]/g, (_, start: string, end: string) => {
    const shift = start === '0' ? 0 : 8
    return `"data_offsets":[${Number(start) + shift},${Number(end) + shift}]`
  })
}

/** Makes a valid file and then changes one byte. */
function changeByte(place: number, value: number): Uint8Array {
  const bytes = makeFile(makeContent(NORMAL))
  bytes[place] = value
  return bytes
}

/** Swaps the two arrays in the header. */
function swapArrays(header: string): string {
  const [first = '', second = ''] = header.match(/"(?:discrimination|difficulty)":\{[^}]*\}/g) ?? []
  return header.replaceAll(`${first},${second}`, `${second},${first}`)
}

describe.each(files)('the %s bank that .NET saved', (_, url, text, prior) => {
  const bytes = decode(url)
  const bank = readItemBank(bytes)
  const expected = ItemBank.fromDifficulty(names, values.discrimination, values.difficulty).withPrior(prior)

  test('has the items and the prior of the original', () => {
    expect(bank.items).toEqual(expected.items)
    expectNear(bank.prior.mean, prior.mean, 1e-14)
    expectNear(bank.prior.standardDeviation, prior.standardDeviation, 1e-14)
  })

  test.each(METHODS)('gives the scores of the original with %s', (method) => {
    const [first, second] = [expected, bank].map((each) => each.scorePerson(names, [1, 1, 0], method))
    expectNear(second?.value, first?.value, 1e-9)
    expectNear(second?.standardError, first?.standardError, 1e-9)
  })

  test('is the same file that the other tests here make', () => {
    expect(makeFile(makeContent(text))).toEqual(bytes)
  })

  test('can be a part of a larger buffer', () => {
    const buffer = new Uint8Array(bytes.length + 7)
    buffer.set(bytes, 3)
    expect(readItemBank(buffer.subarray(3, -4)).items).toEqual(expected.items)
  })

  test('is an error if it is cut short or a bit changes', () => {
    for (let i = 0; i < bytes.length; i++) {
      expect(() => readItemBank(bytes.subarray(0, i)), `the first ${i} bytes`).toThrow(ItemBankFormatError)
      const changed = bytes.slice()
      changed[i] = (changed[i] ?? 0) ^ 1
      expect(() => readItemBank(changed), `a change at ${i}`).toThrow(ItemBankFormatError)
    }
  })

  test('is an error if it goes on', () => {
    expectError('TrailingData', Uint8Array.of(...bytes, 0))
  })
})

describe('an error in', () => {
  test.each([
    ['UnknownFormat', 'axiotypic.item-bank', 'axiotypic.item-response-fit'],
    ['UnknownVersion', '"version":1', '"version":2'],
    ['UnknownType', 'twoParameterLogistic', 'threeParameterLogistic'],
    ['MissingField', '"model":"twoParameterLogistic",', ''],
    ['UnknownField', '"model"', '"note":1,"model"'],
    ['RepeatedField', '"model"', '"model":"twoParameterLogistic","model"'],
    ['RepeatedField', '"model"', '"mod\\u0065l" : "twoParameterLogistic","model"'],
    ['InvalidValue', '"twoParameterLogistic"', 'null'],
    ['RepeatedKey', '"dog"', '"ball"'],
    ['RepeatedKey', '"dog"', '"b\\u0061ll"'],
    ['InvalidValue', '"dog"', '""'],
    ['InvalidValue', '"dog"', '7'],
    ['InvalidText', '"dog"', '"\\ud800"'],
    ['DimensionMismatch', '"ball",', ''],
    ['InvalidValue', '["ball","dog","milk"]', '[]'],
    ['InvalidValue', '["ball","dog","milk"]', '{}'],
    ['InvalidReference', '{"array":"difficulty"}', '{"array":"discrimination"}'],
    ['InvalidReference', '{"array":"difficulty"}', '{"array":"other"}'],
    ['UnknownType', '"normal"', '"uniform"'],
    ['UnknownField', '"standardDeviation":1.25', '"standardDeviation":1.25,"tilt":1'],
    ['InvalidValue', '"mean":0.5', '"mean":1000.5'],
    ['InvalidValue', '"standardDeviation":1.25', '"standardDeviation":0'],
    ['InvalidValue', '"standardDeviation":1.25', '"standardDeviation":1e999'],
    ['InvalidValue', NORMAL, '[]'],
    ['InvalidJson', NORMAL, '{'],
    ['LimitExceeded', NORMAL, '['.repeat(20) + ']'.repeat(20)],
    ['UnknownField', '{"array":"difficulty"}', '{"array":"difficulty","note":1}'],
  ])('a field gives %s, if %s becomes %s', (word, old, replacement) => {
    expectError(word, makeFile(replace(makeContent(NORMAL), old, replacement)))
  })

  test.each([
    ['UnknownField', '"weight":0.6', '"weight":0.6,"name":"a"'],
    ['InvalidValue', '"weight":0.6', '"weight":-0.6'],
    ['InvalidValue', '"weight":0.6', '"weight":0.5'],
    ['InvalidValue', '"weight":0.6,"logWeight":-0.5108256237659907', '"weight":0.5,"logWeight":-0.6931471805599453'],
    [
      'InvalidValue',
      MIXTURE,
      '{"kind":"mixture","curves":[{"weight":1,"logWeight":0,"mean":0,"standardDeviation":1}]}',
    ],
    ['InvalidValue', ',{"weight":0.4,"logWeight":-0.916290731874155,"mean":0.8,"standardDeviation":0.6}', ''],
    ['InvalidValue', '"mean":0.8', '"mean":-1001'],
    ['InvalidValue', '"standardDeviation":0.6', '"standardDeviation":11'],
  ])('a mixture gives %s, if %s becomes %s', (word, old, replacement) => {
    expectError(word, makeFile(replace(makeContent(MIXTURE), old, replacement)))
  })

  test.each([
    ['InvalidValue', '"split":2.5', '"split":2.6'],
    ['InvalidValue', '"center":1.16', '"center":1.17'],
    ['InvalidValue', '"scale":0.57', '"scale":0.58'],
    ['MissingField', '"tilt":-1.2,', ''],
    ['UnknownField', '"tilt"', '"mean":0,"tilt"'],
    ['InvalidValue. Expected a tilt', '"tilt":-1.2', '"tilt":10.5'],
    ['InvalidValue. Expected a tilt', '"split":2.5', '"split":-11'],
    ['InvalidValue. Expected a tilt', '"split":2.5', '"split":1e300'],
  ])('a shape gives %s, if %s becomes %s', (word, old, replacement) => {
    const bytes = makeFile(replace(makeContent(BENT), old, replacement))
    expect(() => readItemBank(bytes)).toThrow(ItemBankFormatError)
    expect(() => readItemBank(bytes)).toThrow(word)
  })

  test.each([
    ['discrimination', 0],
    ['discrimination', -1.2],
    ['discrimination', 101],
    ['discrimination', NaN],
    ['difficulty', 1001],
    ['difficulty', -Infinity],
    ['difficulty', NaN],
  ])('an array gives InvalidValue, if a %s is %d', (name, value) => {
    expectError('InvalidValue', makeFile(makeContent(NORMAL), { arrays: { ...values, [name]: [1, value, 1] } }))
  })

  test('the arrays gives the word for the problem', () => {
    const content = makeContent(NORMAL)
    expectError('InvalidReference', makeFile(content, { arrays: { ...values, guessing: [0, 0, 0] } }))
    expectError('InvalidReference', makeFile(content, { arrays: { difficulty: [0, 0, 0] } }))
    expectError('DimensionMismatch', makeFile(content, { arrays: { ...values, difficulty: [0, 0] } }))
  })

  test('the manifest outside the content gives the word for the problem', () => {
    expectError('InvalidValue', makeFile(makeContent(NORMAL), { trainingData: 'derived' }))
    // The quotes end the text early, which adds a field.
    expectError('UnknownField', makeFile(makeContent(NORMAL), { trainingData: 'none","note":"' }))
    expectError('InvalidLayout', makeFile(makeContent(NORMAL), { padding: '   ' }))
  })

  test.each([
    ['UnknownFormat', '"__metadata__":{"axiotypic":"1"},', ''],
    ['UnknownVersion', '"axiotypic":"1"', '"axiotypic":"2"'],
    ['UnknownField', '"axiotypic":"1"', '"axiotypic":"1","extra":"text"'],
    ['InvalidJson', '{"__metadata__"', ' {"__metadata__"'],
    ['LimitExceeded', '"shape":[3]', '"shape":[[3]]'],
    ['UnknownType', '"F64"', '"F32"'],
    ['InvalidLayout', '"manifest"', '"other"'],
    ['InvalidLayout', '"sha256"', '"other"'],
    ['InvalidLayout', '"shape":[32]', '"shape":[4,8]'],
    ['InvalidValue', '"shape":[3]', '"shape":[]'],
    ['InvalidValue', '"shape":[3]', '"shape":[3,1,1,1,1,1,1,1,1]'],
    ['DimensionMismatch', '"shape":[3]', '"shape":[4]'],
    ['DimensionMismatch', '"shape":[3]', '"shape":[0]'],
    ['DimensionMismatch', '"shape":[3]', '"shape":[3,1]'],
    ['DimensionMismatch', '"difficulty":{', '"empty":{"dtype":"F64","shape":[0],"data_offsets":[0,0]},"difficulty":{'],
    ['InvalidValue', '"shape":[3]', '"shape":[-3]'],
    ['InvalidValue', '"data_offsets":[0,', '"data_offsets":[0,0,'],
    ['InvalidLayout', '"dtype":"U8","shape":[32]', '"dtype":"F64","shape":[4]'],
    ['UnknownField', '"dtype"', '"note":1,"dtype"'],
  ])('the header gives %s, if %s becomes %s', (word, old, replacement) => {
    const changeHeader = (header: string): string => replace(header, old, replacement)
    expectError(word, makeFile(makeContent(NORMAL), { changeHeader }))
  })

  test('the manifest and the hash give InvalidLayout for the wrong shape or type', () => {
    const changes: readonly ((header: string) => string)[] = [
      (header) => header.replace(/"shape":\[(\d+)\]/, '"shape":[$1,1]'),
      (header) =>
        header.replaceAll(
          /"U8","shape":\[(\d+)\],"data_offsets":\[0,/g,
          (_, length: string) => `"F64","shape":[${Number(length) / 8}],"data_offsets":[0,`,
        ),
      (header) =>
        header.replaceAll(
          /"shape":\[32\],"data_offsets":\[(\d+),(\d+)\]/g,
          (_, start: string, end: string) => `"shape":[31],"data_offsets":[${start},${Number(end) - 1}]`,
        ),
    ]
    for (const changeHeader of changes) {
      expectError('InvalidLayout', makeFile(makeContent(NORMAL), { changeHeader }))
    }
  })

  test.each(['', 'two words', 'é', 'a'.repeat(201)])('the name of an array cannot be %j', (name) => {
    const content = replace(makeContent(NORMAL), '"array":"difficulty"', `"array":"${name}"`)
    const arrays = { discrimination: values.discrimination, [name]: values.difficulty }
    expectError('InvalidLayout', makeFile(content, { arrays }))
  })

  test('the length of the header gives the word for the problem', () => {
    expectError('InvalidLayout', changeByte(0, 1))
    expectError('LimitExceeded', changeByte(2, 0x21))
    expectError('LimitExceeded', changeByte(4, 1))
  })

  test('the place of an array gives InvalidLayout', () => {
    expectError('InvalidLayout', makeFile(makeContent(NORMAL), { changeHeader: leaveGap }))
  })
})

test('the header can list the arrays in any order', () => {
  const bytes = makeFile(makeContent(NORMAL), { changeHeader: swapArrays })
  expect(bytes).not.toEqual(makeFile(makeContent(NORMAL)))
  expect(readItemBank(bytes).items.map((item) => item.difficulty)).toEqual(values.difficulty)
})

test('an array name can have 200 letters, digits, underscores, dots and hyphens', () => {
  const name = 'aZ0_.-'.padEnd(200, 'a')
  const content = replace(makeContent(NORMAL), '"array":"difficulty"', `"array":"${name}"`)
  const arrays = { discrimination: values.discrimination, [name]: values.difficulty }
  expect(readItemBank(makeFile(content, { arrays })).items.map((item) => item.difficulty)).toEqual(values.difficulty)
})

test('another kind of file is an error', () => {
  expectError('Truncated', new Uint8Array(0))
  expectError('InvalidLayout', new Uint8Array(100))
  expectError('LimitExceeded', new TextEncoder().encode('{"items": ["ball", "dog", "milk"]}'))
})

test('a small weight needs its logarithm', () => {
  // A score uses only the logarithm. With the first pair, a wrong one can move a score from 5 to -5.
  for (const [weight, logarithm, wrong] of [
    ['1e-12', -12 * Math.LN10, -27.63102],
    ['1e-300', -300 * Math.LN10, -720],
    ['1e-310', -310 * Math.LN10, -713.8],
    ['0', -400 * Math.LN10, -700],
    // The smallest numbers have so few digits that another program can round one to its neighbor.
    ['1.5e-323', Math.log(1e-323), -740],
  ] as const) {
    const write = (log: number): Uint8Array => {
      const large = '{"weight":1,"logWeight":0,"mean":-5,"standardDeviation":0.1}'
      const small = `{"weight":${weight},"logWeight":${log},"mean":5,"standardDeviation":0.1}`
      return makeFile(makeContent(`{"kind":"mixture","curves":[${large},${small}]}`))
    }
    expect(readItemBank(write(logarithm)).items).toHaveLength(3)
    expectError('InvalidValue', write(wrong))
  }
})

test('any name that .NET can save survives', () => {
  const odd = [' ', '"quoted"\\', 'ball\0', 'café 😀 100%', 'a\nb', 'A', '__proto__', '{"a":[', 'a":']
  const content = replace(makeContent(NORMAL), '["ball","dog","milk"]', JSON.stringify(odd))
  const ones = odd.map(() => 1)
  const bank = readItemBank(makeFile(content, { arrays: { discrimination: ones, difficulty: ones } }))
  expect(bank.items.map(({ name }) => name)).toEqual(odd)
})

test('text that is not UTF-8 is an error', () => {
  const bytes = makeFile(makeContent(NORMAL))
  const place = new TextDecoder('latin1').decode(bytes).indexOf('dog')
  bytes[place] = 0xff
  expectError('InvalidText', bytes)
})

test('no message holds a name or a value from the file', () => {
  for (const content of [
    replace(makeContent(NORMAL), '"dog"', '"secret","secret"'),
    replace(makeContent(NORMAL), '"model"', '"secret":1,"model"'),
    replace(makeContent(NORMAL), '"normal"', '"secret"'),
    `${makeContent(NORMAL)}secret`,
  ]) {
    expect(() => readItemBank(makeFile(content))).toThrow(/^(?!.*secret)/s)
  }
})

test.each([
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  // Two blocks
  ['a'.repeat(64), 'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
])('the hash of "%s" is that of the standard', (text, expected) => {
  const hash = getSha256(new TextEncoder().encode(text))
  expect(Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')).toBe(expected)
})
