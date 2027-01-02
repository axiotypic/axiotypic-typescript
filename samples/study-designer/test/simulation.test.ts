import { expect, test, vi } from 'vitest'
import reference from '../../../test-data/axiotypic-dotnet/study-designer-simulation.json' with { type: 'json' }
import type { Replicate } from '../src/bayesian/fit.ts'
import { simulate, type SimulationPlan, type SimulationState } from '../src/simulation.ts'

const plan: SimulationPlan = {
  design: 'TwoSample',
  gain: 5,
  gainStandardDeviation: 3,
  standardDeviation: 10,
  priorMean: 0,
  priorStandardDeviation: 5,
  claimAbove: 0.975,
  narrowWidth: 7,
  studies: 20,
  seed: 1702,
}

class TestWorker extends EventTarget {
  terminate = vi.fn()
  postMessage(job: Replicate) {
    queueMicrotask(() => this.finish(job))
  }
  finish({ assumption, index }: Replicate) {
    const truth = assumption === 'zero' ? 0 : 5
    const answer = index === 0 ? null : { probability: truth ? 1 : 0, width: 5 }
    this.dispatchEvent(new MessageEvent('message', { data: { truth, answer } }))
  }
}

test('progress includes failed fits and only exposes completed sizes in order', async () => {
  const pool: TestWorker[] = []
  const progress: SimulationState[] = []
  const result = await simulate(plan, [90, 50, 50], {
    workers: 3,
    createWorker() {
      const worker = new TestWorker()
      pool.push(worker)
      return worker
    },
    onProgress(state) {
      progress.push(state)
    },
  })
  expect(pool).toHaveLength(3)
  for (const worker of pool) expect(worker.terminate).toHaveBeenCalledOnce()
  expect(progress[0]).toMatchObject({ running: 50, finishedStudies: 0, finished: [] })
  expect(progress[60]).toMatchObject({ running: 50, finishedStudies: 60, finished: [] })
  expect(progress[61]).toMatchObject({ running: 90, finishedStudies: 0, finished: [{ size: 50 }] })
  expect(result).toMatchObject({
    isStopped: false,
    running: null,
    studiesPerSize: 60,
    finished: [
      { size: 50, studies: 60, withoutAnswer: 3 },
      { size: 90, studies: 60, withoutAnswer: 3 },
    ],
  })
})

test('canceling during the second size keeps the first and ignores late replies', async () => {
  const controller = new AbortController()
  const worker = new TestWorker()
  const onProgress = vi.fn((s: SimulationState) => {
    if (s.running === 70 && s.finishedStudies === 3) controller.abort()
  })
  const result = await simulate({ ...plan, gainStandardDeviation: null }, [50, 70, 90], {
    signal: controller.signal,
    workers: 1,
    createWorker: () => worker,
    onProgress,
  })
  expect(result).toMatchObject({
    isStopped: true,
    running: null,
    studiesPerSize: 40,
    finished: [{ size: 50, studies: 40, withoutAnswer: 2, success: null, uncertainNarrowClaims: null }],
  })
  expect(worker.terminate).toHaveBeenCalledOnce()
  worker.finish({ input: plan, size: 70, index: 3, assumption: 'fixed' })
  expect(onProgress).toHaveBeenCalledTimes(45)
})

test('rejects more than four workers before creating the pool', async () => {
  const createWorker = vi.fn(() => new TestWorker())
  await expect(simulate(plan, [70], { workers: 5, createWorker })).rejects.toThrow(RangeError)
  expect(createWorker).not.toHaveBeenCalled()
})

test('the worker receives a snapshot of the plan without caller callbacks', async () => {
  const input = { ...plan, seed: 2n ** 64n - 1n, callback: vi.fn() }
  const posted: Replicate[] = []
  const createWorker = vi.fn(() => {
    const worker = new TestWorker()
    const send = worker.postMessage.bind(worker)
    worker.postMessage = (job) => {
      posted.push(structuredClone(job))
      send(job)
    }
    return worker
  })
  const result = simulate(input, [70], { workers: 4, createWorker })
  input.gain = 8
  await result
  expect(createWorker).toHaveBeenCalledTimes(4)
  expect(posted).toHaveLength(60)
  for (const job of posted) expect(job.input).toEqual({ ...plan, seed: 2n ** 64n - 1n })
})

test('a pre-canceled run starts no workers', async () => {
  const createWorker = vi.fn(() => new TestWorker())
  const result = await simulate(plan, [70], { signal: AbortSignal.abort(), createWorker })
  expect(result).toMatchObject({ isStopped: true, finished: [] })
  expect(createWorker).not.toHaveBeenCalled()
})

