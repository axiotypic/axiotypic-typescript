import { beforeAll, expect, test } from 'vitest'
import reference from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { defaults, problems, readInputs } from '../src/inputs.ts'
import { planStudy, type StudyPlan } from '../src/planner.ts'
import { report } from '../src/report.ts'
import { describePlan } from '../src/summary.ts'

const example = readInputs({ ...defaults, gain: '5' })
let examplePlan: StudyPlan
beforeAll(() => {
  examplePlan = planStudy(example)
})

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
    expect(plan.shareTooSmall).toBeCloseTo(row.shareBelowZero, 12)
    expect(plan.sizes.power).toMatchObject({ size: row.forPower.size, status: row.forPower.status })
    expect(plan.sizes.assurance).toMatchObject({ size: row.forAssurance.size, status: row.forAssurance.status })
    expect(plan.sizes.assurance?.ceiling).toBeCloseTo(row.forAssurance.ceiling, 12)
    expect(plan.powerWithLargerSpread).toBeCloseTo(row.powerWithLargerSpread, 9)
    expect(plan.powerWithSmallerSpread).toBeGreaterThan(plan.planned.power)
  },
)

test('the 64 and 148 per group results and the chart agree with both reports', () => {
  const plan = examplePlan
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
  checkFoundArea(plan)
})

test('the chart shows the rise in power even when it fits between two plausible gains', () => {
  checkFoundArea(planStudy({ ...example, size: 100_000, gain: 0.05, gainStandardDeviation: 100 }))
})

function area(points: { x: number; y: number }[]) {
  let total = 0
  for (const [i, point] of points.entries()) {
    const previous = points[i - 1]
    if (previous) total += ((point.x - previous.x) * (point.y + previous.y)) / 2
  }
  return total
}

test('the areas above the cutoff match the test level and power in score units', () => {
  const { noGain, expected, cutoff, planned } = examplePlan
  expect(area(noGain.filter((p) => p.x >= cutoff))).toBeCloseTo(example.level, 3)
  expect(area(expected.filter((p) => p.x >= cutoff))).toBeCloseTo(planned.power, 3)
})

function checkFoundArea(plan: StudyPlan) {
  for (const point of plan.plausible) {
    expect(point.found).toBeLessThanOrEqual(point.density)
    if (point.gain <= 0) expect(point.found).toBe(0)
  }
  const found = area(plan.plausible.map((point) => ({ x: point.gain, y: point.found })))
  expect(Math.abs(found - (plan.assurance ?? NaN))).toBeLessThan(0.001)
}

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

test('a small size change preserves the search and chart across a worker message', () => {
  const saved = structuredClone({ sizes: examplePlan.sizes, bySize: examplePlan.bySize })
  const next = planStudy({ ...example, size: 65 }, saved)
  expect(next.sizes).toBe(saved.sizes)
  expect(next.bySize).toBe(saved.bySize)
  expect(next.planned.power).toBeGreaterThan(examplePlan.planned.power)
})

test('a size beyond the chart keeps the search but extends the chart', () => {
  const larger = planStudy({ ...example, size: 400 }, examplePlan)
  expect(larger.sizes).toBe(examplePlan.sizes)
  expect(larger.bySize.at(-1)?.size).toBeGreaterThanOrEqual(400)
})

test('a new target requires a new search', () => {
  const updated = planStudy({ ...example, target: 0.9 }, examplePlan)
  expect(updated.sizes.assurance?.size).toBe(651)
})

// Study Designer's shared plans and the small-size and chart cases from axiotypic-dotnet#2602.
test('only a significant gain whose true value matters counts toward assurance', () => {
  const input = { ...example, gainThatMatters: 2 }
  const plan = planStudy(input, examplePlan)
  expect(plan.sizes.power.size).toBe(64)
  expect(plan.sizes.assurance?.size).toBe(189)
  expect(plan.sizes.assurance?.ceiling).toBeCloseTo(0.8413447460685429, 12)
  expect(plan.assurance).toBeCloseTo(0.6552858223607911, 9)
  expect(plan.shareTooSmall).toBeCloseTo(0.15865525393145705, 12)
  expect(plan.plausible.filter((p) => p.gain < 2).every((p) => p.found === 0)).toBe(true)
  checkFoundArea(plan)
  const impossible = planStudy({ ...input, target: 0.85 })
  expect(impossible.sizes.assurance?.status).toBe('OutOfReach')
  expect(report(impossible).markdown).toContain('84.1%')
  expect(plan.narrow).toBeNull()
})

test('hidden goals do not block a plan or change its results', () => {
  const values = { ...defaults, gain: '5', narrowWidth: '', gainThatMatters: '-1' }
  expect(problems(readInputs(values)).gainThatMatters).toBeDefined()
  expect(problems(readInputs({ ...values, gainThatMatters: '' })).gainThatMatters).toBeDefined()
  expect(problems(readInputs({ ...values, claim: 'GainOrLoss' })).narrowWidth).toBeDefined()
  const plan = planStudy(readInputs({ ...values, uncertain: false }))
  expect(plan.sizes.power.size).toBe(64)
  expect(plan.sizes.assurance).toBeNull()
  expect(plan.sizes.narrow).toBeNull()
  expect(report(plan).markdown).not.toMatch(/Smallest gain that matters|Narrow interval|Wrong direction/)
})

const twoSided = { ...example, claim: 'GainOrLoss' as const, level: 0.05, narrowWidth: 7 }

test('the chance of a narrow interval depends on size and spread, independently of the gain', () => {
  const plan = planStudy(twoSided)
  expect(plan.sizes.narrow?.size).toBe(71)
  expect(plan.sizes.narrow?.probability).toBeCloseTo(0.8284703728801749, 9)
  expect(plan.narrow).toBeCloseTo(0.52, 3)
  for (const text of Object.values(report(plan))) {
    expect(text).toContain('95% confidence interval')
    expect(text).toContain('71 people per group')
    expect(text).toContain('82.8%')
  }
  const fixed = planStudy({ ...twoSided, size: 20, gain: 2, gainStandardDeviation: null })
  expect(fixed.planned.wrongSignRate).toBeCloseTo(0.05273086470687853, 9)
  expect(fixed.sizes.narrow?.size).toBe(71)
  expect(report(fixed).markdown).toContain('5.3%')
  const tiny = planStudy({ ...twoSided, narrowWidth: 0.05 }, plan)
  expect(tiny.sizes.narrow?.status).toBe('LargestSizeTooSmall')
})

test('a small study can reach the width target before the probability dips', () => {
  const plan = planStudy({ ...twoSided, design: 'OneSample', level: 0.0001, narrowWidth: 11.9, target: 0.0001061 })
  expect(plan.sizes.narrow?.size).toBe(3)
})

test('a steep precision curve goes through both markers and samples the rise', () => {
  const plan = planStudy({ ...twoSided, size: 64000, narrowWidth: 0.22, gainStandardDeviation: null })
  expect(plan.sizes.narrow?.size).toBe(63709)
  expect(plan.precisionCurve).toContainEqual({ x: 64000, y: plan.narrow })
  expect(plan.precisionCurve).toContainEqual({ x: 63709, y: plan.sizes.narrow?.probability })
  expect(plan.precisionCurve.some((p) => p.y > 0.45 && p.y < 0.55)).toBe(true)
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
