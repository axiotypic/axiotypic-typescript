import { expect, test } from 'vitest'
import reference from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { defaults, problems, readInputs } from '../src/inputs.ts'
import { planStudy } from '../src/planner.ts'
import { report } from '../src/report.ts'
import { describePlan } from '../src/summary.ts'

const example = readInputs({ ...defaults, gain: '5' })

test.each(reference.plans.filter((p) => p.alternative !== 'Less' && p.largestSize === 1_000_000))(
  'matches the .NET $design plan for $alternative at $level and target $target',
  (row) => {
    const { design, gain, gainStandardDeviation, size, standardDeviation, target, level } = row
    if (design !== 'TwoSample' && design !== 'OneSample' && design !== 'Paired') throw new Error('Unknown design.')
    const claim = row.alternative === 'Greater' ? 'GainOnly' : 'GainOrLoss'
    const plan = planStudy({ design, gain, gainStandardDeviation, size, standardDeviation, target, level, claim })
    expect(plan.planned.power).toBeCloseTo(row.power, 9)
    expect(plan.planned.exaggeration).toBeCloseTo(row.exaggeration, 9)
    expect(plan.planned.standardError).toBeCloseTo(row.standardError, 12)
    expect(plan.cutoff).toBeCloseTo(row.criticalMagnitude, 9)
    expect(plan.smallestGain).toBeCloseTo(row.detectableEffect, 9)
    expect(plan.assurance).toBeCloseTo(row.assurance, 9)
    expect(plan.shareBelowZero).toBeCloseTo(row.shareBelowZero, 12)
    expect(plan.sizes.power).toMatchObject({ size: row.forPower.size, status: row.forPower.status })
    expect(plan.sizes.assurance).toMatchObject({ size: row.forAssurance.size, status: row.forAssurance.status })
    expect(plan.sizes.assurance?.ceiling).toBeCloseTo(row.forAssurance.ceiling, 12)
    expect(plan.powerWithLargerSpread).toBeCloseTo(row.powerWithLargerSpread, 9)
    expect(plan.powerWithSmallerSpread).toBeGreaterThan(plan.planned.power)
  },
)

test('the 64 and 148 per group results and the chart agree with both reports', () => {
  const plan = planStudy(example)
  const { markdown, html } = report(plan)
  expect(markdown).toContain('| 64 | 80.1% | 66.7% |')
  expect(html).toContain('<tr><td>64</td><td>80.1%</td><td>66.7%</td></tr>')
  for (const text of [markdown, html]) {
    for (const item of ['64 people per group', '148 people per group', '95.2%', '1.12×', '3.498 points', '64.8%']) {
      expect(text).toContain(item)
    }
  }
  expect(plan.bySize[0]?.size).toBe(2)
  expect(plan.bySize.at(-1)?.size).toBe(200)
  expect(plan.expected.some((p) => p.x === plan.cutoff)).toBe(true)
  expect(plan.plausible.some((p) => p.gain === 0)).toBe(true)
  let area = 0
  for (const [i, point] of plan.plausible.entries()) {
    const previous = plan.plausible[i - 1]
    expect(point.found).toBeLessThanOrEqual(point.density)
    if (point.gain <= 0) expect(point.found).toBe(0)
    if (previous) area += ((point.gain - previous.gain) * (point.found + previous.found)) / 2
  }
  expect(Math.abs(area - (plan.assurance ?? NaN))).toBeLessThan(0.001)
})

test('the ceiling and the search limit have different explanations', () => {
  const impossible = planStudy({ ...example, target: 0.98 })
  expect(impossible.sizes.power.size).toBe(130)
  expect(impossible.sizes.assurance?.status).toBe('OutOfReach')
  const tiny = planStudy({ ...example, gain: 0.001, gainStandardDeviation: 0.001 })
  expect(tiny.sizes.power.status).toBe('LargestSizeTooSmall')
  expect(tiny.sizes.assurance?.status).toBe('LargestSizeTooSmall')
  for (const text of Object.values(report(impossible))) expect(text).toContain('No size reaches 98% assurance')
  for (const text of Object.values(report(tiny))) expect(text).toContain('The search stopped at 1,000,000')
})

test('only a change in planned size preserves the search, even across a worker message', () => {
  const plan = planStudy(example)
  const saved = structuredClone({ sizes: plan.sizes, bySize: plan.bySize })
  const next = planStudy({ ...example, size: 65 }, saved)
  expect(next.sizes).toBe(saved.sizes)
  expect(next.bySize).toBe(saved.bySize)
  expect(next.planned.power).toBeGreaterThan(plan.planned.power)
  const larger = planStudy({ ...example, size: 400 }, saved)
  expect(larger.sizes).toBe(saved.sizes)
  expect(larger.bySize.at(-1)?.size).toBeGreaterThanOrEqual(400)
  const updated = planStudy({ ...example, target: 0.9 }, saved)
  expect(updated.sizes.assurance?.size).toBe(651)
})

test('paired changes count pairs and a fixed gain has a detectable effect instead of assurance', () => {
  const plan = planStudy({ ...example, design: 'Paired', gainStandardDeviation: null })
  expect(plan.assurance).toBeNull()
  expect(plan.sizes.assurance).toBeNull()
  expect(plan.plausible).toEqual([])
  expect(plan.bySize.every((p) => p.assurance === null)).toBe(true)
  expect(describePlan(plan).headings).toEqual(['Pairs', 'Power'])
  for (const text of Object.values(report(plan))) {
    expect(text).toContain('Smallest detectable gain')
    expect(text).toContain('34 pairs')
    expect(text).not.toContain('Assurance ceiling')
  }
})

test('the gain starts blank and only active fields affect validation', () => {
  expect(defaults.gain).toBe('')
  expect(() => planStudy(readInputs(defaults))).toThrow(RangeError)
  for (const changes of [
    { size: 1 },
    { size: 100_001 },
    { size: 2.5 },
    { gain: -1 },
    { standardDeviation: 0 },
    { gainStandardDeviation: NaN },
    { level: 0.5 },
    { level: 1e-7 },
    { target: example.level },
    { target: 1 },
  ]) {
    expect(() => planStudy({ ...example, ...changes })).toThrow(RangeError)
  }
  const limit = readInputs({
    ...defaults,
    gain: '0.001',
    size: '100000',
    uncertain: false,
    gainStandardDeviation: '',
    level: '0.000001',
    targetPercent: '99.9',
  })
  expect(Object.values(problems(limit)).some(Boolean)).toBe(false)
})

test('a large one-group plan keeps the expected density and the significant region', () => {
  const input = readInputs({ ...defaults, design: 'OneSample', gain: '5', size: '100000', uncertain: false })
  const plan = planStudy(input)
  const peak = plan.expected.reduce((best, point) => (point.y > best.y ? point : best))
  expect(peak.x).toBeCloseTo(5, 2)
  expect(peak.y).toBeGreaterThan(0)
  expect(peak.x).toBeGreaterThan(plan.cutoff)
})
