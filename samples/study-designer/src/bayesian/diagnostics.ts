import { NormalDistribution } from '@axiotypic/statistics'

export const chainCount = 4
export const drawCount = 1000
const total = chainCount * drawCount
const half = drawCount / 2

interface Ranks {
  rHat: number
  bulk: number
  tail: number
}

interface Chain {
  divergences: number
  depthHits: number
  energyRatio: number
}

// Compare the typical squared change in energy with its variance within one retained chain.
// Scaling before subtracting keeps both sums finite even when squaring an energy would overflow.
export function energyRatio(energies: Float64Array) {
  let magnitude = 0
  for (const energy of energies) magnitude = Math.max(magnitude, Math.abs(energy))
  if (!Number.isFinite(magnitude) || magnitude === 0) return NaN
  const scale = 2 ** Math.min(1023, -Math.floor(Math.log2(magnitude)))
  const origin = (energies[0] as number) * scale
  let sum = 0
  let changes = 0
  let previous = 0
  for (const energy of energies) {
    const current = energy * scale - origin
    sum += current
    changes += (current - previous) ** 2
    previous = current
  }
  const mean = sum / energies.length
  let squares = 0
  for (const energy of energies) squares += (energy * scale - origin - mean) ** 2
  return changes / squares
}

// Each half-chain occupies a contiguous row. Never multiply draws across row boundaries.
function effectiveSize(centered: Float64Array, within: number, variance: number) {
  if (!(variance > 0)) return NaN
  function correlation(lag: number) {
    if (lag === 0) return 1
    let products = 0
    for (let row = 0; row < total; row += half) {
      for (let i = row; i < row + half - lag; i++) {
        products += (centered[i] as number) * (centered[i + lag] as number)
      }
    }
    return 1 - (within - products / total) / variance
  }

  // Match ChainDiagnostics' posterior estimate. Keep decreasing positive pairs of
  // correlations and count the last positive even lag once at the cutoff.
  let tau = -1
  let bound = Infinity
  for (let lag = 0; lag < half - 1; lag += 2) {
    const even = correlation(lag)
    const pair = even + correlation(lag + 1)
    if (lag >= half - 5 || pair <= 0) {
      tau = lag === 0 ? 2 : tau + (pair >= 0 ? even : Math.max(0, even))
      break
    }
    bound = Math.min(bound, pair)
    tau += 2 * bound
  }
  return total / Math.max(tau, 1 / Math.log10(total))
}

// Center a scratch array of scores or tail indicators in place. Splitting each chain
// lets a change between its first and second halves count as disagreement.
function split(values: Float64Array, needSize = true) {
  const means = []
  let squares = 0
  for (let i = 0; i < total; i += half) {
    const row = values.subarray(i, i + half)
    const first = row[0] as number
    let sum = 0
    for (const value of row) sum += value - first
    const mean = sum / half
    means.push(first + mean)
    for (let j = 0; j < half; j++) {
      const delta = (row[j] as number) - first - mean
      row[j] = delta
      squares += delta * delta
    }
  }
  const mean = means.reduce((a, b) => a + b, 0) / means.length
  const between = means.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (means.length - 1)
  const within = squares / means.length / (half - 1)
  const variance = squares / total + between
  return {
    rHat: Math.sqrt(variance / within),
    size: needSize ? effectiveSize(values, within, variance) : NaN,
  }
}

const normal = new NormalDistribution()
// A tied rank can be a half-integer. All fits share the same number of draws.
const scores = new Float64Array(2 * total + 1).fill(NaN)

function rank(values: Float64Array) {
  const order = Int32Array.from({ length: total }, (_, i) => i)
  order.sort((a, b) => (values[a] as number) - (values[b] as number))
  const at = (i: number) => values[order[i] as number] as number
  const ranked = new Float64Array(total)
  let start = 0
  while (start < total) {
    let end = start + 1
    while (end < total && at(start) === at(end)) end++
    const twiceRank = start + 1 + end
    let score = scores[twiceRank] as number
    if (Number.isNaN(score)) {
      score = normal.quantile((twiceRank / 2 - 0.375) / (total + 0.25))
      scores[twiceRank] = score
    }
    while (start < end) ranked[order[start++] as number] = score
  }
  return { at, ranked }
}

export function rankDiagnostics(values: Float64Array): Ranks {
  if (values.length !== total || !values.every(Number.isFinite)) return { rHat: NaN, bulk: NaN, tail: NaN }
  const { at, ranked } = rank(values)
  const bulk = split(ranked)

  // Folding about the pooled median detects differences in spread. Subtract the
  // nearer of the two middle values to preserve ties if their midpoint rounds.
  const lower = at(total / 2 - 1)
  const upper = at(total / 2)
  const overflow = !Number.isFinite(lower - at(0)) || !Number.isFinite(at(total - 1) - upper)
  const distances = values.map((value) => {
    const endpoint = value <= lower ? lower : upper
    return Math.abs(overflow ? value / 2 - endpoint / 2 : value - endpoint)
  })
  const folded = split(rank(distances).ranked, false)
  const offset = Math.floor((total - 1) / 20)
  const low = at(offset)
  const high = at(total - 1 - offset)
  const left = split(values.map((x) => Number(x <= low))).size
  const right = split(values.map((x) => Number(x >= high))).size
  // A constant fold or tail contributes no estimate. Use the other one if available.
  return {
    rHat: Number.isNaN(folded.rHat) ? bulk.rHat : Math.max(bulk.rHat, folded.rHat),
    bulk: bulk.size,
    tail: Number.isNaN(left) ? right : Number.isNaN(right) ? left : Math.min(left, right),
  }
}

export function passes(parameters: Ranks[], chains: Chain[]) {
  return (
    (parameters.length === 2 || parameters.length === 3) &&
    chains.length === chainCount &&
    chains.every(
      ({ divergences, depthHits, energyRatio: ratio }) =>
        divergences === 0 && depthHits === 0 && Number.isFinite(ratio) && ratio >= 0.3,
    ) &&
    parameters.every(
      ({ rHat, bulk, tail }) =>
        Number.isFinite(rHat) &&
        rHat <= 1.01 &&
        Number.isFinite(bulk) &&
        bulk >= 400 &&
        Number.isFinite(tail) &&
        tail >= 400,
    )
  )
}
