import type { AdjustmentDiagnostic } from '@axiotypic/causal'
import { frontDoor } from './front-door.ts'
import { adjust, changeGraph, missingEndpoint, toDag, variable, type Arrow, type Study } from './graph.ts'
import { linearModel, rounded, totalEffect } from './linear-model.ts'
import { regressionTest } from './regression.ts'

export const causalLevel = 0.025
export const peopleLimit = 100_000
export const smallestEffect = 1e-9

export function invalidQuestionFields(study: Study) {
  const { cause, outcome, people, targetPercent } = study
  const problems: (keyof Study)[] = []
  if (cause === null || cause === outcome || !variable(study, cause).isMeasured) problems.push('cause')
  if (outcome === null || cause === outcome || !variable(study, outcome).isMeasured) problems.push('outcome')
  if (people === null || !Number.isInteger(people) || people < 20 || people > peopleLimit) problems.push('people')
  if (targetPercent === null || !(targetPercent > causalLevel * 100 && targetPercent <= 99.9))
    problems.push('targetPercent')
  return problems
}

export function questionProblem(study: Study) {
  const missing = missingEndpoint(study)
  if (missing) return missing
  if (study.cause === study.outcome) return 'Choose a cause and a different outcome.'
  const [first] = invalidQuestionFields(study)
  if (first === 'cause' || first === 'outcome') return 'Measure both the cause and the outcome.'
  if (first === 'people') return 'Enter a whole number of people from 20 to 100,000.'
  if (first === 'targetPercent') return 'Enter a target above 2.5%, up to 99.9%.'
  return null
}

type Complete = Study & { cause: number; outcome: number; people: number; targetPercent: number }
export interface Choice {
  adjusted: number[]
  valid: boolean
  faults: readonly AdjustmentDiagnostic[]
  finds: number | null
  spread: number | null
  power: number | null
  peopleNeeded: number | null
}

export interface Remedy {
  measure: number[]
  randomize: Arrow[] | null
  choice: Choice
}

// Keep the latest names and positions, including moves since the worker returned.
export function applyRemedy(study: Study, remedy: Remedy) {
  return adjust(
    changeGraph(study, {
      variables: study.variables.map((v) => (remedy.measure.includes(v.id) ? { ...v, isMeasured: true } : v)),
      arrows: remedy.randomize ?? study.arrows,
    }),
    remedy.choice.adjusted,
  )
}

function rank(a: Choice, b: Choice) {
  const power = (c: Choice) => (c.valid ? rounded(c.power ?? 0, 1e12) : 0)
  return (
    Number(b.valid) - Number(a.valid) ||
    (a.peopleNeeded ?? peopleLimit + 1) - (b.peopleNeeded ?? peopleLimit + 1) ||
    power(b) - power(a) ||
    a.adjusted.length - b.adjusted.length
  )
}

