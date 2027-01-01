import { analyze } from './analysis.ts'
import type { Study } from './graph.ts'

self.addEventListener('message', ({ data }: MessageEvent<Study>) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- A worker only replies to its creator.
  self.postMessage(analyze(data))
})
