import type { Analysis } from './analysis.ts'
import type { Study } from './graph.ts'
import type { StudyInputs } from './inputs.ts'
import type { SavedWork, StudyPlan } from './planner.ts'
import type { Comparison, Plan } from './precision.ts'

export interface Request {
  input: Plan | StudyInputs
  saved: SavedWork | undefined
}
export type Result = Comparison | StudyPlan
type CalculationWorker = Pick<Worker, 'addEventListener' | 'postMessage' | 'terminate'>

// A dedicated worker can stop even a synchronous calculation that cannot process a cancel message.
export function startComparison(
  request: Request,
  complete: (result: Result | null) => void,
  create: () => CalculationWorker = () =>
    new Worker(new URL('./precision.worker.ts', import.meta.url), { type: 'module' }),
) {
  return calculate(request, complete, create)
}

export function startAnalysis(
  study: Study,
  complete: (result: Analysis | null) => void,
  create: () => CalculationWorker = () =>
    new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' }),
) {
  return calculate(study, complete, create)
}

type Reply<T> = T extends Study ? Analysis : Result

function calculate<T extends Request | Study>(
  request: T,
  complete: (result: Reply<T> | null) => void,
  create: () => CalculationWorker,
) {
  let active = true
  let worker: CalculationWorker | undefined
  function cancel() {
    if (!active) return
    active = false
    worker?.terminate()
  }
  function finish(result: Reply<T> | null) {
    // A message or error may already be queued when the input changes.
    if (!active) return
    cancel()
    complete(result)
  }
  try {
    worker = create()
    worker.addEventListener('message', (event: MessageEvent<Reply<T>>) => finish(event.data))
    worker.addEventListener('error', () => finish(null))
    worker.addEventListener('messageerror', () => finish(null))
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Workers have no target origin argument.
    worker.postMessage(request)
  } catch {
    // The browser can block worker creation or fail to copy the request before dispatch.
    finish(null)
  }
  return cancel
}
