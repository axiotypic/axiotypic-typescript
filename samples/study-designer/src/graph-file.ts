import { readDagitty } from '@axiotypic/causal'
import {
  adjust,
  arrange,
  blank,
  defaultEffect,
  inside,
  maxVariables,
  nameProblem,
  toDag,
  trimName,
  variable,
  withLines,
  type Study,
  type Variable,
} from './graph.ts'

const format = 'study-designer-causal-graph'
export const maxBytes = 1_000_000

export function writeGraph(study: Study): string {
  const nameOf = (id: number) => variable(study, id).name
  return JSON.stringify(
    {
      format,
      version: 1,
      variables: study.variables.map(({ name, isMeasured, x, y }) => ({ name, isMeasured, x, y })),
      arrows: study.arrows.map(({ from, to, effect }) => ({ from: nameOf(from), to: nameOf(to), effect })),
      adjusted: study.adjusted.map(nameOf),
      cause: study.cause === null ? undefined : nameOf(study.cause),
      outcome: study.outcome === null ? undefined : nameOf(study.outcome),
      people: study.people ?? undefined,
      targetPercent: study.targetPercent ?? undefined,
      lines: study.lines,
    },
    null,
    2,
  )
}

function invalid(): never {
  throw new SyntaxError('Expected a version 1 Study Designer graph. Check the fields and their types.')
}

// JSON.parse checks the syntax but discards repeated keys. Scan the original tokens before using
// its result. Decode each key so "name" and its equivalent with a Unicode escape compare equal.
function parseStudy(text: string): unknown {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return invalid()
  }
  const stack: Set<string>[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') stack.push(new Set())
    else if (text[i] === '}') stack.pop()
    else if (text[i] === '"') {
      const start = i
      while (text[++i] !== '"') if (text[i] === '\\') i++
      let next = i + 1
      while (/\s/.test(text.charAt(next))) next++
      if (text[next] !== ':') continue
      const key = JSON.parse(text.slice(start, i + 1)) as string
      const object = stack.at(-1)
      if (object?.has(key)) throw new SyntaxError('The graph contains a duplicate field.')
      object?.add(key)
      // The Windows reader rejects decimal and exponent notation for integer fields.
      if (key === 'lines' && !/^\s*(?:-?\d+|null)\s*[,}]/.test(text.slice(next + 1))) invalid()
      if (key === 'version' && !/^\s*-?\d+\s*[,}]/.test(text.slice(next + 1))) invalid()
    }
  }
  return value
}

function fields(value: unknown, allowed: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    invalid()
  return value as Record<string, unknown>
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) invalid()
  return value
}
function number(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid()
  return value
}

// parseStudy has already checked that version and lines use integer notation.
function int32(value: unknown) {
  const result = number(value)
  if (result < -2147483648 || result > 2147483647) invalid()
  return result
}

function readStudy(text: string): Study {
  const data = fields(parseStudy(text), [
    'format',
    'version',
    'variables',
    'arrows',
    'adjusted',
    'cause',
    'outcome',
    'people',
    'targetPercent',
    'lines',
  ])
  if (data['format'] !== format) invalid()
  if (int32(data['version']) !== 1)
    throw new SyntaxError('Unsupported graph version. Open a version 1 Study Designer graph.')
  const lines = data['lines'] == null ? 0 : int32(data['lines'])
  const ids = new Map<string, number>()
  const variables = list(data['variables']).map((item, id) => {
    const { name, isMeasured, x, y } = fields(item, ['name', 'isMeasured', 'x', 'y'])
    if (typeof name !== 'string' || typeof isMeasured !== 'boolean') invalid()
    ids.set(name, id)
    return { id, name, isMeasured, x: inside(number(x)), y: inside(number(y)) }
  })
  function ref(name: unknown) {
    if (typeof name !== 'string') invalid()
    const id = ids.get(name)
    if (id === undefined) throw new RangeError('The graph refers to an unknown variable.')
    return id
  }
  const arrows = list(data['arrows']).map((item) => {
    const { from, to, effect } = fields(item, ['from', 'to', 'effect'])
    return { from: ref(from), to: ref(to), effect: number(effect) }
  })
  return {
    lines,
    variables,
    arrows,
    adjusted: list(data['adjusted']).map(ref),
    cause: data['cause'] == null ? null : ref(data['cause']),
    outcome: data['outcome'] == null ? null : ref(data['outcome']),
    people: data['people'] == null ? null : number(data['people']),
    targetPercent: data['targetPercent'] == null ? null : number(data['targetPercent']),
  }
}

