import { NormalDistribution } from '@axiotypic/statistics'
import { expect, test } from 'vitest'
import { integrateGain } from './benchmark/integrate.ts'
import { batch, scores } from './benchmark/data.ts'
import { model, type Vector } from '../src/bayesian/model.ts'
import { cases, compare, references } from './benchmark/reference.ts'
import { fit } from '../src/bayesian/fit.ts'

test.each([false, true])('a batch uses the three sizes and independent fit seeds (two groups: %s)', (two) => {
  const jobs = batch(two, 200)
  expect(jobs).toHaveLength(1800)
  expect(new Set(jobs.map((job) => job.seed)).size).toBe(1800)
  expect(new Set(jobs.map((job) => JSON.stringify(job.data))).size).toBe(1800)
  for (const size of [50, 70, 90]) {
    const group = jobs.filter(({ data }) => data.changed.length === size)
    expect(group).toHaveLength(600)
    for (const { data } of group) {
      expect(data.usual?.length ?? 0).toBe(two ? size : 0)
      expect(data).not.toHaveProperty('gain')
    }
  }
})

test.each([false, true])('model gradient agrees with direct evaluation of the scores (two groups: %s)', (two) => {
  const data = scores(two, 70, 5, 1702)
  const evaluate = model(data, { priorMean: -2, priorStandardDeviation: 3, standardDeviation: 6 })
  const point: Vector = [3, Math.log(8), two ? 1 : 0]
  const { logDensity, gradient } = evaluate(point)

  // Independently sum the likelihood of every observation in the untransformed model.
  function direct([gain, logNoise, center]: Vector) {
    const noise = Math.exp(logNoise)
    const scale = new NormalDistribution(0, 12)
    const prior =
      new NormalDistribution(-2, 3).logDensity(gain) +
      Math.LN2 +
      scale.logDensity(noise) +
      (two ? scale.logDensity(center) : 0)
    function group(values: number[], mean: number) {
      const distribution = new NormalDistribution(mean, noise)
      return values.reduce((sum, x) => sum + distribution.logDensity(x), 0)
    }
    return (
      prior +
      logNoise +
      (data.usual
        ? group(data.changed, center + gain / 2) + group(data.usual, center - gain / 2)
        : group(data.changed, gain))
    )
  }
  expect(logDensity).toBeCloseTo(direct(point), 9)
  for (const i of [0, 1, 2] as const) {
    const step = 1e-5
    const at = (delta: number) => {
      const moved: Vector = [...point]
      moved[i] += delta
      return direct(moved)
    }
    expect(gradient[i]).toBeCloseTo((at(step) - at(-step)) / (2 * step), 6)
  }
})

test.each(references)('checked fit agrees with .NET for gain $gain (two groups: $two)', (reference) => {
  const fits = cases(reference).map(fit)
  expect(compare(reference, fits).passed).toBe(true)
  for (const result of fits) {
    expect(result.steps).toBeGreaterThanOrEqual(6000)
    expect(result.drawBytes).toBe((reference.two ? 3 : 2) * 4000 * Float64Array.BYTES_PER_ELEMENT)
  }

  // Check both samplers against a calculation that does not draw random numbers.
  const data = scores(reference.two, 70, reference.gain, 1702)
  const coarse = integrateGain(data, 0.04)
  const fine = integrateGain(data, 0.02)
  expect(Math.abs(fine.probability - coarse.probability)).toBeLessThan(0.00001)
  expect(Math.abs(fine.width - coarse.width)).toBeLessThan(0.001)
  expect(Math.abs(reference.probability - fine.probability)).toBeLessThanOrEqual(0.04)
  expect(Math.abs(reference.width - fine.width)).toBeLessThanOrEqual(0.05 * fine.width)
  expect(compare({ ...reference, ...fine }, fits).passed).toBe(true)
})
