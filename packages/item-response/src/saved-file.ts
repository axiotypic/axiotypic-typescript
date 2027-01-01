// Reads the files that the .NET libraries save. They have the layout of safetensors: a header that lists the arrays,
// then the arrays with no gaps. The first array is a manifest in JSON, and the last is a hash of everything before it.
// The rules are in https://github.com/axiotypic/axiotypic-dotnet/blob/main/docs/saved-files.md.
import { ItemBankFormatError, SavedField } from './saved-field.ts'
import { getSha256 } from './sha-256.ts'

const LAYOUT_VERSION = '1'
const METADATA = '__metadata__'
const MANIFEST = 'manifest'
const CHECKSUM = 'sha256'

// The lengths of the header and the manifest are multiples of this, and so is the size of the first number.
const ALIGNMENT = 8
const MAXIMUM_HEADER_LENGTH = 2 ** 21
// The deepest part of the header is the shape inside an array entry inside the root.
const HEADER_DEPTH = 3
const MANIFEST_DEPTH = 16
const HASH_LENGTH = 32

interface ArrayEntry {
  readonly name: string
  readonly type: string
  readonly shape: readonly number[]
  readonly start: number
  readonly end: number
}

/** A saved file whose layout and hash are valid. */
export interface SavedFile {
  /** The saved object. Only its format and version are already checked. */
  readonly content: SavedField

  /** Gets the numbers of an array with one dimension, from the field that refers to it. */
  readonly getNumbers: (reference: SavedField, count: number) => readonly number[]
}

/** What a format says about its files. They hold no training data, and their arrays have 64-bit numbers. */
export interface SavedFormat {
  readonly name: string
  readonly version: number
  readonly arrayCount: number
}

/** Reads a file of one format, and checks everything that doesn't depend on the rest of its content. */
export function readSavedFile(bytes: Uint8Array, format: SavedFormat): SavedFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const headerLength = readHeaderLength(view)
  const dataStart = ALIGNMENT + headerLength
  const entries = readHeader(SavedField.parse(bytes.subarray(ALIGNMENT, dataStart), 'header', HEADER_DEPTH))
  checkLength(bytes.length, dataStart + (entries.at(-1)?.end ?? 0), 'exact')

  const [manifest, ...arrays] = entries.slice(0, -1)
  const root = SavedField.parse(bytes.subarray(dataStart, dataStart + (manifest?.end ?? 0)), '$', MANIFEST_DEPTH)
  const content = root.get('content')
  if (content.get('format').getText() !== format.name) throw content.get('format').unknown('UnknownFormat', 'format')
  if (content.get('version').getNumber() !== format.version)
    throw content.get('version').unknown('UnknownVersion', 'version')
  root.allow('trainingData', 'content')
  if (root.get('trainingData').getText() !== 'none') throw root.get('trainingData').invalid('the word none')
  if (arrays.some(({ type }) => type !== 'F64')) {
    throw new ItemBankFormatError('UnknownType. An array has a type that this format does not use.')
  }

  if (arrays.length !== format.arrayCount) {
    throw new ItemBankFormatError('InvalidReference. The file has more or fewer arrays than its format uses.')
  }

  const hashStart = bytes.length - HASH_LENGTH
  const hash = getSha256(bytes.subarray(0, hashStart))
  if (hash.some((byte, i) => byte !== bytes[hashStart + i])) {
    throw new ItemBankFormatError('Damaged. The file has changed since it was saved.')
  }

  const unused = new Map(arrays.map((entry) => [entry.name, entry]))
  return {
    content,
    getNumbers: (reference, count) => {
      reference.allow('array')
      const name = reference.get('array').getText()
      const entry = unused.get(name)
      if (entry === undefined) {
        throw new ItemBankFormatError(
          'InvalidReference. The manifest refers to an array that is missing or already used.',
        )
      }
      unused.delete(name)
      if (entry.shape.length !== 1 || entry.shape[0] !== count) {
        throw new ItemBankFormatError('DimensionMismatch. An array does not have one number for each item.')
      }
      return Array.from({ length: count }, (_, i) =>
        view.getFloat64(dataStart + entry.start + i * Float64Array.BYTES_PER_ELEMENT, true),
      )
    },
  }
}

