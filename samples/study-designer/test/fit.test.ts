import { expect, test, vi } from 'vitest'
import { fit } from '../src/bayesian/fit.ts'
import { sample, type Study } from '../src/bayesian/sampler.ts'
import { fitStudy } from '../src/fit-study.ts'
import { prior, scores } from './benchmark/data.ts'

const study: Study = { data: scores(true, 70, 5, 1702), prior, seed: 1702n }
const small = { ...study, data: { changed: [0, 1], usual: null } }

test('four chains keep natural-scale noise, gain and midpoint in draw order', () => {
  const { chains, parameters, gains } = sample(study)
  expect(chains).toHaveLength(4)
  expect(parameters).toHaveLength(3)
  for (const draws of parameters) expect(draws).toHaveLength(4000)
  expect(parameters[1]?.every((x) => x > 0)).toBe(true)
  expect(new Set(chains.map((_, i) => gains[1000 * i])).size).toBe(4)
  for (const chain of chains) {
    expect(chain.warmupSteps).toBeGreaterThanOrEqual(500)
    expect(chain.steps - chain.warmupSteps).toBeGreaterThanOrEqual(1000)
    expect(chain.energyRatio).toBeGreaterThanOrEqual(0.3)
  }
})

test('only the observations, prior and full 64-bit analysis seed enter the fit', () => {
  const answer = fit(study).answer
  expect(answer).not.toBeNull()
  const extra = { ...study, gain: -1000 }
  expect(fit(extra).answer).toEqual(answer)
  const changedSeed = fit({ ...study, seed: study.seed + 2n ** 48n }).answer
  expect(changedSeed).not.toBeNull()
  expect(changedSeed).not.toEqual(answer)
})

test('a fit with divergences gives no answer', () => {
  const result = fit(small)
  expect(result.divergences).toBeGreaterThan(0)
  expect(result.answer).toBeNull()
})

test('invalid model inputs and seeds propagate errors', () => {
  expect(() => fit({ ...study, seed: -1n })).toThrow(RangeError)
  expect(() => fit({ ...study, seed: 2n ** 64n })).toThrow(RangeError)
  expect(() => fit({ ...study, prior: { ...prior, priorStandardDeviation: 0 } })).toThrow(RangeError)
  expect(() => fit({ ...study, data: { changed: [1, NaN], usual: null } })).toThrow(RangeError)
  expect(() => fit({ ...study, data: { changed: [1, 2], usual: [1] } })).toThrow(RangeError)
})

test('missing scores cannot count as observations in either group', () => {
  const sparse = [1]
  sparse[2] = 3
  expect(() => fit({ ...study, data: { changed: sparse, usual: null } })).toThrow(RangeError)
  expect(() => fit({ ...study, data: { changed: [1, 2, 3], usual: sparse } })).toThrow(RangeError)
})

class PendingWorker extends EventTarget {
  postMessage = vi.fn()
  terminate = vi.fn()
}

test('cancel stops a running fit and discards late replies', async () => {
  const controller = new AbortController()
  const worker = new PendingWorker()
  const create = vi.fn(() => worker)
  const pending = fitStudy(study, controller.signal, create)
  expect(worker.postMessage).toHaveBeenCalledWith(study)
  worker.dispatchEvent(new MessageEvent('message', { data: 'ready' }))
  controller.abort()
  worker.dispatchEvent(new MessageEvent('message', { data: { answer: null } }))
  await expect(pending).rejects.toBe(controller.signal.reason)
  expect(worker.terminate).toHaveBeenCalledOnce()
  await expect(fitStudy(study, controller.signal, create)).rejects.toBe(controller.signal.reason)
  expect(create).toHaveBeenCalledOnce()
})

test('cancel during worker creation stops the fit before posting', async () => {
  const controller = new AbortController()
  const worker = new PendingWorker()
  const pending = fitStudy(study, controller.signal, () => {
    controller.abort()
    return worker
  })
  worker.dispatchEvent(new MessageEvent('message', { data: { answer: null } }))
  await expect(pending).rejects.toBe(controller.signal.reason)
  expect(worker.postMessage).not.toHaveBeenCalled()
  expect(worker.terminate).toHaveBeenCalledOnce()
})

test('a fit sends only the study fields even when its caller supplies simulation settings', async () => {
  const worker = new PendingWorker()
  const extra = { ...study, assumption: 'fixed', onProgress: vi.fn() }
  const pending = fitStudy(extra, undefined, () => worker)
  worker.dispatchEvent(new MessageEvent('message', { data: { answer: null } }))
  await expect(pending).resolves.toBeNull()
  expect(worker.postMessage).toHaveBeenCalledWith(study)
})

test('worker failures reject the fit', async () => {
  const worker = new PendingWorker()
  const pending = fitStudy(study, undefined, () => worker)
  worker.dispatchEvent(Object.assign(new Event('error'), { message: 'Sampler failed.' }))
  await expect(pending).rejects.toThrow('Sampler failed.')
  expect(worker.terminate).toHaveBeenCalledOnce()
})

if (typeof Worker !== 'undefined') {
  test('the browser worker returns only a checked answer or null', async () => {
    expect(await fitStudy(study)).toEqual(fit(study).answer)
    expect(await fitStudy(small)).toBeNull()
  })
}
