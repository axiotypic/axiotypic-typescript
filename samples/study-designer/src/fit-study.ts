import type { fit } from './bayesian/fit.ts'
import type { Study } from './bayesian/sampler.ts'

type Result = ReturnType<typeof fit>
type FitWorker = Pick<Worker, 'addEventListener' | 'postMessage' | 'terminate'>

// A fit runs synchronously inside its worker. Terminating it also stops a long trajectory.
export async function fitStudy(
  study: Study,
  signal?: AbortSignal,
  create: () => FitWorker = () => new Worker(new URL('./fit.worker.ts', import.meta.url), { type: 'module' }),
) {
  signal?.throwIfAborted()
  const worker = create()
  const cleanup = new AbortController()
  try {
    signal?.throwIfAborted()
    return await new Promise<Result['answer']>((resolve, reject) => {
      // Ignore a late response once the promise has settled.
      signal?.addEventListener(
        'abort',
        () => {
          reject(signal.reason instanceof Error ? signal.reason : new DOMException('Fit canceled.', 'AbortError'))
        },
        { once: true, signal: cleanup.signal },
      )
      worker.addEventListener('message', (event: MessageEvent<Result | 'ready'>) => {
        if (event.data !== 'ready') resolve(event.data.answer)
      })
      worker.addEventListener('error', (event) => reject(new Error(event.message)))
      worker.addEventListener('messageerror', () => reject(new Error('Could not read the fit result.')))
      const { data, prior, seed } = study
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated worker.
      worker.postMessage({ data, prior, seed } satisfies Study)
    })
  } finally {
    cleanup.abort()
    worker.terminate()
  }
}
