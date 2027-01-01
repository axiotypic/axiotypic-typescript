import { chainCount, drawCount, energyRatio } from './diagnostics.ts'
import { model, type Prior, type Scores, type Vector } from './model.ts'
import { randomSource } from './random.ts'

const warmup = 500
const maxDepth = 10
const coordinates = [0, 1, 2] as const
type Random = ReturnType<typeof randomSource>
type Model = ReturnType<typeof model>

interface State {
  position: Vector
  momentum: Vector
  gradient: Vector
  energy: number
}

interface Tree {
  left: State
  right: State
  selected: State
  logWeight: number
}

function turns(left: State, right: State) {
  let start = 0
  let end = 0
  for (const i of coordinates) {
    const delta = right.position[i] - left.position[i]
    start += delta * left.momentum[i]
    end += delta * right.momentum[i]
  }
  return !(start > 0 && end > 0)
}

function chain(evaluate: Model, random: Random, parameters: Float64Array[], offset: number) {
  const two = parameters.length === 3
  const energies = new Float64Array(drawCount)
  const { normal, uniform } = random
  const mass: Vector = [1, 1, two ? 1 : 0] // Diagonal inverse mass. Zero freezes the unused center.
  const initial = () => uniform() * 4 - 2
  let position: Vector = [initial(), initial(), two ? initial() : 0]
  let selectedEnergy = 0
  let steps = 0
  let divergences = 0
  let depthHits = 0

  function state(q: Vector, p: Vector, half: number): State {
    const { logDensity, gradient } = evaluate(q)
    let energy = -logDensity
    for (const i of coordinates) {
      p[i] += half * gradient[i]
      energy += 0.5 * mass[i] * p[i] ** 2
    }
    return { position: q, momentum: p, energy, gradient }
  }

  function start() {
    const momentum: Vector = [0, 0, 0]
    for (const i of coordinates) if (mass[i]) momentum[i] = normal() / Math.sqrt(mass[i])
    return state(position, momentum, 0)
  }

  function leapfrog(from: State, step: number) {
    const q: Vector = [0, 0, 0]
    const p: Vector = [0, 0, 0]
    for (const i of coordinates) {
      p[i] = from.momentum[i] + 0.5 * step * from.gradient[i]
      q[i] = from.position[i] + step * mass[i] * p[i]
    }
    return state(q, p, step / 2)
  }

  function initialStep() {
    const origin = start()
    let step = 1
    let increase: boolean | undefined
    for (let i = 0; i < 60; i++) {
      const error = leapfrog(origin, step).energy - origin.energy
      const accepted = Number.isFinite(error) && error < Math.LN2
      increase ??= accepted
      if (increase !== accepted) return Number.isFinite(error) ? step : step / 2
      step *= increase ? 2 : 0.5
    }
    throw new Error('Could not find a starting step.')
  }

  function transition(step: number, keep: boolean) {
    const origin = start()
    let acceptance = 0
    const before = steps

    // Use the same multinomial selection and three turn checks as NutsTrajectory.
    function join(first: Tree, second: Tree, forward: boolean, doubling: boolean) {
      const a = forward ? first : second
      const b = forward ? second : first
      const turn = turns(a.left, b.right) || turns(a.left, b.left) || turns(a.right, b.right)
      const peak = Math.max(first.logWeight, second.logWeight)
      const left = Math.exp(first.logWeight - peak)
      const right = Math.exp(second.logWeight - peak)
      const probability = doubling ? Math.exp(Math.min(0, second.logWeight - first.logWeight)) : right / (left + right)
      const selected = (doubling || !turn) && uniform() < probability ? second.selected : first.selected
      return { left: a.left, right: b.right, selected, logWeight: peak + Math.log(left + right), turn }
    }

    function grow(edge: State, depth: number, forward: boolean): Tree | null {
      if (depth === 0) {
        steps++
        const next = leapfrog(edge, forward ? step : -step)
        const error = next.energy - origin.energy
        if (!Number.isFinite(error) || error > 1000) {
          if (keep) divergences++
          return null
        }
        acceptance += Math.exp(Math.min(0, -error))
        return { left: next, right: next, selected: next, logWeight: -error }
      }
      const first = grow(edge, depth - 1, forward)
      if (!first) return null
      const second = grow(forward ? first.right : first.left, depth - 1, forward)
      if (!second) return null
      const joined = join(first, second, forward, false)
      return joined.turn ? null : joined
    }

    let tree: Tree = { left: origin, right: origin, selected: origin, logWeight: 0 }
    for (let depth = 0; depth < maxDepth; depth++) {
      const forward = uniform() < 0.5
      const extension = grow(forward ? tree.right : tree.left, depth, forward)
      if (!extension) break
      // A turn inside the extension invalidates it. A turn across a completed doubling only stops further growth.
      const joined = join(tree, extension, forward, true)
      tree = joined
      if (joined.turn) break
      if (keep && depth + 1 === maxDepth) depthHits++
    }
    position = tree.selected.position
    selectedEnergy = tree.selected.energy
    return acceptance / (steps - before)
  }

  const begin = performance.now()
  let step = initialStep()
  let center = Math.log(10 * step)
  let average = 0
  let error = 0
  let sinceUpdate = 0
  // Learn a diagonal mass from the positions in each window, leaving 50 steps to tune the final step size.
  const mean: Vector = [0, 0, 0]
  const squares: Vector = [0, 0, 0]
  let count = 0
  for (let n = 1; n <= warmup; n++) {
    const acceptance = transition(step, false)
    if (n > 75 && n <= 450) {
      count++
      for (const i of coordinates) {
        const delta = position[i] - mean[i]
        mean[i] += delta / count
        squares[i] += delta * (position[i] - mean[i])
      }
      if (n === 100 || n === 150 || n === 250 || n === 450) {
        for (const i of coordinates) {
          if (mass[i]) mass[i] = ((count * squares[i]) / (count - 1) + 0.005) / (count + 5)
        }
        mean.fill(0)
        squares.fill(0)
        count = 0
        step = initialStep()
        center = Math.log(10 * step)
        average = error = sinceUpdate = 0
        continue
      }
    }
    // Dual averaging targets a mean acceptance of 0.9.
    sinceUpdate++
    error += 0.9 - acceptance
    const logStep = center - (Math.sqrt(sinceUpdate) * error) / (0.05 * (sinceUpdate + 10))
    average += sinceUpdate ** -0.75 * (logStep - average)
    step = Math.exp(logStep)
  }
  const tuned = performance.now()
  const warmupSteps = steps
  step = Math.exp(average)
  for (let i = 0; i < drawCount; i++) {
    transition(step, true)
    for (const j of coordinates) {
      const draws = parameters[j]
      if (draws) draws[offset + i] = j === 1 ? Math.exp(position[j]) : position[j]
    }
    energies[i] = selectedEnergy
  }
  return {
    warmupMs: tuned - begin,
    drawMs: performance.now() - tuned,
    warmupSteps,
    steps,
    divergences,
    depthHits,
    energyRatio: energyRatio(energies),
  }
}

export interface Study {
  data: Scores
  prior: Prior
  seed: bigint
}

export function sample({ data, prior, seed }: Study) {
  const evaluate = model(data, prior)
  const gains = new Float64Array(chainCount * drawCount)
  const parameters = [gains, new Float64Array(gains.length)]
  if (data.usual) parameters.push(new Float64Array(gains.length))
  const chains = Array.from({ length: chainCount }, (_, i) =>
    chain(evaluate, randomSource(seed, i), parameters, i * drawCount),
  )
  return { gains, parameters, chains }
}
