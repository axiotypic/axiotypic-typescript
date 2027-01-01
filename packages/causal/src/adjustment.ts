import type { Arrow, Dag } from './dag.ts'
import { colliders, colliderTrails } from './colliders.ts'
import { checkLimit, Separators } from './separators.ts'
import { type Links, openTrail, route, routes, validateGiven } from './trails.ts'

export type AdjustmentCode =
  | 'LatentEndpoint'
  | 'NoAdjustmentSet'
  | 'LatentInput'
  | 'OpenBackDoor'
  | 'OpenedCollider'
  | 'BlockedCausalPath'
  | 'OutcomeDescendant'
  | 'MediatorDescendant'
  | 'NoCausalPath'
  | 'TreatmentDescendant'

export interface AdjustmentDiagnostic {
  readonly code: AdjustmentCode
  readonly message: string
  readonly isAdvisory: boolean
  /** Implicated variables, or possible observed blockers for an open back door. */
  readonly variables: readonly string[]
  /** Variables in traversal order. */
  readonly path: readonly string[]
  /** Arrows in path order, each pointing from parent to child. */
  readonly arrows: readonly Arrow[]
  /** One directed route from each collider on this path to the input that opens it. */
  readonly openingRoutes: readonly (readonly string[])[]
}

export interface AdjustmentCheck {
  readonly variables: readonly string[]
  readonly valid: boolean
  readonly diagnostics: readonly AdjustmentDiagnostic[]
}

export interface AdjustmentSets {
  readonly sets: readonly (readonly string[])[]
  readonly hasAdjustmentSet: boolean
  readonly isComplete: boolean
  readonly diagnostics: readonly AdjustmentDiagnostic[]
}

export interface TotalEffectQuestion {
  readonly treatment: string
  readonly outcome: string
  readonly isSupported: boolean
  checkAdjustment(adjusted?: readonly string[]): AdjustmentCheck
  hasAdjustmentSet(): boolean
  /** Enumerate sets from which no member can be removed. */
  minimalAdjustmentSets(maxResults: number): AdjustmentSets
  /** Parents of the outcome and mediators, excluding the treatment and forbidden variables. Null if unavailable. */
  optimalAdjustmentSet(): readonly string[] | null
}

// Remove just the first arrow on each directed path from the treatment to the outcome.
// Other arrows leaving the treatment can still be part of a biasing path.
function backDoorGraph(graph: Dag, treatment: string, toOutcome: ReadonlyMap<string, string>): Links {
  if (!toOutcome.has(treatment)) return graph
  const hidden = new Set(graph.children(treatment).filter((v) => toOutcome.has(v)))
  const children = graph.children(treatment).filter((v) => !hidden.has(v))
  return {
    variables: graph.variables,
    isLatent: (v) => graph.isLatent(v),
    parents: (v) => (hidden.has(v) ? graph.parents(v).filter((p) => p !== treatment) : graph.parents(v)),
    children: (v) => (v === treatment ? children : graph.children(v)),
  }
}

