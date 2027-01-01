import { CycleError, Dag, type Arrow } from './dag.ts'

export interface Position {
  readonly id: string
  readonly x: number
  readonly y: number
}

export interface DagittyNote {
  readonly line: number
  readonly column: number
  readonly message: string
}

export interface Dagitty {
  readonly graph: Dag
  readonly treatments: readonly string[]
  readonly outcomes: readonly string[]
  readonly adjusted: readonly string[]
  readonly positions: readonly Position[]
  /** Bounding boxes and arrow positions that the reader left out. */
  readonly notes: readonly DagittyNote[]
}

export class DagittyFormatError extends SyntaxError {
  readonly line: number
  readonly column: number

  constructor(line: number, column: number, reason: string) {
    super('Line ' + line + ', column ' + column + '. ' + reason)
    this.name = 'DagittyFormatError'
    this.line = line
    this.column = column
  }
}

interface Declaration {
  name: string
  latent: boolean
  exposure?: boolean
  outcome?: boolean
  adjusted?: boolean
  position?: Position
}

/** Read one directed DAGitty block. Error locations count UTF-16 code units, starting at one. */
export function readDagitty(text: string): Dagitty {
  const declarations = new Map<string, Declaration>()
  const arrows: Arrow[] = []
  const locations = new Map<string, Map<string, number>>()
  const notes: DagittyNote[] = []
  let offset = 0
  let line = 1
  let lineStart = 0

  function location(at: number) {
    // Most locations are on the current line. Only a late build error needs to look back.
    if (at >= lineStart && at <= offset) return { line, column: at - lineStart + 1 }
    const lines = text.slice(0, at).split(/\r\n?|\n/)
    return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 }
  }

  function fail(reason: string, at = offset): never {
    const point = location(at)
    throw new DagittyFormatError(point.line, point.column, reason)
  }

  function skip(inside = true) {
    while (offset < text.length) {
      const ch = text[offset]
      if (ch === '\n' || ch === '\r') {
        if (ch !== '\n' || text[offset - 1] !== '\r') line++
        lineStart = offset + 1
      } else if (ch !== ' ' && ch !== '\t' && !(inside && ch === ';')) break
      offset++
    }
  }
  function take(token: string, inside = true) {
    if (!text.startsWith(token, offset)) return false
    offset += token.length
    skip(inside)
    return true
  }
  function requireToken(token: string) {
    if (!take(token)) fail("Expected '" + token + "'.")
  }
  function quoted() {
    if (text[offset] !== '"') fail('Expected a quoted value.')
    const start = ++offset
    while (offset < text.length && text[offset] !== '"') {
      const code = text.charCodeAt(offset)
      if (code < 32 || code === 127) fail('Invalid control character in a quoted value.')
      offset += text.startsWith('\\"', offset) ? 2 : 1
    }
    const value = text.slice(start, offset).replaceAll('\\"', '"')
    requireToken('"')
    return value
  }
  const bare = /-?[a-zA-Z0-9_.]+/y
  function name(): string {
    if (text[offset] === '"') return quoted()
    bare.lastIndex = offset
    const value = bare.exec(text)?.[0]
    if (!value) return fail('Expected a name.')
    offset += value.length
    skip()
    return value
  }
  function coordinates(count: number): [number, number] {
    requireToken('=')
    const start = offset
    const fields = quoted().split(',')
    if (
      fields.length !== count ||
      fields.some((field) => !/^ *-?(?:\d+(?:\.\d*)?|\.\d+) *$/.test(field) || !Number.isFinite(Number(field)))
    ) {
      fail('Expected ' + count + ' decimal coordinates separated by commas.', start)
    }
    return [Number(fields[0]), Number(fields[1])]
  }
  function properties(variable: Declaration | undefined, hasArrow: boolean) {
    while (!take(']')) {
      const start = offset
      const point = location(start)
      const key = name()
      if (key === 'pos') {
        if (!variable && !hasArrow) fail('An arrow position requires an arrow.', start)
        const [x, y] = coordinates(2)
        if (variable) variable.position = { id: variable.name, x, y }
        else notes.push({ ...point, message: 'The arrow position was omitted.' })
      } else if (!variable) fail('Only pos is supported on an arrow.', start)
      else if (key === 'exposure' || key === 'e') variable.exposure = true
      else if (key === 'outcome' || key === 'o') variable.outcome = true
      else if (key === 'latent' || key === 'adjusted') variable[key] = true
      else fail('Unsupported variable property.', start)
      take(',')
    }
  }
  function declare(id: string, start: number): Declaration {
    if (
      !/\P{White_Space}/u.test(id) ||
      !id.isWellFormed() ||
      id.endsWith('\\') ||
      id === 'graph' ||
      id === 'node' ||
      Object.hasOwn(Object.prototype, id) ||
      /[\u0085\u2028\u2029]/.test(id)
    )
      fail('Invalid or reserved variable ID.', start)
    const known = declarations.get(id)
    if (known) return known
    if (declarations.size === 10_000) fail('The graph exceeds 10,000 variables.', start)
    const variable = { name: id, latent: false }
    declarations.set(id, variable)
    return variable
  }

  function connect(left: Set<string>, right: Set<string>, reverse: boolean, at: number) {
    if (!left.size || !right.size) return false
    if (left.size * right.size > 100_000 - arrows.length) fail('The graph exceeds 100,000 arrows.', at)
    for (const a of left)
      for (const b of right) {
        if (a === b) fail('A variable cannot point to itself.', at)
        const from = reverse ? b : a
        const to = reverse ? a : b
        const targets = locations.get(from) ?? new Map<string, number>()
        const known = targets.get(to)
        if (known !== undefined) fail('The graph repeats an arrow.', Math.max(known, at))
        locations.set(from, targets.set(to, at))
        arrows.push({ from, to })
      }
    return true
  }

  function group(depth: number): Set<string> {
    if (depth > 64) fail('Groups cannot nest more than 64 levels deep.')
    requireToken('{')
    const members = new Set<string>()
    let left: Set<string> | undefined
    let reverse = false
    let at = 0
    let hasArrow = false
    while (text[offset] !== '}') {
      let endpoint: Set<string>
      let variable: Declaration | undefined
      if (text[offset] === '{') endpoint = group(depth + 1)
      else {
        const start = offset
        const point = location(start)
        const id = name()
        if (text[offset] === '=') {
          if (left || id !== 'bb') fail('Only a bounding box assignment is supported.', start)
          coordinates(4)
          notes.push({ ...point, message: 'The graph bounding box was omitted.' })
          continue
        }
        variable = declare(id, start)
        endpoint = new Set([id])
      }
      for (const id of endpoint) members.add(id)
      if (left) hasArrow = connect(left, endpoint, reverse, at) || hasArrow
      else hasArrow = false

      // A bracket ends a chain. In X -> Y [pos=...] the position belongs to the arrow.
      if (text[offset] === '[') {
        if (!left && !variable) fail('A group cannot have properties.')
        requireToken('[')
        properties(left ? undefined : variable, hasArrow)
        left = undefined
      } else {
        if (['<->', '--', '<-@', '@'].some((token) => text.startsWith(token, offset)))
          fail('Only directed arrows are supported.')
        at = offset
        reverse = take('<-')
        left = reverse || take('->') ? endpoint : undefined
      }
    }
    if (left) fail('Expected a variable or group after the arrow.')
    take('}', depth > 0)
    return members
  }

  if (text.length > 1_000_000) fail('The text exceeds 1,000,000 UTF-16 code units.', 1_000_000)
  skip(false)
  if (!take('dag', false)) fail('Expected a dag block.')
  group(0)
  if (offset !== text.length) fail('Unexpected text after the dag block.')
  const variables = [...declarations.values()]
  try {
    return {
      graph: new Dag(variables, arrows),
      treatments: variables.filter((v) => v.exposure).map((v) => v.name),
      outcomes: variables.filter((v) => v.outcome).map((v) => v.name),
      adjusted: variables.filter((v) => v.adjusted).map((v) => v.name),
      positions: variables.flatMap((v) => v.position ?? []),
      notes,
    }
  } catch (error) {
    if (!(error instanceof CycleError)) throw error
    let last = 0
    for (const [i, from] of error.cycle.entries()) {
      const to = error.cycle[i + 1]
      if (to !== undefined) last = Math.max(last, locations.get(from)?.get(to) ?? 0)
    }
    return fail(error.message, last)
  }
}