function importDagitty(text: string) {
  const { graph, positions, treatments, outcomes, adjusted } = readDagitty(text)
  if (!graph.variables.length) throw new RangeError('The DAGitty graph is empty.')
  if (graph.variables.length > maxVariables) throw new RangeError('A graph can have up to 15 variables.')
  const placed = positions.length === graph.variables.length
  function fit(axis: 'x' | 'y', name: string) {
    const values = positions.map((p) => p[axis])
    const min = Math.min(...values)
    const span = Math.max(...values) - min
    const point = positions.find((p) => p.id === name)
    return placed && point && span > 0 && Number.isFinite(span) ? (point[axis] - min) / span : 0.5
  }
  const idOf = (name: string) => graph.variables.indexOf(name)
  const notes = ['DAGitty files have no effects. Each arrow starts at 0.2 until you change it.']
  function endpoint(role: 'cause' | 'outcome', names: readonly string[], opposite: readonly string[]) {
    // Reserve a sole endpoint before counting choices for the other role. If both
    // roles have just the same variable, the usual distinctness check still applies.
    const reserved = opposite.length === 1 ? opposite[0] : undefined
    const choices = names.length > 1 ? names.filter((name) => name !== reserved) : names
    if (choices.length < names.length) {
      const other = role === 'cause' ? 'outcome' : 'cause'
      notes.push(`The file marks ${reserved} as both cause and outcome. The planner used ${reserved} as the ${other}.`)
    }
    if (choices.length > 1) {
      const candidates = new Intl.ListFormat('en-US').format(choices)
      notes.push(`The possible ${role}s are ${candidates}. The planner uses one ${role} at a time.`)
      if (role === 'cause') notes.push('It cannot estimate their joint effect.')
    }
    return choices.length === 1 && choices[0] !== undefined ? idOf(choices[0]) : null
  }
  const study = {
    ...blank,
    variables: graph.variables.map((name, id) => ({
      id,
      name,
      isMeasured: !graph.isLatent(name),
      x: fit('x', name),
      y: fit('y', name),
    })),
    arrows: graph.variables.flatMap((name, from) =>
      graph.children(name).map((child) => ({ from, to: idOf(child), effect: defaultEffect })),
    ),
    cause: endpoint('cause', treatments, outcomes),
    outcome: endpoint('outcome', outcomes, treatments),
    adjusted: adjusted.map(idOf),
  }
  return { study: placed ? study : arrange(study), note: notes.join(' ') }
}

export function readGraph(text: string) {
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes)
    throw new RangeError('The graph file exceeds 1,000,000 bytes.')
  const { study: raw, note } = text.trimStart().startsWith('{')
    ? { study: readStudy(text), note: null }
    : importDagitty(text)
  if (raw.variables.length > maxVariables) throw new RangeError('A graph can have up to 15 variables.')
  const variables: Variable[] = raw.variables.map((v) => ({ ...v, name: trimName(v.name) }))
  const study = { ...raw, variables }
  for (const v of variables) {
    const problem = nameProblem(study, v.id, v.name)
    if (problem) throw new RangeError(problem)
  }
  if (study.cause !== null && study.cause === study.outcome)
    throw new RangeError('Choose different variables for cause and outcome.')
  if (study.arrows.some((a) => Math.abs(a.effect) > 2)) throw new RangeError('Enter an effect from -2 to 2.')
  toDag(study)
  return {
    study: withLines(adjust(study, study.adjusted), study.lines ?? 0),
    note,
  }
}
