import { expect, test } from 'vitest'
import { defaults } from '../src/inputs.ts'
import { readSimulation } from '../src/simulation-inputs.ts'
import { describeSimulation, simulationReport } from '../src/simulation-report.ts'
import { summarizeSize } from '../src/bayesian/rates.ts'

const values = { ...defaults, gain: '5' }

test('Bayesian defaults distinguish the prior from the plausible gains and sort distinct sizes', () => {
  const { request, errors } = readSimulation(values)
  expect(Object.values(errors).some(Boolean)).toBe(false)
  expect(request).toEqual({
    sizes: [50, 70, 90],
    target: 0.8,
    plan: {
      design: 'TwoSample',
      gain: 5,
      standardDeviation: 10,
      gainStandardDeviation: 3,
      priorMean: 0,
      priorStandardDeviation: 5,
      claimAbove: 0.975,
      narrowWidth: 7,
      studies: 200,
      seed: 1702,
    },
  })
  expect(
    readSimulation({ ...values, sizes: '90, ,50, 90,', gainStandardDeviation: '', uncertain: false, seed: '0' })
      .request,
  ).toMatchObject({ sizes: [50, 90], plan: { gainStandardDeviation: null, seed: 0 } })
})

test.each([
  ['sizes', ''],
  ['sizes', '2, 3,4,5,6,7,8'],
  ['sizes', '1,50'],
  ['sizes', '5.0'],
  ['sizes', '1001'],
  ['seed', ''],
  ['seed', '2147483648'],
  ['studies', '19'],
  ['studies', '20.1'],
  ['studies', '10001'],
  ['priorMean', ''],
  ['priorMean', '-100001'],
  ['priorStandardDeviation', '0'],
  ['claimAbove', '0.499'],
  ['claimAbove', '1'],
  ['narrowWidth', '0'],
  ['targetPercent', '0'],
  ['gain', ''],
  ['gainStandardDeviation', '-1'],
] as const)('invalid %s (%s) prevents a run', (field, value) => {
  const { request, errors } = readSimulation({ ...values, [field]: value })
  expect(errors[field]).toBeTruthy()
  expect(request).toBeNull()
})

test('a stopped report shows the possible rates, outer intervals and studies without an answer', () => {
  const { request } = readSimulation({ ...values, studies: '20' })
  if (!request) throw new Error('Expected a valid plan.')
  const missing = Array.from({ length: 20 }, () => ({ truth: 5, answer: null }))
  const row = summarizeSize(50, request.plan, { zero: missing, fixed: missing, uncertain: missing })
  const state = { finished: [row], studiesPerSize: 60, running: null, finishedStudies: 0, isStopped: true }
  const view = describeSimulation(request, state)
  expect(view.rows).toHaveLength(7)
  for (const report of Object.values(simulationReport(request, state))) {
    expect(report).toContain('0% to 100%')
    expect(report).toContain('95%')
    expect(report).toContain('60 of 60')
    expect(report).toContain('Not run')
    expect(report).toContain('Prior')
  }
})

test('one missing answer still changes the reported range at 10,000 studies', () => {
  const { request } = readSimulation({ ...values, sizes: '50', studies: '10000', uncertain: false })
  if (!request) throw new Error('Expected a valid plan.')
  const zero = Array.from({ length: 10000 }, () => ({ truth: 0, answer: { probability: 0, width: 5 } }))
  const fixed = Array.from({ length: 10000 }, (_, i) => ({
    truth: 5,
    answer: i === 5000 ? null : { probability: i < 5000 ? 1 : 0, width: 5 },
  }))
  const row = summarizeSize(50, request.plan, { zero, fixed, uncertain: null })
  const state = { finished: [row], studiesPerSize: 20000, running: null, finishedStudies: 0, isStopped: false }
  expect(describeSimulation(request, state).metrics[0]?.[1]).toBe('50% to 50.01%')
  for (const report of Object.values(simulationReport(request, state))) {
    expect(report).toContain('50% to 50.01%')
  }
})
