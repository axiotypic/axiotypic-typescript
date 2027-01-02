import { expect, test, vi } from 'vitest'
import { compareSizes } from '../src/precision.ts'
import { startAnalysis, startComparison } from '../src/work.ts'
import { tutoring } from '../src/graph.ts'
import { analyze } from '../src/analysis.ts'

class PendingWorker extends EventTarget {
  postMessage = vi.fn()
  terminate = vi.fn()
}

test('a browser that blocks workers still gets a failure result', () => {
  const display = vi.fn()
  const cancel = startAnalysis(tutoring, display, () => {
    throw new Error('Workers blocked.')
  })
  cancel()
  expect(display).toHaveBeenCalledExactlyOnceWith(null)
})

test('an unreadable result stops the worker and reports failure once', () => {
  const worker = new PendingWorker()
  const display = vi.fn()
  startAnalysis(tutoring, display, () => worker)
  worker.dispatchEvent(new Event('messageerror'))
  worker.dispatchEvent(new MessageEvent('message', { data: analyze(tutoring) }))
  expect(display).toHaveBeenCalledExactlyOnceWith(null)
  expect(worker.terminate).toHaveBeenCalledOnce()
})

test('a failure to send the inputs stops the worker and reports failure', () => {
  const worker = new PendingWorker()
  worker.postMessage.mockImplementation(() => {
    throw new DOMException('Could not copy the request.', 'DataCloneError')
  })
  const display = vi.fn()
  const cancel = startAnalysis(tutoring, display, () => worker)
  cancel()
  expect(display).toHaveBeenCalledExactlyOnceWith(null)
  expect(worker.terminate).toHaveBeenCalledOnce()
})

test('an older graph cannot replace a new analysis even if a reply is already queued', () => {
  const older = new PendingWorker()
  const newer = new PendingWorker()
  const display = vi.fn()
  const stop = startAnalysis(tutoring, display, () => older)
  stop()
  const unadjusted = { ...tutoring, adjusted: [] }
  startAnalysis(unadjusted, display, () => newer)
  expect(newer.postMessage).toHaveBeenCalledWith(unadjusted)
  const result = structuredClone(analyze(unadjusted))
  newer.dispatchEvent(new MessageEvent('message', { data: result }))
  older.dispatchEvent(new MessageEvent('message', { data: analyze(tutoring) }))
  older.dispatchEvent(new Event('error'))
  expect(older.terminate).toHaveBeenCalledOnce()
  expect(newer.terminate).toHaveBeenCalledOnce()
  expect(display).toHaveBeenCalledExactlyOnceWith(result)
})

test('a rapid edit stops the pending calculation and ignores its queued result and error', () => {
  const plan = { design: 'TwoSample', size: 64, standardDeviation: 10 } as const
  const edited = { ...plan, size: 80 }
  const first = new PendingWorker()
  const second = new PendingWorker()
  const display = vi.fn()
  const cancel = startComparison({ input: plan, saved: undefined }, display, () => first)
  expect(first.postMessage).toHaveBeenCalledWith({ input: plan, saved: undefined })
  cancel()
  startComparison({ input: edited, saved: undefined }, display, () => second)
  expect(first.terminate).toHaveBeenCalledOnce()
  const current = compareSizes(edited)
  second.dispatchEvent(new MessageEvent('message', { data: current }))
  first.dispatchEvent(new MessageEvent('message', { data: compareSizes(plan) }))
  first.dispatchEvent(new Event('error'))
  expect(display).toHaveBeenCalledExactlyOnceWith(current)
  expect(second.terminate).toHaveBeenCalledOnce()
})
