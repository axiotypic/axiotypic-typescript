/** A file isn't a saved item bank that this package can read. */
export class ItemBankFormatError extends Error {
  override readonly name: string = 'ItemBankFormatError'
}

/** A value in the JSON of a saved file, and its place. */
export class SavedField {
  readonly #value: unknown
  readonly #path: string

  private constructor(value: unknown, path: string) {
    this.#value = value
    this.#path = path
  }

  /**
   * Reads a JSON object that starts at the first byte of the text.
   *
   * @param bytes - The text in UTF-8.
   * @param path - What to call the whole text in an error.
   * @param maximumDepth - How many objects and arrays can be nested, including the root.
   */
  static parse(bytes: Uint8Array, path: string, maximumDepth: number): SavedField {
    const text = decodeUtf8(bytes, path)
    if (!text.startsWith('{')) throw new ItemBankFormatError(`InvalidJson. Expected an object at the start of ${path}.`)
    const names = countNames(text, path, maximumDepth)
    let value: unknown
    try {
      value = JSON.parse(text)
    } catch {
      // The message of the engine can quote the text.
      throw new ItemBankFormatError(`InvalidJson. The text at ${path} is not valid JSON.`)
    }
    // JSON.parse keeps only the last of two fields with the same name.
    if (names !== countFields(value)) {
      throw new ItemBankFormatError(`RepeatedField. An object at ${path} repeats a field.`)
    }
    return new SavedField(value, path)
  }

  /** Creates the error for a value that breaks a rule. */
  invalid(expected: string): ItemBankFormatError {
    return new ItemBankFormatError(`InvalidValue. Expected ${expected} at ${this.#path}.`)
  }

  /** Creates the error for a word that this version doesn't know. */
  unknown(problem: 'UnknownFormat' | 'UnknownType' | 'UnknownVersion', what: string): ItemBankFormatError {
    return new ItemBankFormatError(`${problem}. This package does not read the ${what} at ${this.#path}.`)
  }

  /** Gets the names of the fields of an object. */
  getNames(): readonly string[] {
    return Object.keys(this.#getObject())
  }

  /** Gets a field of an object. */
  get(name: string): SavedField {
    const value = this.#getObject()
    if (!Object.hasOwn(value, name)) {
      throw new ItemBankFormatError(`MissingField. The field ${name} is missing at ${this.#path}.`)
    }
    return new SavedField((value as Record<string, unknown>)[name], `${this.#path}.${name}`)
  }

  /** Checks that an object has no other fields than these. */
  allow(...names: readonly string[]): void {
    // The name comes from the file, so the error leaves it out.
    if (this.getNames().some((name) => !names.includes(name))) {
      throw new ItemBankFormatError(`UnknownField. There is an unknown field at ${this.#path}.`)
    }
  }

  getItems(): readonly SavedField[] {
    if (!Array.isArray(this.#value)) throw this.invalid('a list')
    return this.#value.map((item: unknown, index) => new SavedField(item, `${this.#path}[${index}]`))
  }

  getText(): string {
    if (typeof this.#value !== 'string') throw this.invalid('text')
    if (!this.#value.isWellFormed()) {
      throw new ItemBankFormatError(`InvalidText. The text at ${this.#path} is not valid Unicode.`)
    }
    return this.#value
  }

  /** Gets a finite number that passes a check. */
  getNumber(expected = 'a finite number', isValid: (value: number) => boolean = () => true): number {
    if (typeof this.#value !== 'number' || !Number.isFinite(this.#value) || !isValid(this.#value)) {
      throw this.invalid(expected)
    }
    return this.#value
  }

  /** Gets a whole number that isn't negative. */
  getCount(): number {
    return this.getNumber('a whole number', (value) => Number.isSafeInteger(value) && value >= 0)
  }

  #getObject(): object {
    if (typeof this.#value !== 'object' || this.#value === null || Array.isArray(this.#value)) {
      throw this.invalid('an object')
    }
    return this.#value
  }
}

/** Decodes UTF-8, which the language alone does only for the text of a URL. */
function decodeUtf8(bytes: Uint8Array, path: string): string {
  const PERCENT = 0x25
  let text = ''
  for (const byte of bytes) {
    text += byte < 0x80 && byte !== PERCENT ? String.fromCharCode(byte) : `%${byte.toString(16).padStart(2, '0')}`
  }
  try {
    return decodeURIComponent(text)
  } catch {
    throw new ItemBankFormatError(`InvalidText. The text at ${path} is not valid UTF-8.`)
  }
}

/** Checks the depth before JSON.parse builds the objects and arrays. */
function countNames(text: string, path: string, maximumDepth: number): number {
  let depth = 0
  let names = 0
  let isInText = false
  let isEscaped = false
  // In valid JSON there is one colon outside a string for each field.
  for (const character of text) {
    if (isEscaped) isEscaped = false
    else if (isInText) {
      if (character === '\\') isEscaped = true
      else if (character === '"') isInText = false
    } else if (character === '"') isInText = true
    else if (character === '{' || character === '[') depth++
    else if (character === '}' || character === ']') depth--
    else if (character === ':') names++
    if (depth > maximumDepth) {
      throw new ItemBankFormatError(`LimitExceeded. The values at ${path} are nested too deeply.`)
    }
  }
  return names
}

function countFields(value: unknown): number {
  if (typeof value !== 'object' || value === null) return 0
  const children: readonly unknown[] = Object.values(value)
  return children.reduce<number>(
    (total, child) => total + countFields(child),
    Array.isArray(value) ? 0 : children.length,
  )
}
