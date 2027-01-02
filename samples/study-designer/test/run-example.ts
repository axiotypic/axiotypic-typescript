import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright'
import { build } from 'vite'
import { expect } from 'vitest'
import { packageCommand } from '../../../eng/workspace.ts'
import { count, percent, points } from '../src/summary.ts'

// Use the same paths as a user saving example.mts in the sample, in a disposable directory.
async function compile(source: string, browser: boolean) {
  const cwd = mkdtempSync(fileURLToPath(new URL('../.example-', import.meta.url)))
  try {
    symlinkSync(fileURLToPath(new URL('../src', import.meta.url)), join(cwd, 'src'), 'junction')
    writeFileSync(join(cwd, 'example.mts'), source)
    const args = [
      'exec',
      'tsc',
      '--ignoreConfig',
      '--strict',
      '--skipLibCheck',
      '--module',
      'nodenext',
      '--target',
      'es2024',
      '--rewriteRelativeImportExtensions',
      '--outDir',
      'build',
      'example.mts',
    ]
    execFileSync(...packageCommand('pnpm', args), { cwd, stdio: 'inherit' })
    const entry = join(cwd, 'build/example.mjs')
    // Keep the graph report as text and capture the planner's two objects without rounding.
    const run = `
      console.log = value => console.info(typeof value === 'string' ? value : JSON.stringify(value))
      await import('./build/example.mjs')
    `
    const output = execFileSync(process.execPath, ['--input-type=module', '--eval', run], { cwd, encoding: 'utf8' })
    if (!browser) return output

    // Different engines can produce different draws for a fit. Bundle the compiled example
    // so we can compare all counts and intervals in the same engine as the page.
    await build({
      configFile: false,
      root: cwd,
      logLevel: 'silent',
      build: { lib: { entry, formats: ['iife'], name: 'Example', fileName: () => 'example.js' } },
    })
    return readFileSync(join(cwd, 'dist/example.js'), 'utf8')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// All engines must show runnable code. Compile each distinct example once.
const outputs = new Map<string, string>()
export async function runExample(source: string, page?: Page) {
  const key = (page ? 'browser:' : 'node:') + source
  let output = outputs.get(key)
  if (output === undefined) {
    output = await compile(source, !!page)
    outputs.set(key, output)
  }
  if (!page) return output
  const result = page.waitForEvent('console', (message) => message.type() === 'log')
  await page.addScriptTag({ content: output })
  return (await result).text()
}

export async function checkPlanExample(page: Page, unit: string) {
  await page.getByRole('button', { name: 'Show code' }).click()
  const source = await page.getByLabel('TypeScript', { exact: true }).inputValue()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  const output = await runExample(source)
  const [plan, extra, precision] = output
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as unknown) as [
    { power: number; exaggeration: number; sizeForPower: number },
    { smallestGain: number } | { assurance: number; sizeForAssurance: number | 'OutOfReach'; ceiling: number },
    { wrongSignRate: number; narrow: number; sizeForWidth: number | 'LargestSizeTooSmall' }?,
  ]
  const results = page.getByRole('region', { name: 'Results' })
  const goals = [count(plan.sizeForPower) + ' ' + unit]
  if ('assurance' in extra) {
    goals.push(extra.sizeForAssurance === 'OutOfReach' ? 'Out of reach' : count(extra.sizeForAssurance) + ' ' + unit)
  }
  if (precision)
    goals.push(
      precision.sizeForWidth === 'LargestSizeTooSmall'
        ? 'Over 1,000,000 ' + unit
        : count(precision.sizeForWidth) + ' ' + unit,
    )
  if ('assurance' in extra) goals.push(percent(extra.ceiling))
  expect(await results.locator('.goals strong').allTextContents()).toEqual(goals)
  expect(await results.locator('.metrics strong').allTextContents()).toEqual([
    percent(plan.power),
    'assurance' in extra ? percent(extra.assurance) : points(extra.smallestGain) + ' points',
    plan.exaggeration.toFixed(2) + '×',
    ...(precision ? [percent(precision.narrow), percent(precision.wrongSignRate)] : []),
  ])
  return source
}
