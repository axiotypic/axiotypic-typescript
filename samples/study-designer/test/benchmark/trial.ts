import { randomSource, type Scores } from './data.ts'
import { model, type Vector } from './model.ts'

// A timing trial for the two sample models. These summaries have not passed the full sampling checks.
const chains = 4
const warmup = 500
const draws = 1000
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

function chain(evaluate: Model, two: boolean, random: Random, gains: Float64Array) {
  const { normal, uniform } = random
  const mass: Vector = [1, 1, two ? 1 : 0] // Diagonal inverse mass. Zero freezes the unused center.
  let position: Vector = [normal(), Math.log(10) + 0.1 * normal(), two ? normal() : 0]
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
      const logWeight = peak + Math.log1p(Math.exp(-Math.abs(first.logWeight - second.logWeight)))
      const threshold = second.logWeight - (doubling ? first.logWeight : logWeight)
      const selected = Math.log(uniform()) < threshold ? second.selected : first.selected
      return { left: a.left, right: b.right, selected, logWeight, turn }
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
  for (let i = 0; i < gains.length; i++) {
    transition(step, true)
    gains[i] = position[0]
  }
  return { warmupMs: tuned - begin, drawMs: performance.now() - tuned, warmupSteps, steps, divergences, depthHits }
}

export function fit(data: Scores, seed: number) {
  const begin = performance.now()
  const evaluate = model(data)
  const gains = new Float64Array(chains * draws)
  const work = Array.from({ length: chains }, (_, i) =>
    chain(evaluate, !!data.usual, randomSource(seed * chains + i), gains.subarray(i * draws, (i + 1) * draws)),
  )
  const sampled = performance.now()
  gains.sort()
  function quantile(p: number) {
    const index = p * (gains.length - 1)
    const low = Math.floor(index)
    return (gains[low] as number) * (1 - index + low) + (gains[low + 1] as number) * (index - low)
  }
  const probability = gains.reduce((n, gain) => n + Number(gain > 0), 0) / gains.length
  const width = quantile(0.975) - quantile(0.025)
  if (!(width > 0 && Number.isFinite(width))) throw new Error('Invalid trial interval.')
  const sum = (key: keyof (typeof work)[number]) => work.reduce((total, w) => total + w[key], 0)
  return {
    probability,
    width,
    warmupMs: sum('warmupMs'),
    drawMs: sum('drawMs'),
    summaryMs: performance.now() - sampled,
    fitMs: performance.now() - begin,
    steps: sum('steps'),
    warmupSteps: sum('warmupSteps'),
    divergences: sum('divergences'),
    depthHits: sum('depthHits'),
    drawBytes: gains.byteLength,
  }
}
