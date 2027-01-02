import { Dag } from '@axiotypic/causal'

export interface Point {
  x: number
  y: number
}

export interface Variable extends Point {
  id: number
  name: string
  isMeasured: boolean
}

export interface Arrow {
  from: number
  to: number
  effect: number
}

export interface Study {
  variables: readonly Variable[]
  arrows: readonly Arrow[]
  cause: number | null
  outcome: number | null
  adjusted: readonly number[]
  people: number | null
  targetPercent: number | null
  lines?: number
}

export const maxVariables = 15
export const defaultEffect = 0.2
export const blank: Study = {
  variables: [],
  arrows: [],
  cause: null,
  outcome: null,
  adjusted: [],
  people: 150,
  targetPercent: 80,
}

export const tutoring: Study = {
  ...blank,
  variables: [
    { id: 0, name: 'Prior grade', isMeasured: true, x: 0.5, y: 0 },
    { id: 1, name: 'Exam version', isMeasured: true, x: 1, y: 0.02 },
    { id: 2, name: 'Distance', isMeasured: true, x: 0, y: 0.02 },
    { id: 3, name: 'Tutoring', isMeasured: true, x: 0.16, y: 0.37 },
    { id: 4, name: 'Practice', isMeasured: true, x: 0.5, y: 0.68 },
    { id: 5, name: 'Score', isMeasured: true, x: 0.84, y: 0.37 },
    { id: 6, name: 'Survey reply', isMeasured: true, x: 0.5, y: 1 },
  ],
  arrows: [
    { from: 0, to: 3, effect: 0.4 },
    { from: 2, to: 3, effect: -0.4 },
    { from: 3, to: 4, effect: 0.4 },
    { from: 0, to: 5, effect: 0.4 },
    { from: 1, to: 5, effect: 0.45 },
    { from: 4, to: 5, effect: 0.2 },
    { from: 3, to: 5, effect: 0.12 },
    { from: 3, to: 6, effect: 0.3 },
    { from: 5, to: 6, effect: 0.3 },
  ],
  cause: 3,
  outcome: 5,
  adjusted: [0, 1],
}

export function variable(study: Study, id: number): Variable {
  const found = study.variables.find((v) => v.id === id)
  if (!found) throw new RangeError('The graph refers to an unknown variable.')
  return found
}

// Use the whitespace and single-character casing rules of the .NET reader.
export function trimName(value: string) {
  let start = 0
  let end = value.length
  while (/\p{White_Space}/u.test(value.charAt(start))) start++
  while (end > start && /\p{White_Space}/u.test(value.charAt(end - 1))) end--
  return value.slice(start, end)
}

function nameKey(name: string) {
  return Array.from(name, (letter) => {
    // Ordinal comparison keeps dotless i and long s distinct from ASCII I and S,
    // and cannot expand one letter into several (for example sharp s into SS).
    if (letter === '\u0131' || letter === '\u017f') return letter
    const upper = letter.toUpperCase()
    return upper.length === letter.length ? upper : letter
  }).join('')
}

export function nameProblem(study: Study, id: number, value: string) {
  const name = trimName(value)
  if (!name) return 'Enter a name.'
  if (name.length > 40) return 'Enter up to 40 characters.'
  if (!name.isWellFormed() || /[\p{Cc}\u2028\u2029]/u.test(name)) return 'Enter a name on one line.'
  const key = nameKey(name)
  if (study.variables.some((v) => v.id !== id && nameKey(v.name) === key)) return 'Another variable has this name.'
  return null
}

export function inside(share: number) {
  return Number.isNaN(share) ? 0.5 : Math.min(1, Math.max(0, share))
}

