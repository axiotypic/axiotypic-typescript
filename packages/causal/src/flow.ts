// The remaining capacity of each edge includes any flow that a later search can take back.
// Splitting a variable into entry and exit nodes limits how many paths may pass through it.
export class Node {
  readonly edges: Map<Node, number> = new Map()

  connect(to: Node, capacity = 1): void {
    this.edges.set(to, capacity)
    to.edges.set(this, 0)
  }

  // Grow a set of reachable nodes, leaving earlier marks in place. On failure undo only this search.
  extend(reached: Set<Node>, stops: Set<Node>): boolean {
    if (reached.has(this)) return true
    const visited: Node[] = [this]
    reached.add(this)
    for (const v of visited) {
      for (const [next, capacity] of v.edges) {
        if (!capacity || reached.has(next)) continue
        if (stops.has(next)) {
          for (const added of visited) reached.delete(added)
          return false
        }
        reached.add(next)
        visited.push(next)
      }
    }
    return true
  }

  // Send one more unit along a shortest available path.
  send(end: Node): boolean {
    const previous = new Map<Node, Node>([[this, this]])
    for (const v of previous.keys()) {
      for (const [next, capacity] of v.edges) {
        if (!capacity || previous.has(next)) continue
        previous.set(next, v)
        if (next === end) {
          let to = end
          while (to !== this) {
            const from = previous.get(to) as Node
            from.edges.set(to, (from.edges.get(to) as number) - 1)
            to.edges.set(from, (to.edges.get(from) as number) + 1)
            to = from
          }
          return true
        }
      }
    }
    return false
  }
}
