import { Node } from './flow.ts'
import { type Links, routes } from './trails.ts'

export interface IndependenceStatement {
  readonly first: string
  readonly second: string
  readonly given: readonly string[]
}

export interface IndependenceReport {
  readonly statements: readonly IndependenceStatement[]
  readonly isComplete: boolean
}

export function checkLimit(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Use a nonnegative integer result limit.')
}

// For a minimal separator only the endpoints and their ancestors matter. In this subgraph join
// each child to its parents and join those parents to one another (the moral graph).
// Visit a family once per search, instead of storing every pair of its members.
export class Separators {
  readonly #graph: Links
  readonly #first: string
  readonly #second: string
  readonly #ancestors: Set<string>
  readonly #eligible: Set<string>

  constructor(graph: Links, first: string, second: string, forbidden?: ReadonlySet<string>) {
    this.#graph = graph
    this.#first = first
    this.#second = second
    this.#ancestors = new Set(routes(graph, [first, second], 'parents').keys())
    this.#eligible = new Set(
      graph.variables.filter(
        (v) => v !== first && v !== second && this.#ancestors.has(v) && !graph.isLatent(v) && !forbidden?.has(v),
      ),
    )
  }

  #reach(start: string, stop: ReadonlySet<string>): Set<string> {
    const reached = new Set([start])
    const joined = new Set<string>()
    const graph = this.#graph
    const ancestors = this.#ancestors
    for (const v of reached) {
      if (stop.has(v)) continue
      join(v)
      for (const child of graph.children(v)) join(child)
    }
    return reached

    function join(child: string) {
      if (!ancestors.has(child) || joined.has(child)) return
      joined.add(child)
      reached.add(child)
      for (const parent of graph.parents(child)) reached.add(parent)
    }
  }

  exists(): boolean {
    return !this.#reach(this.#first, this.#eligible).has(this.#second)
  }

  // Stop at the first eligible members from each side. The second pass removes redundant members.
  #closest(allowed: Set<string>, required: Set<string>): string[] | null {
    const near = this.#reach(this.#first, allowed)
    if (near.has(this.#second)) return null
    const boundary = new Set([...allowed].filter((v) => near.has(v)))
    const far = this.#reach(this.#second, boundary)
    for (const v of required) if (!boundary.has(v) || !far.has(v)) return null
    return [...this.#eligible].filter((v) => boundary.has(v) && far.has(v))
  }

  // Branch on the first member missing from the next solution. Require all earlier members.
  // Keep the decisions on a stack so a limit can stop the search even for many independent paths.
  *minimal(): Generator<string[]> {
    const allowed = new Set(this.#eligible)
    const required = new Set<string>()
    const decisions: string[] = []
    while (true) {
      const cut = this.#closest(allowed, required)
      if (cut) {
        yield cut
        for (const v of cut)
          if (!required.has(v)) {
            required.add(v)
            decisions.push(v)
          }
      }
      let next = decisions.at(-1)
      while (next !== undefined && !required.has(next)) {
        allowed.add(next)
        decisions.pop()
        next = decisions.at(-1)
      }
      if (next === undefined) return
      required.delete(next)
      allowed.delete(next)
    }
  }

  // A smallest set of observed variables cutting all paths has the size of a maximum flow.
  // Each observed variable can carry one unit. Latent variables and family links never fill.
  smallest(): string[] {
    const nodes = new Map<string, { entry: Node; exit: Node }>()
    const capacity = this.#ancestors.size
    for (const v of this.#ancestors) {
      const entry = new Node()
      const exit = new Node()
      entry.connect(exit, this.#eligible.has(v) ? 1 : capacity)
      nodes.set(v, { entry, exit })
    }
    for (const child of this.#ancestors) {
      const family = new Node()
      for (const v of [child, ...this.#graph.parents(child)]) {
        const pair = nodes.get(v)
        if (pair) {
          pair.exit.connect(family, capacity)
          family.connect(pair.entry, capacity)
        }
      }
    }
    const start = nodes.get(this.#first)?.exit
    const end = nodes.get(this.#second)?.entry
    if (!start || !end) throw new Error('Missing separator endpoint.')
    let size = 0
    while (start.send(end)) size++

    // Break ties by declaration order. A variable can join the cut if we can keep its entry
    // on the reachable side and its exit outside, respecting all earlier choices.
    const selected: string[] = []
    const reached = new Set<Node>()
    const stops = new Set([end])
    start.extend(reached, stops)
    for (const v of this.#eligible) {
      if (selected.length === size) break
      const pair = nodes.get(v)
      if (pair?.entry.edges.get(pair.exit) !== 0 || reached.has(pair.exit)) continue
      stops.add(pair.exit)
      if (pair.entry.extend(reached, stops)) selected.push(v)
      else stops.delete(pair.exit)
    }
    return selected
  }
}

// Without conditioning, an open path goes up to a common ancestor and down again.
// If all internal variables are latent, no observed set can block this path.
function connected(graph: Links, first: string, latentOnly: boolean): Set<string> {
  const reached = new Set([first])
  for (const way of ['parents', 'children'] as const) {
    for (const v of reached) {
      if (v !== first && latentOnly && !graph.isLatent(v)) continue
      for (const next of graph[way](v)) reached.add(next)
    }
  }
  return reached
}

export function independencies(graph: Links, maxResults: number): IndependenceReport {
  checkLimit(maxResults)
  const observed = graph.variables.filter((v) => !graph.isLatent(v))
  const statements: IndependenceStatement[] = []
  for (const [i, first] of observed.entries()) {
    const joined = connected(graph, first, true)
    let unblocked: Set<string> | undefined
    for (const second of observed.slice(i + 1)) {
      if (joined.has(second)) continue
      unblocked ??= connected(graph, first, false)
      const pair = unblocked.has(second) ? new Separators(graph, first, second) : null
      if (pair && !pair.exists()) continue
      if (statements.length === maxResults) return { statements, isComplete: false }
      statements.push({ first, second, given: pair?.smallest() ?? [] })
    }
  }
  return { statements, isComplete: true }
}
