import type { Comparison, Plan } from './precision.ts'

type CalculationWorker = Pick<Worker, 'addEventListener' | 'postMessage' | 'terminate'>

// A dedicated worker can stop even a synchronous calculation that cannot process a cancel message.
export function startComparison(
  plan: Plan,
  complete: (result: Comparison | null) => void,
  worker: CalculationWorker = new Worker(new URL('./precision.worker.ts', import.meta.url), { type: 'module' }),
) {
  let active = true
  function cancel() {
    if (!active) return
    active = false
    worker.terminate()
  }
  function finish(result: Comparison | null) {
    // A message or error may already be queued when the input changes.
    if (!active) return
    cancel()
    complete(result)
  }
  worker.addEventListener('message', (event: MessageEvent<Comparison>) => finish(event.data))
  worker.addEventListener('error', () => finish(null))
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Workers have no target origin argument.
  worker.postMessage(plan)
  return cancel
}
