import type { Scores } from './data.ts'
import type { fit } from './trial.ts'

type Job = { data: Scores; seed: number }
type Result = ReturnType<typeof fit>

// Playwright runs this function inside the page. Only the worker bundle does statistical work.
export function install(source: string) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  let workers: Worker[] = []

  function spawn() {
    const worker = new Worker(url)
    return new Promise<Worker>((resolve, reject) => {
      const failed = (event: ErrorEvent) => reject(new Error(event.message))
      worker.addEventListener('error', failed)
      worker.addEventListener(
        'message',
        () => {
          worker.removeEventListener('error', failed)
          resolve(worker)
        },
        { once: true },
      )
    })
  }

  async function start(count: number) {
    const begin = performance.now()
    workers = await Promise.all(Array.from({ length: count }, spawn))
    return performance.now() - begin
  }

  async function run(jobs: Job[]) {
    const results: Result[] = []
    let next = 0
    const begin = performance.now()
    // Dispatch one fit at a time so a slow study cannot hold up a whole group of studies.
    function processQueue(worker: Worker) {
      return new Promise<void>((resolve, reject) => {
        let index = 0
        function send() {
          index = next++
          const job = jobs[index]
          if (job) worker.postMessage(job, [])
          else {
            worker.removeEventListener('message', receive)
            worker.removeEventListener('error', failed)
            resolve()
          }
        }
        function receive(event: MessageEvent<Result>) {
          results[index] = event.data
          send()
        }
        const failed = (event: ErrorEvent) => reject(new Error(event.message))
        worker.addEventListener('message', receive)
        worker.addEventListener('error', failed)
        send()
      })
    }
    await Promise.all(workers.map(processQueue))
    return { elapsed: performance.now() - begin, results }
  }

  const input = document.createElement('input')
  document.body.append(input)
  input.focus()
  const response: number[] = []
  input.addEventListener('input', (event) => {
    requestAnimationFrame(() => response.push(performance.now() - event.timeStamp))
  })

  // Keep feeding each worker until the user presses Escape, independently of the throughput measurement.
  let canceled: Promise<{ stopMs: number; readyMs: number }> | undefined
  let stale = 0
  let failure = ''
  async function load(job: Job) {
    function repeat(worker: Worker) {
      return new Promise<void>((resolve, reject) => {
        worker.addEventListener('message', () => {
          if (canceled) {
            stale++
            return
          }
          worker.postMessage(job, [])
          resolve()
        })
        worker.addEventListener('error', (event) => {
          failure = event.message
          reject(new Error(failure))
        })
        worker.postMessage(job, [])
      })
    }
    await Promise.all(workers.map(repeat))
  }

  async function stop(time: number) {
    for (const worker of workers) worker.terminate()
    const stopMs = performance.now() - time
    const replacement = await spawn()
    const readyMs = performance.now() - time
    replacement.terminate()
    return { stopMs, readyMs }
  }
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') canceled ??= stop(event.timeStamp)
  })

  async function finish() {
    if (!canceled) throw new Error('Missed the cancel key.')
    const times = await canceled
    if (failure) throw new Error(failure)
    URL.revokeObjectURL(url)
    return { ...times, response, stale }
  }
  return { start, run, load, finish }
}