export function addVariable(study: Study): Study {
  if (study.variables.length >= maxVariables) throw new RangeError('A graph can have up to 15 variables.')
  const id = Math.max(-1, ...study.variables.map((v) => v.id)) + 1
  let name = 'New variable'
  for (let n = 2; nameProblem(study, id, name); n++) name = 'New variable ' + n
  // Choose the point on a small grid farthest from the other boxes.
  let best = -Infinity
  let point = { x: 0.5, y: 0.5 }
  for (let x = 0; x <= 1; x += 0.125) {
    for (let y = 0; y <= 1; y += 0.125) {
      const distance = study.variables.length
        ? Math.min(...study.variables.map((v) => Math.hypot(1.6 * (v.x - x), v.y - y)))
        : -Math.hypot(x - 0.5, y - 0.5)
      if (distance > best) {
        best = distance
        point = { x, y }
      }
    }
  }
  return changeGraph(study, { variables: [...study.variables, { id, name, isMeasured: true, ...point }] })
}

export function updateVariable(study: Study, id: number, edit: Partial<Omit<Variable, 'id'>>): Study {
  const original = variable(study, id)
  const updated = { ...original, ...edit }
  updated.name = trimName(updated.name)
  const problem = nameProblem(study, id, updated.name)
  if (problem) throw new RangeError(problem)
  updated.x = inside(updated.x)
  updated.y = inside(updated.y)
  if (
    original.name === updated.name &&
    original.isMeasured === updated.isMeasured &&
    original.x === updated.x &&
    original.y === updated.y
  )
    return study
  return {
    ...study,
    variables: study.variables.map((v) => (v === original ? updated : v)),
    adjusted: updated.isMeasured ? study.adjusted : study.adjusted.filter((a) => a !== id),
  }
}

export function removeVariable(study: Study, id: number): Study {
  return changeGraph(study, {
    variables: study.variables.filter((v) => v.id !== id),
    arrows: study.arrows.filter((a) => a.from !== id && a.to !== id),
    cause: study.cause === id ? null : study.cause,
    outcome: study.outcome === id ? null : study.outcome,
    adjusted: study.adjusted.filter((a) => a !== id),
  })
}

export function missingEndpoint({ cause, outcome }: Study) {
  if (cause === null && outcome === null) return 'Choose the cause and the outcome.'
  if (cause === null) return 'Choose the cause.'
  if (outcome === null) return 'Choose the outcome.'
  return null
}

export function choose(study: Study, role: 'cause' | 'outcome', id: number | null): Study {
  if (id !== null) variable(study, id)
  const other = role === 'cause' ? 'outcome' : 'cause'
  return {
    ...study,
    [role]: id,
    [other]: id !== null && study[other] === id ? study[role] : study[other],
    adjusted: study.adjusted.filter((a) => a !== id),
  }
}

export function adjust(study: Study, ids: readonly number[]): Study {
  for (const id of ids)
    if (id === study.cause || id === study.outcome || !variable(study, id).isMeasured)
      throw new RangeError('Adjust only for measured variables other than the cause and outcome.')
  return { ...study, adjusted: study.variables.filter((v) => ids.includes(v.id)).map((v) => v.id) }
}

// A replacement must be checked without its old arrow. Return the actual path so the editor can explain a loop.
export function arrowProblem(study: Study, arrow: Arrow, replacing?: Arrow) {
  const { from, to, effect } = arrow
  variable(study, from)
  variable(study, to)
  if (from === to) return { message: 'An arrow needs two different variables.' }
  if (!(Math.abs(effect) <= 2)) return { message: 'Enter an effect from -2 to 2.' }
  const others = study.arrows.filter((a) => a !== replacing)
  if (others.some((a) => a.from === from && a.to === to)) return { message: 'This arrow already exists.' }
  const paths = new Map<number, number[]>([[to, [to]]])
  for (const [id, path] of paths) {
    if (id === from)
      return { message: 'This would make a loop. A cause must come before its effect.', loop: [...path, to] }
    for (const a of others) if (a.from === id && !paths.has(a.to)) paths.set(a.to, [...path, a.to])
  }
  return null
}

export function connect(study: Study, arrow: Arrow, replacing?: Arrow): Study {
  const problem = arrowProblem(study, arrow, replacing)
  if (problem) throw new RangeError(problem.message)
  if (replacing && replacing.from === arrow.from && replacing.to === arrow.to && replacing.effect === arrow.effect)
    return study
  return changeGraph(study, {
    arrows: replacing ? study.arrows.map((a) => (a === replacing ? arrow : a)) : [...study.arrows, arrow],
  })
}