function comparisons(study: Complete) {
  const { cause, outcome, people, targetPercent } = study
  const graph = toDag(study)
  const question = graph.totalEffect(String(cause), String(outcome))
  const order = graph.topologicalOrder.map(Number)
  const model = linearModel(study, order)
  const others = study.variables.filter((v) => v.id !== cause && v.id !== outcome)
  const candidates = others.filter((v) => v.isMeasured).map((v) => v.id)
  // Include both endpoints so the direct arrow also counts as an effect path.
  const fromCause = new Set([cause, ...graph.descendants(String(cause)).map(Number)])
  const toOutcome = new Set([outcome, ...graph.ancestors(String(outcome)).map(Number)])
  const toCause = new Set(graph.ancestors(String(cause)).map(Number))
  const measuredCauses = candidates.filter((id) => (toCause.has(id) || toOutcome.has(id)) && !fromCause.has(id))
  const inOrder = (ids: readonly number[]) => study.variables.filter((v) => ids.includes(v.id)).map((v) => v.id)
  // Choices with unrelated variables can give identical regressions. The number of people
  // and target are fixed for this comparison. Keep each choice's own graph diagnostics.
  const estimates = new Map<string, Pick<Choice, 'power' | 'peopleNeeded'>>()

  function compare(ids: readonly number[]): Choice {
    const adjusted = inOrder(ids)
    const { valid, diagnostics } = question.checkAdjustment(adjusted.map(String))
    const faults = diagnostics.filter((d) => !d.isAdvisory)
    const fit = model.regress?.(cause, outcome, adjusted)
    if (!fit) return { adjusted, valid, faults, finds: null, spread: null, power: null, peopleNeeded: null }
    const { finds, spread } = fit
    const key = [adjusted.length, finds, spread, valid].join(':')
    let estimate = estimates.get(key)
    if (!estimate) {
      const test = regressionTest(spread, adjusted.length, finds < 0 ? 'Less' : 'Greater', causalLevel)
      const power = test.getPower(people, finds)
      // Even a precise estimate can be biased. Only the graph can decide whether the choice works.
      const peopleNeeded =
        valid && Math.abs(finds) > smallestEffect ? test.findSize(targetPercent / 100, finds, peopleLimit).size : null
      estimate = { power, peopleNeeded }
      estimates.set(key, estimate)
    }
    return { adjusted, valid, faults, finds, spread, ...estimate }
  }

  function recommendedSets() {
    const minimal = question.minimalAdjustmentSets(50).sets.map((set) => set.map(Number))
    const optimal = question.optimalAdjustmentSet()
    if (optimal) minimal.push(optimal.map(Number))
    minimal.push(measuredCauses)
    return minimal
  }

  function choices() {
    if (candidates.length <= 10)
      return Array.from({ length: 2 ** candidates.length }, (_value, mask) =>
        compare(candidates.filter((_, i) => mask & (1 << i))),
      ).toSorted(rank)
    // Include the current selection even if none of the search rules would propose it.
    const useful = [...candidates.map((id) => [id]), [], study.adjusted, ...recommendedSets()]
    const distinct = new Map(useful.map((set) => [inOrder(set).join(','), set]))
    return [...distinct.values()].map(compare).toSorted(rank)
  }

  function remedies() {
    const hidden = others.filter((v) => !v.isMeasured).map((v) => v.id)
    const results: Remedy[] = []
    function consider(measure: number[], randomize: Arrow[] | null) {
      const revised = {
        ...study,
        arrows: randomize ?? study.arrows,
        variables: study.variables.map((v) => (measure.includes(v.id) ? { ...v, isMeasured: true } : v)),
      }
      const trial = comparisons(revised)
      if (!model.problem && trial.impossible) return
      const best = trial.recommendedSets().map(trial.compare).toSorted(rank)[0]
      if (best?.valid) results.push({ measure, randomize, choice: best })
    }
    for (const id of hidden) consider([id], null)
    if (!results.length && hidden.length > 1) consider(hidden, null)
    const arrows = model.randomize?.(cause)
    if (arrows) consider([], arrows)
    return results
  }

  function analyzeAll() {
    const rows = choices()
    const current = rows.find(
      (c) => c.adjusted.length === study.adjusted.length && c.adjusted.every((id) => study.adjusted.includes(id)),
    )
    if (!current) throw new Error('The selected adjustment is missing.')
    const hasAnswer = question.hasAdjustmentSet()
    const predictions = graph.impliedIndependencies(100)
    const obstacle = hasAnswer ? null : compare(measuredCauses)
    const faults = obstacle?.faults ?? current.faults
    const fault =
      faults.find((d) => d.code === 'OpenBackDoor' && (!obstacle || !d.variables.length)) ??
      faults.find((d) => d.code === 'OpenedCollider') ??
      faults[0] ??
      null
    const effectArrows = study.arrows.filter((a) => fromCause.has(a.from) && toOutcome.has(a.to))
    return {
      cause,
      outcome,
      people,
      targetPercent,
      effect: model.problem ? null : totalEffect(order, study.arrows, cause, outcome),
      impossible: model.problem,
      effectArrows,
      fault,
      current,
      hasAnswer,
      frontDoor: hasAnswer ? null : frontDoor(graph, cause, outcome, model),
      choices: rows,
      choiceCount: 2 ** candidates.length,
      remedies: hasAnswer ? [] : remedies(),
      predictions: predictions.statements.map((p) => ({
        first: Number(p.first),
        second: Number(p.second),
        given: inOrder(p.given.map(Number)),
      })),
      hasAllPredictions: predictions.isComplete,
    }
  }
  return { compare, recommendedSets, analyzeAll, impossible: model.problem }
}

export function analyze(study: Study) {
  const problem = questionProblem(study)
  if (problem) throw new RangeError(problem)
  adjust(study, study.adjusted)
  return comparisons(study as Complete).analyzeAll()
}

export type Analysis = ReturnType<typeof analyze>
