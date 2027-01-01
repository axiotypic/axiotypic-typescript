import type { Dag } from './dag.ts'

export type Links = Pick<Dag, 'variables' | 'parents' | 'children' | 'isLatent'>

export function validateGiven(graph: Links, first: string, second: string, given: readonly string[]): void {
  for (const v of given) {
    graph.parents(v)
    if (v === first || v === second) throw new RangeError('Exclude both endpoints from the conditioning set.')
  }
}

// Breadth first, with each variable pointing one step closer to the nearest root.
export function routes(graph: Links, roots: Iterable<string>, direction: 'children' | 'parents'): Map<string, string> {
  const previous = new Map<string, string>()
  for (const v of roots) previous.set(v, v)
  for (const v of previous.keys()) {
    for (const next of graph[direction](v)) if (!previous.has(next)) previous.set(next, v)
  }
  return previous
}

export function route(start: string, previous: ReadonlyMap<string, string>): string[] {
  const path = [start]
  let current = start
  while (previous.get(current) !== current) {
    const next = previous.get(current)
    if (next === undefined) throw new Error('Missing route to a root.')
    path.push(next)
    current = next
  }
  return path
}

interface Arrival {
  variable: string
  forward: boolean
  previous: Arrival | null
}

// A path can leave the same variable in different directions depending on which way it entered.
// Mark each arrival once. A turn between two arrowheads needs a conditioned node at or below the turn.
export function openTrail(
  graph: Links,
  first: string,
  second: string,
  given: readonly string[],
  allowColliders = true,
): string[] | null {
  const marked = routes(graph, given, 'parents')
  const fromChild = new Set([first])
  const fromParent = new Set<string>()
  const queue: Arrival[] = [{ variable: first, forward: false, previous: null }]
  for (const current of queue) {
    const v = current.variable
    if (v === second) {
      const path: string[] = []
      for (let step: Arrival | null = current; step; step = step.previous) path.push(step.variable)
      return path.toReversed()
    }
    const conditioned = marked.get(v) === v
    if (current.forward ? allowColliders && marked.has(v) : !conditioned) {
      for (const parent of graph.parents(v))
        if (!fromChild.has(parent)) {
          fromChild.add(parent)
          queue.push({ variable: parent, forward: false, previous: current })
        }
    }
    if (!conditioned) {
      for (const child of graph.children(v))
        if (!fromParent.has(child)) {
          fromParent.add(child)
          queue.push({ variable: child, forward: true, previous: current })
        }
    }
  }
  return null
}
