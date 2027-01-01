import { compareSizes, type Plan } from './precision.ts'

self.addEventListener('message', ({ data }: MessageEvent<Plan>) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- A worker only replies to its creator.
  self.postMessage(compareSizes(data))
})
