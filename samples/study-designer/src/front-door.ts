import { Dag } from '@axiotypic/causal'
import type { linearModel } from './linear-model.ts'

function smallestSet(graph: Dag, cause: string, outcome: string) {
  if (!graph.canReach(cause, outcome) || graph.children(cause).includes(outcome)) return null

  const variables = graph.variables.map((name) => ({ name, latent: graph.isLatent(name) }))
  function withoutOutgoing(ids: string[]) {
    return new Dag(
      variables,
      graph.arrows.filter((arrow) => !ids.includes(arrow.from)),
    )
  }

  // Only ancestors of the outcome can intercept a causal path or help block a back door.
  // After cutting the cause's outgoing arrows, no open path to a member may remain.
  const ancestors = graph.ancestors(outcome)
  const cutCause = withoutOutgoing([cause])
  const candidates = graph.variables.filter(
    (id) => id !== cause && !graph.isLatent(id) && ancestors.includes(id) && cutCause.isDSeparated(cause, id),
  )
  if (withoutOutgoing(candidates).canReach(cause, outcome)) return null

  // The editor allows 15 variables including the endpoints. As in the .NET sample,
  // try smaller sets first and break ties by the bit mask in declaration order.
  const sets = Array.from({ length: 2 ** candidates.length - 1 }, (_value, i) =>
    candidates.filter((_, bit) => (i + 1) & (1 << bit)),
  ).toSorted((a, b) => a.length - b.length)
  for (const set of sets) {
    // Every causal path must go through the set. Cut the whole set together when
    // testing whether the cause blocks its back doors to the outcome.
    const cut = withoutOutgoing(set)
    if (!cut.canReach(cause, outcome) && set.every((id) => cut.isDSeparated(id, outcome, [cause])))
      return set.map(Number)
  }
  return null
}

export function frontDoor(graph: Dag, cause: number, outcome: number, model: ReturnType<typeof linearModel>) {
  const set = smallestSet(graph, String(cause), String(outcome))
  if (!set) return null
  const descendants = new Set(graph.descendants(String(cause)).map(Number))
  const carriers = set.filter((id) => descendants.has(id))
  const others = set.filter((id) => !descendants.has(id))
  const steps = []
  for (const carrier of carriers) {
    // Each outcome coefficient comes from the same joint regression, including
    // members that block a back door but carry none of the effect.
    const fromCause = model.regress?.(cause, carrier, [])?.finds
    const adjusted = [cause, ...set.filter((id) => id !== carrier)]
    const toOutcome = model.regress?.(carrier, outcome, adjusted)?.finds
    if (fromCause === undefined || toOutcome === undefined) return { carriers, others, steps: [], finds: null }
    steps.push({ carrier, fromCause, toOutcome })
  }
  const finds = steps.reduce((sum, step) => sum + step.fromCause * step.toOutcome, 0)
  return { carriers, others, steps, finds }
}
