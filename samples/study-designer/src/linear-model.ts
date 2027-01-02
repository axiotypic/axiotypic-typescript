import type { Arrow, Study } from './graph.ts'

// IDs belong to the editor. They can have gaps after a deletion and need not be in causal order.
function matrix(ids: readonly number[]) {
  const index = new Map(ids.map((id, i) => [id, i]))
  const values = new Float64Array(ids.length ** 2)
  function place(row: number, column: number) {
    return (index.get(row) as number) * ids.length + (index.get(column) as number)
  }
  return {
    get: (row: number, column: number) => values[place(row, column)] as number,
    set(row: number, column: number, value: number) {
      values[place(row, column)] = value
    },
  }
}

// Each child is the weighted sum of its parents plus independent noise. The noise fills the
// remaining variance up to one, unless we are preserving it after randomizing the cause.
function covariance(order: number[], arrows: readonly Arrow[], noise?: Map<number, number>) {
  const table = matrix(order)
  const residual = new Map<number, number>()
  for (const id of order) {
    const parents = arrows.filter((a) => a.to === id)
    const explained = (other: number) => parents.reduce((sum, a) => sum + a.effect * table.get(a.from, other), 0)
    for (const other of order) {
      if (other === id) break
      const value = explained(other)
      table.set(id, other, value)
      table.set(other, id, value)
    }
    const share = explained(id)
    if (!noise && share > 0.999) return { problem: { id, explained: share } }
    const remainder = noise?.get(id) ?? 1 - share
    residual.set(id, remainder)
    table.set(id, id, noise ? share + remainder : 1)
  }
  return { problem: null, get: table.get, residual }
}

// The products of the arrows on every path add up. Starting at the cause excludes paths into it.
export function totalEffect(order: number[], arrows: readonly Arrow[], cause: number, outcome: number) {
  const effects = new Map<number, number>([[cause, 1]])
  for (const id of order) {
    if (id === cause) continue
    let value = 0
    for (const a of arrows) if (a.to === id) value += a.effect * (effects.get(a.from) ?? 0)
    effects.set(id, value)
  }
  return effects.get(outcome) ?? 0
}

// Match .NET's rounding to the nearest even digit for ranking ties and unit conversions.
export function rounded(value: number, scale: number) {
  const scaled = value * scale
  const lower = Math.floor(scaled)
  return (scaled - lower === 0.5 && lower % 2 === 0 ? lower : Math.round(scaled)) / scale
}

export function linearModel(study: Study, order: number[]) {
  const model = covariance(order, study.arrows)
  if (model.problem) return { problem: model.problem }
  const { get, residual } = model

  function regress(cause: number, outcome: number, adjusted: number[]) {
    // Factor the covariance as L times its transpose in this order. The cause column
    // describes the variation in the cause left after adjustment and how the outcome follows it.
    const ids = [...adjusted, cause, outcome]
    const factor = matrix(ids)
    for (const row of ids) {
      for (const column of ids) {
        let value = get(row, column)
        for (const other of ids) {
          if (other === column) break
          value -= factor.get(row, other) * factor.get(column, other)
        }
        if (row === column) {
          if (!(value > 0)) return null
          factor.set(row, column, Math.sqrt(value))
          break
        }
        factor.set(row, column, value / factor.get(column, column))
      }
    }
    const left = factor.get(cause, cause)
    return { finds: factor.get(outcome, cause) / left, spread: factor.get(outcome, outcome) / left }
  }

  function randomize(cause: number) {
    const remaining = study.arrows.filter((a) => a.to !== cause)
    const noise = new Map(residual)
    noise.set(cause, 1)
    const changed = covariance(order, remaining, noise)
    if (changed.problem) return null
    const sd = (id: number) => Math.sqrt(changed.get(id, id))
    // Randomization can change downstream variances. Express each arrow in the new units.
    // Rounding each arrow separately can turn paths that cancel into a nonzero total effect.
    const arrows = remaining.map((a) => ({
      from: a.from,
      to: a.to,
      effect: (a.effect * sd(a.from)) / sd(a.to),
    }))
    return arrows.every((a) => Math.abs(a.effect) <= 2) ? arrows : null
  }

  return { problem: null, regress, randomize }
}
