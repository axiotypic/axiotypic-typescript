import { fit } from './bayesian/fit.ts'
import type { Study } from './bayesian/sampler.ts'

self.addEventListener('message', ({ data: job }: MessageEvent<Study>) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated worker.
  self.postMessage(fit(job))
})
// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated worker.
self.postMessage('ready')