export function totalEffect(graph: Dag, treatment: string, outcome: string): TotalEffectQuestion {
  const fromTreatment = routes(graph, [treatment], 'children')
  const toOutcome = routes(graph, [outcome], 'parents')
  const backDoor = backDoorGraph(graph, treatment, toOutcome)
  const hasPath = toOutcome.has(treatment)
  const mediators = new Set(
    graph.variables.filter((v) => v !== treatment && v !== outcome && fromTreatment.has(v) && toOutcome.has(v)),
  )
  // Without a causal path, a descendant of the outcome can be needed to block a reversed chain.
  const fromOutcome = routes(graph, hasPath ? [outcome] : [], 'children')
  const fromMediator = routes(graph, mediators, 'children')
  const forbidden = new Set([...fromOutcome.keys(), ...fromMediator.keys()])
  const endpoints = [treatment, outcome]
  const hiddenEndpoints = endpoints.filter((v) => graph.isLatent(v))
  const isSupported = hiddenEndpoints.length === 0

  function endpointDiagnostics(): AdjustmentDiagnostic[] {
    if (!isSupported)
      return hiddenEndpoints.map((v) => finding('LatentEndpoint', [v], 'Choose a measured treatment and outcome.'))
    if (!hasPath)
      return [
        finding('NoCausalPath', [...endpoints], 'The graph implies zero total effect. Check the arrow directions.'),
      ]
    return []
  }

  function finding(
    code: AdjustmentCode,
    variables: string[],
    message: string,
    buildPath: () => string[] = () => [],
    openingRoutes: readonly string[][] = [],
  ): AdjustmentDiagnostic {
    // Build long paths only on request. Many inputs can share part of the same chain.
    return {
      code,
      variables,
      message,
      openingRoutes,
      isAdvisory: code === 'NoCausalPath' || code === 'TreatmentDescendant',
      get path() {
        return buildPath()
      },
      get arrows() {
        const path = buildPath()
        const arrows: Arrow[] = []
        for (const [i, to] of path.entries()) {
          const from = path[i - 1]
          if (from !== undefined) arrows.push(graph.parents(to).includes(from) ? { from, to } : { from: to, to: from })
        }
        return arrows
      },
    }
  }

  function checkAdjustment(adjusted: readonly string[] = []): AdjustmentCheck {
    validateGiven(graph, treatment, outcome, adjusted)
    const included = new Set(adjusted)
    const variables = graph.variables.filter((v) => included.has(v))
    const diagnostics = endpointDiagnostics()
    if (!isSupported) return { variables, valid: false, diagnostics }
    const descendants: string[] = []
    for (const v of variables) {
      if (graph.isLatent(v)) diagnostics.push(finding('LatentInput', [v], 'Only adjust for measured variables.'))
      else if (mediators.has(v))
        diagnostics.push(
          finding('BlockedCausalPath', [v], 'Remove this mediator to keep the indirect effect.', () => [
            ...route(v, fromTreatment).toReversed(),
            ...route(v, toOutcome).slice(1),
          ]),
        )
      else if (fromOutcome.has(v))
        diagnostics.push(
          finding('OutcomeDescendant', [v], 'Remove this result of the outcome.', () =>
            route(v, fromOutcome).toReversed(),
          ),
        )
      else if (fromMediator.has(v))
        diagnostics.push(
          finding('MediatorDescendant', [v], 'Remove this result of a mediator.', () =>
            route(v, fromMediator).toReversed(),
          ),
        )
      else if (fromTreatment.has(v)) descendants.push(v)
    }

    const witness = openTrail(backDoor, treatment, outcome, variables)
    let collider = witness && colliders(graph, witness).length ? witness : null
    const direct = collider ? openTrail(backDoor, treatment, outcome, variables, false) : witness
    if (direct) {
      const blockers = direct.filter((v) => v !== treatment && v !== outcome && !graph.isLatent(v) && !forbidden.has(v))
      const reversed = direct.every((v, i) => !i || graph.children(v).includes(direct[i - 1] as string))
      const cause = reversed ? 'The outcome can cause the treatment.' : 'A common cause leaves this path open.'
      const advice = blockers.length
        ? 'Try blocking it with a measured variable and check the set again.'
        : 'No eligible variable blocks it.'
      diagnostics.push(finding('OpenBackDoor', blockers, cause + ' ' + advice, () => direct))
    }

    let activators: ReadonlyMap<string, string> | undefined
    const findAll = descendants.length > 0 && variables.length > 1
    if (variables.length && (!collider || findAll) && (witness || variables.some((v) => forbidden.has(v)))) {
      const other = colliderTrails(graph, treatment, outcome, variables, findAll)
      collider ??= other.path
      if (findAll) activators = other.activators
    }
    if (collider) {
      const path = collider
      const turns = colliders(graph, path)
      const opened = routes(graph, turns, 'children')
      const toward = routes(graph, variables, 'parents')
      diagnostics.push(
        finding(
          'OpenedCollider',
          variables.filter((v) => opened.has(v)),
          'Adjusting for a common result or its descendant opens this path. Remove the listed inputs and check again.',
          () => path,
          turns.map((v) => route(v, toward)),
        ),
      )
    }
    for (const v of descendants) {
      if (!collider || activators?.has(v) === false)
        diagnostics.push(
          finding('TreatmentDescendant', [v], 'This variable follows the treatment. Check whether you need it.'),
        )
    }
    return { variables, valid: diagnostics.every((d) => d.isAdvisory), diagnostics }
  }

  const search = () => new Separators(backDoor, treatment, outcome, forbidden)
  return {
    treatment,
    outcome,
    isSupported,
    checkAdjustment,
    hasAdjustmentSet: () => isSupported && search().exists(),
    minimalAdjustmentSets(maxResults) {
      checkLimit(maxResults)
      const sets: string[][] = []
      const diagnostics = endpointDiagnostics()
      if (!isSupported) return { sets, diagnostics, hasAdjustmentSet: false, isComplete: false }
      const separators = search()
      if (maxResults === 0 && separators.exists())
        return { sets, diagnostics, hasAdjustmentSet: true, isComplete: false }
      for (const set of separators.minimal()) {
        if (sets.length === maxResults) return { sets, diagnostics, hasAdjustmentSet: true, isComplete: false }
        sets.push(set)
      }
      if (!sets.length)
        diagnostics.push(
          finding(
            'NoAdjustmentSet',
            [...endpoints],
            'No set of measured variables identifies the total effect by adjustment.',
          ),
        )
      return { sets, diagnostics, hasAdjustmentSet: sets.length > 0, isComplete: true }
    },
    optimalAdjustmentSet() {
      if (!isSupported || !hasPath) return null
      const parents = [outcome, ...mediators].flatMap((v) => graph.parents(v))
      const result = checkAdjustment(parents.filter((v) => v !== treatment && !forbidden.has(v)))
      return result.valid ? result.variables : null
    },
  }
}
