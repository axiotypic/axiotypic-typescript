import { planStudy } from './planner.ts'
import { compareSizes } from './precision.ts'
import type { Request } from './work.ts'

self.addEventListener('message', ({ data: { input, saved } }: MessageEvent<Request>) => {
  const result = 'gain' in input ? planStudy(input, saved) : compareSizes(input)
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- A worker only replies to its creator.
  self.postMessage(result)
})