// Study files name variables. Within the editor an ID remains stable through renames and moves.
export function toDag(study: Study) {
  return new Dag(
    study.variables.map((v) => ({ name: String(v.id), latent: !v.isMeasured })),
    study.arrows.map((a) => ({ from: String(a.from), to: String(a.to) })),
  )
}

export function checkChoice(study: Study) {
  const { cause, outcome } = study
  if (cause === null || outcome === null) return null
  const result = toDag(study).totalEffect(String(cause), String(outcome)).checkAdjustment(study.adjusted.map(String))
  const issue = result.diagnostics.find((d) => !d.isAdvisory) ?? result.diagnostics[0]
  if (!issue) return { valid: result.valid, message: 'This choice allows you to estimate the total effect.' }
  const name = (id: string) => variable(study, Number(id)).name
  const parts = [issue.message]
  if (issue.variables.length) parts.push('Variables: ' + issue.variables.map(name).join(', ') + '.')
  if (issue.path.length) {
    const path = issue.path.map((id, i) => {
      if (i === 0) return name(id)
      const forward = study.arrows.some((a) => a.from === Number(issue.path[i - 1]) && a.to === Number(id))
      return (forward ? ' → ' : ' ← ') + name(id)
    })
    parts.push('Path: ' + path.join('') + '.')
  }
  return { valid: result.valid, message: parts.join(' ') }
}

const columns = 3

// Put every child below its latest parent.
function graphLayers(study: Study): number[][] {
  const dag = toDag(study)
  const levels = new Map<string, number>()
  const layers: number[][] = []
  for (const id of dag.topologicalOrder) {
    const level = 1 + Math.max(-1, ...dag.parents(id).map((p) => levels.get(p) ?? 0))
    levels.set(id, level)
    const layer = layers[level] ?? []
    layer.push(Number(id))
    layers[level] = layer
  }
  return layers
}

// Match the Windows drawing height. Each layer can leave up to two empty places
// on its final line. Reserve that space so the height is independent of row order.
function fewestLines(study: Study, depth = graphLayers(study).length) {
  const count = study.variables.length
  const rows = Math.floor((count + (columns - 1) * depth) / columns)
  return Math.max(rows, 5 + Math.min(3, Math.max(0, count - 7)))
}

export function drawingSize(study: Study) {
  const layers = graphLayers(study)
  // Older files can have four boxes in a row. Use the graph structure so dragging
  // a box never changes the width while the pointer is moving.
  const columnsNeeded = Math.min(4, Math.max(0, ...layers.map((layer) => layer.length)))
  return { columnsNeeded, lines: study.lines ?? fewestLines(study, layers.length) }
}

// Keep only extra height. Older version 1 readers reject an unfamiliar field.
export function withLines(study: Study, requested: number): Study {
  const lines = Math.min(maxVariables, requested)
  if (lines > 0 && lines > fewestLines(study)) return { ...study, lines }
  const next = { ...study }
  delete next.lines
  return next
}

// Shrinking the canvas on an edit would move boxes together even with unchanged coordinates.
export function changeGraph(study: Study, changes: Partial<Study>): Study {
  return withLines({ ...study, ...changes }, study.lines ?? fewestLines(study))
}

export function arrange(study: Study): Study {
  if (study.variables.length < 2) return study.lines ? withLines(study, 0) : study
  const rows: number[][] = []
  for (const layer of graphLayers(study))
    for (let i = 0; i < layer.length; i += columns) rows.push(layer.slice(i, i + columns))
  const variables = study.variables.map((v) => {
    const row = rows.findIndex((r) => r.includes(v.id))
    const ids = rows[row] ?? []
    const x = ids.length > 1 ? ids.indexOf(v.id) / (ids.length - 1) : 0.5
    const y = rows.length > 1 ? row / (rows.length - 1) : 0.5
    return { ...v, x, y }
  })
  return withLines({ ...study, variables }, 0)
}