function readHeaderLength(view: DataView): number {
  checkLength(view.byteLength, ALIGNMENT, 'least')
  const length = view.getUint32(0, true)
  if (view.getUint32(4, true) !== 0 || length > MAXIMUM_HEADER_LENGTH) {
    throw new ItemBankFormatError('LimitExceeded. The header is too long, or this is not a saved file.')
  }
  if (length === 0 || length % ALIGNMENT !== 0) {
    throw new ItemBankFormatError('InvalidLayout. The length of the header is not a multiple of 8.')
  }
  checkLength(view.byteLength, ALIGNMENT + length, 'least')
  return length
}

/** Reads the list of arrays, in the order that they have in the file. */
function readHeader(header: SavedField): readonly ArrayEntry[] {
  const names = header.getNames()
  if (!names.includes(METADATA)) {
    throw new ItemBankFormatError('UnknownFormat. The header does not mark an Axiotypic file.')
  }
  const metadata = header.get(METADATA)
  const layout = metadata.get('axiotypic')
  if (layout.getText() !== LAYOUT_VERSION) throw layout.unknown('UnknownVersion', 'version of the layout')
  metadata.allow('axiotypic')

  const entries = names
    .filter((name) => name !== METADATA)
    .map((name) => readEntry(name, header.get(name)))
    .toSorted((a, b) => a.start - b.start)
  let position = 0
  for (const { start, end } of entries) {
    if (start !== position) throw new ItemBankFormatError('InvalidLayout. The arrays overlap or leave a gap.')
    position = end
  }

  const [first, last] = [entries[0], entries.at(-1)]
  if (
    first?.name !== MANIFEST ||
    first.type !== 'U8' ||
    first.shape.length !== 1 ||
    first.end % ALIGNMENT !== 0 ||
    last?.name !== CHECKSUM ||
    last.type !== 'U8' ||
    last.shape.length !== 1 ||
    last.end - last.start !== HASH_LENGTH
  ) {
    throw new ItemBankFormatError('InvalidLayout. Expected a manifest first and a hash last, each with one dimension.')
  }
  return entries
}

function readEntry(name: string, field: SavedField): ArrayEntry {
  if (!/^[A-Za-z0-9._-]{1,200}$/.test(name)) {
    throw new ItemBankFormatError('InvalidLayout. An array has an invalid name.')
  }
  field.allow('dtype', 'shape', 'data_offsets')
  const type = field.get('dtype').getText()
  const size = type === 'F64' ? Float64Array.BYTES_PER_ELEMENT : type === 'U8' ? 1 : undefined
  const dimensions = field.get('shape')
  const items = dimensions.getItems()
  if (items.length < 1 || items.length > 8) throw dimensions.invalid('one to eight dimensions')
  const shape = items.map((dimension) => dimension.getCount())
  const [start, end, ...others] = field
    .get('data_offsets')
    .getItems()
    .map((offset) => offset.getCount())
  if (start === undefined || end === undefined || others.length > 0) {
    throw field.get('data_offsets').invalid('a start and an end')
  }
  const length = shape.reduce((product, dimension) => product * dimension, size ?? NaN)
  if (length === 0 || (size !== undefined && end - start !== length)) {
    throw new ItemBankFormatError('DimensionMismatch. The shape of an array does not match its length.')
  }
  return { name, type, shape, start, end }
}

function checkLength(actual: number, expected: number, kind: 'exact' | 'least'): void {
  if (actual < expected) throw new ItemBankFormatError('Truncated. The file is too short.')
  if (kind === 'exact' && actual > expected) {
    throw new ItemBankFormatError('TrailingData. The file goes on after its end.')
  }
}
