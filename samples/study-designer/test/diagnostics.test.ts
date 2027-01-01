import { expect, test } from 'vitest'
import { energyRatio, rankDiagnostics, passes } from '../src/bayesian/diagnostics.ts'

// ChainDiagnostics.EvaluateRanks in .NET, on four chains with ties, unequal spreads or drift.
test.each([
  ['ties', 1.0000688779341862, 3977.958917233332, 3828.9460142843523],
  ['spread', 1.2010766567941689, 3885.862376692522, 28.254305148804292],
  ['drift', 1.592797691400796, 6.739279461777333, 75.05743054914916],
] as const)('%s matches the .NET split chain diagnostics', (kind, rHat, bulk, tail) => {
  const draws = Float64Array.from({ length: 4000 }, (_, index) => {
    const i = index % 1000
    const chain = Math.floor(index / 1000)
    const value = ((i * 73 + chain * 31 + ((i * i) % 619)) % 211) - 105
    if (kind === 'spread' && chain === 0) return 3 * value
    return kind === 'drift' ? value + Math.floor(i / 2) : value
  })
  const result = rankDiagnostics(draws)
  expect(result.rHat).toBeCloseTo(rHat, 10)
  expect(result.bulk).toBeCloseTo(bulk, 7)
  expect(result.tail).toBeCloseTo(tail, 7)
})

test('the energy ratio compares consecutive changes with deviations from the mean', () => {
  for (const scale of [1, 1e300, 1e-300]) {
    expect(energyRatio(Float64Array.of(scale, 2 * scale, 6 * scale))).toBeCloseTo(17 / 14, 12)
  }
  expect(energyRatio(Float64Array.of(1, 1))).toBeNaN()
  expect(energyRatio(Float64Array.of(1, Infinity))).toBeNaN()
})

const sound = { rHat: 1.01, bulk: 400, tail: 400 }
const chain = { divergences: 0, depthHits: 0, energyRatio: 0.3 }
const chains = [chain, chain, chain, chain]

test('the .NET limits are inclusive for each parameter and each retained chain', () => {
  expect(passes([sound, sound], chains)).toBe(true)
  expect(passes([sound, sound, sound], chains)).toBe(true)
  for (const bad of [{ rHat: 1.011 }, { bulk: 399 }, { tail: 399 }, { bulk: Infinity }, { tail: NaN }]) {
    expect(passes([sound, { ...sound, ...bad }], chains)).toBe(false)
    expect(passes([sound, sound, { ...sound, ...bad }], chains)).toBe(false)
  }
  for (const bad of [{ divergences: 1 }, { depthHits: 1 }, { energyRatio: 0.29 }, { energyRatio: NaN }]) {
    expect(passes([sound, sound], [chain, chain, chain, { ...chain, ...bad }])).toBe(false)
  }
  expect(passes([sound, sound], [chain, chain, chain])).toBe(false)
  expect(passes([sound], chains)).toBe(false)
})

test('missing, constant and nonfinite draws cannot pass', () => {
  for (const draws of [new Float64Array(), new Float64Array(4000), new Float64Array(4000).fill(NaN, 99)]) {
    expect(passes([rankDiagnostics(draws), sound], chains)).toBe(false)
  }
})
