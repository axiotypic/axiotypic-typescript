/* oxlint-disable no-await-in-loop -- Time each batch and browser alone to avoid contention. */
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { cpus, loadavg, platform, release, totalmem } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { chromium, firefox, webkit, type Browser } from 'playwright'
import { build } from 'vite'
import { install } from './browser.ts'
import { batch, prior, scores } from './data.ts'
import { cases, compare, references } from './reference.ts'
import type { fit } from '../../src/bayesian/fit.ts'

const repeats = 10
const passes = 3
const engines = [chromium, firefox, webkit]

// Sample only this browser and its children. WebKit's processes on macOS can be outside this tree.
async function residentKiB(pid: number | undefined) {
  if (!pid || platform() === 'win32') return null
  const { stdout } = await promisify(execFile)('ps', ['-axo', 'pid=,ppid=,rss='])
  const children = new Map<number, number[]>()
  const memory = new Map<number, number>()
  for (const line of stdout.trim().split('\n')) {
    const [id, parent, rss] = line.trim().split(/\s+/).map(Number)
    if (!id || !parent || rss === undefined) continue
    memory.set(id, rss)
    const group = children.get(parent) ?? []
    group.push(id)
    children.set(parent, group)
  }
  function sum(id: number): number {
    return (memory.get(id) ?? 0) + (children.get(id) ?? []).reduce((s, child) => s + sum(child), 0)
  }
  return memory.has(pid) ? sum(pid) : null
}

function averages(results: ReturnType<typeof fit>[]) {
  const mean = (key: Exclude<keyof ReturnType<typeof fit>, 'answer'>) =>
    results.reduce((s, f) => s + f[key], 0) / results.length
  return {
    withoutAnswer: results.filter((f) => f.answer === null).length,
    fitMs: mean('fitMs'),
    warmupMs: mean('warmupMs'),
    drawMs: mean('drawMs'),
    summaryMs: mean('summaryMs'),
    steps: mean('steps'),
    warmupSteps: mean('warmupSteps'),
    drawBytes: mean('drawBytes'),
    divergences: results.reduce((s, f) => s + f.divergences, 0),
    depthHits: results.reduce((s, f) => s + f.depthHits, 0),
  }
}

async function measure(browser: Browser, source: string, pid: number | undefined, two: boolean, count: number) {
  const page = await browser.newPage()
  try {
    const bench = await page.evaluateHandle(install, source)
    const idleKiB = await residentKiB(pid)
    const setupMs = await bench.evaluate((b, n) => b.start(n), count)
    const run = (jobs: ReturnType<typeof batch>) => bench.evaluate((b, items) => b.run(items), jobs)
    const checks = references.filter((r) => r.two === two)
    const single = { data: scores(two, 70, 5, 1702), prior, seed: 1702n }
    const cold = await run([single])
    const validation = []
    for (const ref of checks) {
      const comparison = compare(ref, (await run(cases(ref))).results)
      if (!comparison.passed) throw new Error('Fit differs from the reference: ' + JSON.stringify(comparison))
      validation.push(comparison)
    }
    const jobs = batch(two, repeats)
    const elapsedMs = []
    const fits = []
    for (let i = 0; i < passes; i++) {
      const { elapsed, results } = await run(jobs)
      elapsedMs.push(elapsed)
      fits.push(...results)
    }
    const median = elapsedMs.toSorted((a, b) => a - b)[Math.floor(passes / 2)]
    if (!median) throw new Error('Missing batch timing.')
    // Check the projection against 200 distinct studies per size and assumption.
    // Time the same work as the short batches, with the same four warmed workers.
    let full
    if (count === 4 && process.argv.includes('--full')) {
      const studies = batch(two, 200)
      const load = loadavg()[0]
      const { elapsed, results } = await run(studies)
      if (results.length !== 1800 || results.filter((fit) => Number.isFinite(fit.fitMs)).length !== 1800) {
        throw new Error('Incomplete full batch.')
      }
      full = { fits: results.length, elapsedMs: elapsed, load, profile: averages(results) }
    }
    // Keep memory probes and keyboard automation out of the timed batches.
    await bench.evaluate((b, job) => b.load(job), single)
    const busyKiB = await residentKiB(pid)
    const text = 'study designer benchmark'
    await page.keyboard.type(text, { delay: 25 })
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    await page.keyboard.press('Escape')
    const { response, ...cancel } = await bench.evaluate((b) => b.finish())
    if (response.length !== text.length || cancel.stale) throw new Error('Missed an input or received a stale result.')
    const inputMs = response.toSorted((a, b) => a - b)
    return {
      two,
      count,
      setupMs,
      firstMs: cold.elapsed,
      first: cold.results[0],
      validation,
      batchSize: jobs.length,
      elapsedMs,
      projectedSeconds: ((median / jobs.length) * 1800) / 1000,
      profile: averages(fits),
      full,
      idleKiB,
      busyKiB,
      inputMs,
      cancel,
    }
  } finally {
    await page.close()
  }
}

async function main() {
  if (process.argv.includes('--scores')) {
    console.log(JSON.stringify(references.map(({ two, gain }) => scores(two, 70, gain, 1702))))
    return
  }
  const root = import.meta.dirname
  await build({
    configFile: false,
    root,
    logLevel: 'silent',
    build: { lib: { entry: join(root, '../../src/fit.worker.ts'), formats: ['es'], fileName: () => 'fit.js' } },
  })
  const source = await readFile(join(root, 'dist/fit.js'), 'utf8')
  const cpu = cpus()
  console.log(
    JSON.stringify({
      platform: platform(),
      release: release(),
      processor: cpu[0]?.model,
      cores: cpu.length,
      bytes: totalmem(),
      node: process.version,
    }),
  )
  for (const engine of engines) {
    for (const two of [false, true]) {
      for (const count of [1, 2, 4]) {
        // Start a fresh browser so memory from previous batches cannot carry over.
        const server = await engine.launchServer({ headless: true })
        try {
          const browser = await engine.connect(server.wsEndpoint())
          const pid = engine === webkit && platform() === 'darwin' ? undefined : server.process().pid
          const row = await measure(browser, source, pid, two, count)
          console.log(JSON.stringify({ browser: engine.name(), version: browser.version(), ...row }))
        } finally {
          await server.close()
        }
      }
    }
  }
}

await main()