test('an unexpected error stops all workers instead of counting a missing fit', async () => {
  const failed = new TestWorker()
  const pending = new TestWorker()
  const createWorker = vi.fn(() => pending).mockReturnValueOnce(failed)
  const onProgress = vi.fn()
  const result = simulate(plan, [50, 70], { workers: 2, createWorker, onProgress })
  failed.dispatchEvent(Object.assign(new Event('error'), { message: 'Fit failed.' }))
  await expect(result).rejects.toThrow('Fit failed.')
  expect(onProgress).toHaveBeenCalledOnce()
  expect(failed.terminate).toHaveBeenCalledOnce()
  expect(pending.terminate).toHaveBeenCalledOnce()
})

test.each(reference.outcomes.cases.filter((row) => !row.expected))('$name', async (row) => {
  const worker = new TestWorker()
  worker.finish = ({ index }) => {
    const next = row.outcomes[index]
    if (next?.status === 'programError') {
      worker.dispatchEvent(Object.assign(new Event('error'), { message: 'Study failed.' }))
      return
    }
    if (!next) {
      worker.dispatchEvent(Object.assign(new Event('error'), { message: 'Missing reference outcome.' }))
      return
    }
    const answer =
      next.status === 'unsoundFit' ? null : { probability: next.probabilityOfGain, width: next.intervalWidth }
    worker.dispatchEvent(new MessageEvent('message', { data: { truth: next.trueGain, answer } }))
  }
  const progress: SimulationState[] = []
  const run = simulate(plan, [70], {
    workers: 1,
    createWorker: () => worker,
    onProgress: (state) => progress.push(state),
  })
  await expect(run).rejects.toThrow('Study failed.')
  expect(progress.at(-1)).toMatchObject({ finished: [], finishedStudies: row.outcomes.length - 1 })
  expect(worker.terminate).toHaveBeenCalledOnce()
})

test('invalid inputs fail before starting the pool', async () => {
  const createWorker = vi.fn(() => new TestWorker())
  const invalid = [
    { studies: 19 },
    { seed: -1 },
    { seed: -1n },
    { seed: 2n ** 64n },
    { seed: Number.MAX_SAFE_INTEGER + 1 },
    { seed: 1.5 },
    { priorMean: NaN },
    { priorMean: null as unknown as number },
    { gain: '5' as unknown as number },
    { claimAbove: '0.975' as unknown as number },
    { gain: 0 },
    { narrowWidth: -1 },
    { claimAbove: 1 },
  ]
  await Promise.all(
    invalid.map((bad) => expect(simulate({ ...plan, ...bad }, [70], { createWorker })).rejects.toThrow(RangeError)),
  )
  await expect(simulate(plan, [70, 1001], { createWorker })).rejects.toThrow(RangeError)
  await expect(simulate(plan, [70], { workers: 0, createWorker })).rejects.toThrow(RangeError)
  expect(createWorker).not.toHaveBeenCalled()
})

if (typeof Worker !== 'undefined') {
  test('stopping from a real worker reply retains the last complete size', async () => {
    const controller = new AbortController()
    const fixed = {
      ...plan,
      design: 'Paired',
      gain: 50,
      gainStandardDeviation: null,
      priorStandardDeviation: 100,
      claimAbove: 0.999,
    } as const
    const result = await simulate(fixed, [20, 30], {
      workers: 3,
      signal: controller.signal,
      onProgress: ({ running, finishedStudies }) => {
        if (running === 30 && finishedStudies === 1) controller.abort()
      },
    })
    expect(result.isStopped).toBe(true)
    expect(result.finished).toHaveLength(1)
    expect(result.finished[0]).toMatchObject({ size: 20, studies: 40, claims: { highest: 1 }, success: null })
    expect(result.finished[0]?.falseClaims.lowest).toBeLessThanOrEqual(0.1)
  }, 60_000)

  test('the same studies give the same results with one worker or three', async () => {
    const largeSeed = { ...plan, seed: 2n ** 53n + 1n }
    const single = await simulate(largeSeed, [12], { workers: 1 })
    const parallel = await simulate(largeSeed, [12], { workers: 3 })
    expect(parallel).toEqual(single)
  }, 90_000)

  test('all six rates at 70 per group are within four standard errors of the .NET reference', async () => {
    const { inputs, comparisonSeed, comparisonStudies, referenceStudies, rates, standardErrors } =
      reference.referenceRates
    const { size, ...settings } = inputs
    const { finished } = await simulate(
      { ...settings, design: 'TwoSample', seed: BigInt(comparisonSeed), studies: comparisonStudies },
      [size],
      { workers: 4 },
    )
    const row = finished[0]
    expect(row?.studies).toBe(3 * comparisonStudies)
    for (const key of Object.keys(rates) as (keyof typeof rates)[]) {
      const p = rates[key]
      const error = Math.sqrt(p * (1 - p) * (1 / comparisonStudies + 1 / referenceStudies))
      expect(Math.abs((row?.[key]?.middle ?? NaN) - p), key).toBeLessThanOrEqual(standardErrors * error)
    }
  }, 180_000)
}
