export type Design = 'TwoSample' | 'OneSample' | 'Paired'

export interface Plan {
  design: Design
  size: number
  standardDeviation: number
}

export function sizeError(size: number, minimum = 2) {
  if (!Number.isInteger(size) || size < minimum || size > 100_000)
    return `Enter a whole number from ${minimum} to 100,000.`
  return undefined
}

export function spreadError(spread: number, minimum = 0.001) {
  if (!(spread >= minimum && spread <= 100_000)) return `Enter a number from ${minimum} to 100,000.`
  return undefined
}

export function compareSizes(plan: Plan) {
  const { design, size, standardDeviation } = plan
  if (sizeError(size) || spreadError(standardDeviation)) throw new RangeError('Check the study size and spread.')

  // Two independent group means each contribute the same variance. For pairs, the spread describes the changes.
  const groups = design === 'TwoSample' ? 2 : 1
  const error = (n: number) => standardDeviation * Math.sqrt(groups / n)
  const sizes = new Set([0.5, 0.75, 1, 1.25, 1.5].map((ratio) => Math.max(2, Math.round(size * ratio))))
  const rows = Array.from(sizes, (n) => ({
    size: n,
    people: groups * n,
    standardError: error(n),
    change: error(n) / error(size) - 1,
  }))

  const first = Math.max(2, Math.floor(size / 4))
  const last = 2 * size
  const count = Math.min(last - first, 160)
  const curve = Array.from({ length: count + 1 }, (_, i) => {
    const n = first + Math.round(((last - first) * i) / count)
    return { size: n, standardError: error(n) }
  })
  return { rows, curve }
}

export type Comparison = ReturnType<typeof compareSizes>
