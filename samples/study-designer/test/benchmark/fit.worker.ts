import type { Scores } from './data.ts'
import { fit } from './trial.ts'

self.addEventListener('message', ({ data: job }: MessageEvent<{ data: Scores; seed: number }>) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated worker.
  self.postMessage(fit(job.data, job.seed))
})
// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated worker.
self.postMessage('ready')
