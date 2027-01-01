import { type AbilityPrior, readItemBank } from '../src/index.ts'
import { BentNormal } from '../src/bent-normal.ts'
import { getSha256 } from '../src/sha-256.ts'

/** The values of the three items in the files that .NET saved. */
export const FILE_ARRAYS = { discrimination: [1.2, 1.5, 1.8], difficulty: [-1.6, 0.25, 0.7] }

/** Writes the JSON of a bank with three items. */
export function makeContent(prior: string): string {
  return (
    '{"format":"axiotypic.item-bank","version":1,"model":"twoParameterLogistic","items":["ball","dog","milk"],' +
    `"discrimination":{"array":"discrimination"},"difficulty":{"array":"difficulty"},"prior":${prior}}`
  )
}

interface Options {
  readonly arrays?: Readonly<Record<string, readonly number[]>>
  readonly trainingData?: string
  /** Text after the manifest, which already has a length that is a multiple of 8. */
  readonly padding?: string
  readonly changeHeader?: (header: string) => string
}

/** Writes a file with some content in the layout of the .NET libraries. */
export function makeFile(
  content: string,
  { arrays = FILE_ARRAYS, trainingData = 'none', padding = '', changeHeader = (header) => header }: Options = {},
): Uint8Array {
  const encoder = new TextEncoder()
  const pad = (text: string): Uint8Array => {
    const { length } = encoder.encode(text)
    return encoder.encode(text + ' '.repeat((8 - (length % 8)) % 8))
  }
  const text = `{"trainingData":"${trainingData}","content":${content}}`
  const manifest = Uint8Array.of(...pad(text), ...encoder.encode(padding))
  const parts = [
    { name: 'manifest', type: 'U8', count: manifest.length, bytes: manifest },
    ...Object.entries(arrays).map(([name, numbers]) => {
      const bytes = new Uint8Array(8 * numbers.length)
      const view = new DataView(bytes.buffer)
      for (const [i, value] of numbers.entries()) view.setFloat64(8 * i, value, true)
      return { name, type: 'F64', count: numbers.length, bytes }
    }),
    { name: 'sha256', type: 'U8', count: 32, bytes: new Uint8Array(32) },
  ]
  let position = 0
  const entries = parts.map(({ name, type, count, bytes }) => {
    const start = position
    position += bytes.length
    return `"${name}":{"dtype":"${type}","shape":[${count}],"data_offsets":[${start},${position}]}`
  })
  const header = pad(changeHeader(`{"__metadata__":{"axiotypic":"1"},${entries.join()}}`))

  const file = new Uint8Array(8 + header.length + position)
  new DataView(file.buffer).setUint32(0, header.length, true)
  let end = 8
  for (const bytes of [header, ...parts.map((part) => part.bytes)]) {
    file.set(bytes, end)
    end += bytes.length
  }
  file.set(getSha256(file.subarray(0, -32)), file.length - 32)
  return file
}

/** Creates a prior with an estimated shape, which only a file can hold. */
export function makeBentPrior(tilt: number, split: number): AbilityPrior {
  const shape = new BentNormal(tilt, split)
  const [center, scale] = [-shape.mean / shape.standardDeviation, 1 / shape.standardDeviation]
  const prior = JSON.stringify({ kind: 'bentNormal', tilt, split, center, scale })
  return readItemBank(makeFile(makeContent(prior))).prior
}
