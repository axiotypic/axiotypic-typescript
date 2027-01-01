import { expect, test, vi } from 'vitest'
import { compareSizes } from '../src/precision.ts'
import { startComparison } from '../src/work.ts'

class PendingWorker extends EventTarget {
  postMessage = vi.fn()
  terminate = vi.fn()
}

test('a rapid edit stops the pending calculation and ignores its queued result and error', () => {
  const plan = { design: 'TwoSample', size: 64, standardDeviation: 10 } as const
  const edited = { ...plan, size: 80 }
  const first = new PendingWorker()
  const second = new PendingWorker()
  const display = vi.fn()
  const cancel = startComparison({ input: plan, saved: undefined }, display, first)
  expect(first.postMessage).toHaveBeenCalledWith({ input: plan, saved: undefined })
  cancel()
  startComparison({ input: edited, saved: undefined }, display, second)
  expect(first.terminate).toHaveBeenCalledOnce()
  const current = compareSizes(edited)
  second.dispatchEvent(new MessageEvent('message', { data: current }))
  first.dispatchEvent(new MessageEvent('message', { data: compareSizes(plan) }))
  first.dispatchEvent(new Event('error'))
  expect(display).toHaveBeenCalledExactlyOnceWith(current)
  expect(second.terminate).toHaveBeenCalledOnce()
})
