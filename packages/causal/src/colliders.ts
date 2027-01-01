import { Node } from './flow.ts'
import { routes, type Links } from './trails.ts'

export function colliders(graph: Links, path: readonly string[]): string[] {
  return path.filter((v, i) => {
    const before = path[i - 1]
    const after = path[i + 1]
    const parents = graph.parents(v)
    return before !== undefined && after !== undefined && parents.includes(before) && parents.includes(after)
  })
}

// A shorter open path can hide a second explanation. Also, the adjustment test hides the first
// arrow of a causal path. Look for a collider on the original graph in either case.
export function colliderTrails(
  graph: Links,
  first: string,
  second: string,
  given: readonly string[],
  findAll: boolean,
): {
  path: string[] | null
  activators: ReadonlyMap<string, string>
} {
  const marked = routes(graph, given, 'parents')
  const conditioned = new Set(given)
  const active: string[] = []
  let path: string[] | null = null
  for (const target of graph.variables) {
    if (target === first || target === second || !marked.has(target)) continue
    if (graph.parents(target).filter((v) => !conditioned.has(v)).length < 2) continue
    const candidate = through(target)
    if (candidate) {
      path ??= candidate
      active.push(target)
      if (!findAll) break
    }
  }
  return { path, activators: routes(graph, active, 'children') }

  // Find two routes into the collider that share no other variable. Otherwise a detour
  // leaving a path and returning to the same point could falsely implicate a collider.
  function through(target: string): string[] | null {
    const entries = new Map<string, Node>()
    const names = new Map<Node, string>()
    const exits = new Map<string, Node>()
    for (const v of graph.variables) {
      const entry = new Node()
      const exit = new Node()
      entry.connect(exit)
      entries.set(v, entry)
      exits.set(v, exit)
      names.set(entry, v)
    }
    for (const [v, exit] of exits) {
      // Upward moves require an unconditioned parent. Downward moves need a marked
      // child because we must eventually turn at an opened collider.
      for (const parent of graph.parents(v)) {
        if (parent !== target && !conditioned.has(parent)) visit(parent)
      }
      if (!conditioned.has(v)) {
        for (const child of graph.children(v)) if (marked.has(child)) visit(child)
      }
      function visit(next: string) {
        if (next === first || next === second) return
        exit.connect(entries.get(next) as Node)
      }
    }
    const end = entries.get(target) as Node
    if (!entries.get(first)?.send(end) || !entries.get(second)?.send(end)) return null
    return [...trace(first), target, ...trace(second).toReversed()]

    function trace(start: string) {
      const result: string[] = []
      let current = start
      while (current !== target) {
        result.push(current)
        const exit = exits.get(current) as Node
        const next = [...exit.edges].find(([entry, capacity]) => !capacity && names.get(entry) !== current)
        if (!next) throw new Error('Missing route into the collider.')
        current = names.get(next[0]) as string
      }
      return result
    }
  }
}
