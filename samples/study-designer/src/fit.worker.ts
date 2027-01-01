import { fit, runStudy, type Replicate } from './bayesian/fit.ts'
import type { Study } from './bayesian/sampler.ts'

self.addEventListener('message', ({ data: job }: MessageEvent<Study | Replicate>) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated worker.
  self.postMessage('assumption' in job ? runStudy(job) : fit(job))
})
// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated worker.
self.postMessage('ready')
