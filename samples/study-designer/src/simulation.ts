import type { Replicate } from './bayesian/fit.ts'
import type { Assumption } from './bayesian/generate.ts'
import { summarizeSize, type Outcome, type Rules } from './bayesian/rates.ts'
import { spreadError } from './precision.ts'

export type SimulationPlan = Replicate['input'] & Rules & { studies: number }

export interface SimulationState {
  running: number | null
  finishedStudies: number
  studiesPerSize: number
  finished: readonly ReturnType<typeof summarizeSize>[]
  isStopped: boolean
}

type FitWorker = Pick<Worker, 'addEventListener' | 'postMessage' | 'terminate'>

const maxWorkers = 4

interface Options {
  workers?: number
  signal?: AbortSignal
  onProgress?: (state: SimulationState) => void
  createWorker?: () => FitWorker
}

function validate(input: SimulationPlan, sizes: number[], workers: number) {
  if (!Number.isInteger(workers) || workers < 1 || workers > maxWorkers)
    throw new RangeError(`Use between 1 and ${maxWorkers} workers.`)
  if (sizes.length < 1 || sizes.length > 6 || sizes.some((n) => !Number.isInteger(n) || n < 2 || n > 1000)) {
    throw new RangeError('Supply one to six sizes from 2 to 1,000.')
  }
  const {
    seed,
    studies,
    gain,
    standardDeviation,
    gainStandardDeviation,
    priorMean,
    priorStandardDeviation,
    narrowWidth,
    claimAbove,
  } = input
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647)
    throw new RangeError('Supply a nonnegative 32-bit seed.')
  if (!Number.isInteger(studies) || studies < 20 || studies > 10000)
    throw new RangeError('Use 20 to 10,000 studies per assumption.')
  if (input.design !== 'TwoSample' && input.design !== 'OneSample' && input.design !== 'Paired') {
    throw new RangeError('Choose one group, paired changes or two groups.')
  }
  if (
    spreadError(gain) ||
    spreadError(standardDeviation) ||
    (gainStandardDeviation !== null && spreadError(gainStandardDeviation))
  ) {
    throw new RangeError('Check the expected gain and standard deviations.')
  }
  if (!(Math.abs(priorMean) <= 100000) || spreadError(priorStandardDeviation))
    throw new RangeError('Check the gain prior.')
  if (spreadError(narrowWidth) || !(claimAbove >= 0.5 && claimAbove <= 0.999))
    throw new RangeError('Check the claim probability and width.')
}

// A worker handles one job at a time. Its reply belongs to the index it took,
// even when another worker finishes later jobs first.
async function runSize(
  input: SimulationPlan,
  size: number,
  workers: FitWorker[],
  signal: AbortSignal | undefined,
  progress: (count: number) => void,
) {
  const { studies } = input
  const assumptions: Assumption[] = ['zero', 'fixed']
  if (input.gainStandardDeviation !== null) assumptions.push('uncertain')
  const total = studies * assumptions.length
  const outcomes: Record<Assumption, Outcome[]> = { zero: [], fixed: [], uncertain: [] }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  let next = 0
  let finished = 0
  try {
    await new Promise<void>((resolve, reject) => {
      function fail(error: unknown) {
        listeners.abort()
        reject(error instanceof Error ? error : new Error('Study failed.', { cause: error }))
      }
      signal?.addEventListener('abort', () => resolve(), options)
      for (const worker of workers) {
        let job: Replicate
        function dispatch() {
          if (next >= total || signal?.aborted) return
          const assumption = assumptions[Math.floor(next / studies)] as Assumption
          job = { input, size, index: next++ % studies, assumption }
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated worker.
          worker.postMessage(job)
        }
        worker.addEventListener('error', (event) => fail(new Error(event.message)), options)
        worker.addEventListener('messageerror', () => fail(new Error('Could not read the study result.')), options)
        worker.addEventListener(
          'message',
          (event: MessageEvent<Outcome | 'ready'>) => {
            if (event.data === 'ready' || signal?.aborted) return
            try {
              outcomes[job.assumption][job.index] = event.data
              progress(++finished)
              if (finished === total) resolve()
              else dispatch()
            } catch (error) {
              fail(error)
            }
          },
          options,
        )
        dispatch()
      }
    })
  } finally {
    listeners.abort()
  }
  if (finished !== total) return null
  return summarizeSize(size, input, {
    ...outcomes,
    uncertain: input.gainStandardDeviation === null ? null : outcomes.uncertain,
  })
}

// Report only whole sizes, from smallest to largest. Closing the pool on abort
// stops synchronous fits and prevents queued messages from updating a later run.
export async function simulate(
  plan: SimulationPlan,
  sizes: readonly number[],
  options: Options = {},
): Promise<SimulationState> {
  // Snapshot only the fields the simulation uses. Callers can keep callbacks on their own object.
  const input: SimulationPlan = {
    design: plan.design,
    gain: plan.gain,
    gainStandardDeviation: plan.gainStandardDeviation,
    standardDeviation: plan.standardDeviation,
    priorMean: plan.priorMean,
    priorStandardDeviation: plan.priorStandardDeviation,
    claimAbove: plan.claimAbove,
    narrowWidth: plan.narrowWidth,
    studies: plan.studies,
    seed: plan.seed,
  }
  const schedule = [...new Set(sizes)].toSorted((a, b) => a - b)
  const {
    signal,
    onProgress,
    workers = Math.max(1, Math.min(maxWorkers, navigator.hardwareConcurrency - 1)),
    createWorker = () => new Worker(new URL('./fit.worker.ts', import.meta.url), { type: 'module' }),
  } = options
  validate(input, schedule, workers)
  const studiesPerSize = input.studies * (input.gainStandardDeviation === null ? 2 : 3)
  const pool: FitWorker[] = []
  const finished: ReturnType<typeof summarizeSize>[] = []
  try {
    for (const size of schedule) {
      if (signal?.aborted) break
      const completed = finished.slice()
      function progress(finishedStudies: number) {
        onProgress?.({ running: size, finishedStudies, studiesPerSize, finished: completed, isStopped: false })
      }
      progress(0)
      while (pool.length < Math.min(workers, studiesPerSize)) {
        if (signal?.aborted) break
        pool.push(createWorker())
      }
      if (signal?.aborted) break
      // oxlint-disable-next-line no-await-in-loop -- Finish one size before starting the next.
      const row = await runSize(input, size, pool, signal, progress)
      if (!row) break
      finished.push(row)
    }
    return { running: null, finishedStudies: 0, studiesPerSize, finished, isStopped: finished.length < schedule.length }
  } finally {
    for (const worker of pool) worker.terminate()
  }
}
