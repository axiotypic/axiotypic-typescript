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
  worker: CalculationWorker = new Worker(new URL('./precision.worker.ts', import.meta.url), { type: 'module' }),
) {
  let active = true
  function cancel() {
    if (!active) return
    active = false
    worker.terminate()
  }
  function finish(result: Result | null) {
    // A message or error may already be queued when the input changes.
    if (!active) return
    cancel()
    complete(result)
  }
  worker.addEventListener('message', (event: MessageEvent<Result>) => finish(event.data))
  worker.addEventListener('error', () => finish(null))
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Workers have no target origin argument.
  worker.postMessage(request)
  return cancel
}
