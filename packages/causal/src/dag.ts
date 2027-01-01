import { totalEffect, type TotalEffectQuestion } from './adjustment.ts'
import { independencies, type IndependenceReport } from './separators.ts'
import { openTrail, routes, validateGiven } from './trails.ts'

export interface Variable {
  readonly name: string
  /** A latent variable can affect others but cannot be measured for adjustment. */
  readonly latent?: boolean
}

export interface Arrow {
  readonly from: string
  readonly to: string
}

/** A directed acyclic graph. Names are case-sensitive. */
export class Dag {
  readonly variables: readonly string[]
  readonly arrows: readonly Arrow[]
  /** Every parent precedes its children. */
  readonly topologicalOrder: readonly string[]
  readonly #latent = new Set<string>()
  readonly #parents = new Map<string, string[]>()
  readonly #children = new Map<string, string[]>()

  constructor(variables: readonly (string | Variable)[], arrows: readonly Arrow[]) {
    for (const v of variables) {
      if (v === undefined || v === null) throw new RangeError('Missing variable declaration.')
      const { name, latent } = typeof v === 'string' ? { name: v, latent: false } : v
      if (typeof name !== 'string' || !/\P{White_Space}/u.test(name) || this.#parents.has(name))
        throw new RangeError('Give each variable a distinct, nonblank name.')
      this.#parents.set(name, [])
      this.#children.set(name, [])
      if (latent) this.#latent.add(name)
    }
    this.variables = Object.freeze([...this.#parents.keys()])
    const seen = new Map<string, Set<string>>()
    this.arrows = Object.freeze(
      // Array.from visits empty slots, which map would leave in the graph.
      Array.from(arrows, (arrow) => {
        if (!arrow) throw new RangeError('Missing arrow declaration.')
        const { from, to } = arrow
        this.#checkPair(from, to)
        const targets = seen.get(from) ?? new Set<string>()
        if (targets.has(to)) throw new RangeError('The graph repeats an arrow.')
        seen.set(from, targets.add(to))
        this.#children.get(from)?.push(to)
        this.#parents.get(to)?.push(from)
        return Object.freeze({ from, to })
      }),
    )
    for (const list of this.#parents.values()) Object.freeze(list)
    for (const list of this.#children.values()) Object.freeze(list)
    // Use the growing order as a queue. Add each variable when the last parent leaves it.
    const remaining = new Map(this.variables.map((v) => [v, this.parents(v).length]))
    const order = this.variables.filter((v) => remaining.get(v) === 0)
    for (const v of order) {
      for (const child of this.children(v)) {
        const count = (remaining.get(child) ?? 0) - 1
        remaining.set(child, count)
        if (count === 0) order.push(child)
      }
    }
    if (order.length !== this.variables.length) throw new CycleError(this, remaining)
    this.topologicalOrder = Object.freeze(order)
    Object.freeze(this)
  }

  #checkPair(first: string, second: string): void {
    this.parents(first)
    this.parents(second)
    if (first === second) throw new RangeError('The endpoints must be distinct.')
  }

  isLatent(variable: string): boolean {
    this.parents(variable)
    return this.#latent.has(variable)
  }

  parents(variable: string): readonly string[] {
    const parents = this.#parents.get(variable)
    if (!parents) throw new RangeError('Unknown variable.')
    return parents
  }

  children(variable: string): readonly string[] {
    const children = this.#children.get(variable)
    if (!children) throw new RangeError('Unknown variable.')
    return children
  }

  ancestors(variable: string): readonly string[] {
    return [...routes(this, [variable], 'parents').keys()].slice(1)
  }

  descendants(variable: string): readonly string[] {
    return [...routes(this, [variable], 'children').keys()].slice(1)
  }

  canReach(first: string, second: string): boolean {
    this.#checkPair(first, second)
    return routes(this, [first], 'children').has(second)
  }

  /** Whether conditioning on the given variables blocks every path between the endpoints. */
  isDSeparated(first: string, second: string, given: readonly string[] = []): boolean {
    this.#checkPair(first, second)
    validateGiven(this, first, second, given)
    return openTrail(this, first, second, given) === null
  }

  totalEffect(treatment: string, outcome: string): TotalEffectQuestion {
    this.#checkPair(treatment, outcome)
    return totalEffect(this, treatment, outcome)
  }

  /** One smallest observed separating set per pair, in declaration order. */
  impliedIndependencies(maxResults: number): IndependenceReport {
    return independencies(this, maxResults)
  }
}

// The reader uses the cycle to locate the last offending arrow, excluding any branches off the cycle.
export class CycleError extends RangeError {
  readonly cycle: readonly string[]
  constructor(graph: Dag, remaining: Map<string, number>) {
    super('The graph contains a directed cycle.')
    const nextChild = new Map<string, number>()
    for (const start of graph.variables) {
      if (!remaining.get(start)) continue
      const path = [start]
      while (path.length) {
        const v = path.at(-1) as string
        const i = nextChild.get(v) ?? 0
        const next = graph.children(v)[i]
        if (next === undefined) {
          remaining.delete(v)
          path.pop()
        } else {
          nextChild.set(v, i + 1)
          if (!remaining.get(next)) continue
          if (nextChild.has(next)) {
            this.cycle = [...path.slice(path.indexOf(next)), next]
            return
          }
          path.push(next)
        }
      }
    }
    throw new Error('Expected a cycle among the unsorted variables.')
  }
}
