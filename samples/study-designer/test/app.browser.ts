import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit, type Page } from 'playwright'
import { preview, type PreviewServer } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { checkSimulation } from './simulation-checks.ts'
import { checkEditor } from './editor-checks.ts'
import { checkAnalysis, checkTransfer } from './analysis-checks.ts'

let server: PreviewServer
beforeAll(async () => {
  // Serve the built app so deep links, asset paths and the worker all run as they would on a static host.
  server = await preview({
    root: fileURLToPath(new URL('../', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  })
})
afterAll(async () => {
  await server.close()
})

const browserTimeout = 120_000
const browsers = [chromium, firefox, webkit].map((engine) => ({ engine, name: engine.name() }))

function runExample(source: string) {
  // Put the standalone program under the sample so its package import resolves through the workspace.
  const cwd = mkdtempSync(fileURLToPath(new URL('../.example-', import.meta.url)))
  try {
    symlinkSync(fileURLToPath(new URL('../src', import.meta.url)), join(cwd, 'src'), 'junction')
    writeFileSync(join(cwd, 'example.mts'), source)
    execSync(
      'pnpm exec tsc --ignoreConfig --strict --skipLibCheck --module nodenext --target es2023 --rewriteRelativeImportExtensions --outDir build example.mts',
      {
        cwd,
      },
    )
    return execFileSync(process.execPath, ['build/example.mjs'], { cwd, encoding: 'utf8' })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

async function checkPlanner(page: Page, compile: boolean) {
  const gain = page.getByLabel('Expected gain')
  const copy = page.getByRole('button', { name: 'Copy report' })
  expect(await gain.inputValue()).toBe('')
  expect(await copy.isDisabled()).toBe(true)
  await page.getByRole('button', { name: 'Try a 5-point gain' }).click()
  await page.getByText('148 people per group', { exact: true }).waitFor()
  expect(await page.getByRole('row', { name: '64 80.1% 66.7%' }).count()).toBe(1)
  expect(await page.getByRole('img').count()).toBe(4)
  await page.getByRole('button', { name: 'Show code' }).click()
  const code = await page.getByLabel('TypeScript', { exact: true }).inputValue()
  if (compile) {
    const output = runExample(code)
    expect(output).toContain('sizeForPower: 64')
    expect(output).toContain('sizeForAssurance: 148')
    expect(output).toContain('assurance: 0.666861')
  }
  await page.getByRole('button', { name: 'Close' }).click()

  // Exercise the manual fallback without writing to the system clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await copy.click()
  const text = page.getByLabel('Report', { exact: true })
  expect(await text.inputValue()).toContain('| 64 | 80.1% | 66.7% |')
  await page.getByLabel('Report format').selectOption('html')
  expect(await text.inputValue()).toContain('<td>64</td><td>80.1%</td><td>66.7%</td>')
  await page.getByRole('button', { name: 'Close' }).click()

  const target = page.getByLabel('Target', { exact: true })
  await target.fill('98')
  await page.getByText(/No size reaches 98% assurance/).waitFor()
  await gain.fill('0')
  await page.getByText(/Enter a gain from/).waitFor()
  expect(await copy.isDisabled()).toBe(true)
  expect(await page.getByRole('table').count()).toBe(0)
  await page.getByRole('checkbox').uncheck()
  await page.getByRole('combobox', { name: 'Study design' }).selectOption('Paired')
  await page.getByLabel('What counts as significant?').selectOption('GainOrLoss')
  await target.fill('80')
  await gain.fill('5')
  await page.getByText('Smallest detectable gain').waitFor()
  await page.getByRole('columnheader', { name: 'Pairs' }).waitFor()
  expect(await page.getByRole('img').count()).toBe(3)
  if (compile) {
    await page.getByRole('button', { name: 'Show code' }).click()
    const fixed = await page.getByLabel('TypeScript', { exact: true }).inputValue()
    expect(fixed).toContain("PlannedTTest.paired(10, 'TwoSided'")
    expect(runExample(fixed)).toContain('smallestGain:')
  }
}

test.each(browsers)(
  'loads both routes and keeps edits in $name',
  async ({ engine }) => {
    const baseURL = server.resolvedUrls?.local[0]
    if (!baseURL) throw new Error('The static server did not start.')
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ baseURL })
      page.setDefaultTimeout(15000)
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      const requests = new Set<string>()
      page.on('request', (request) => requests.add(new URL(request.url()).origin))

      await page.goto('/power')
      const planned = page.getByRole('row', { name: /Planned/ })
      await planned.waitFor()
      expect(await planned.getByRole('cell').allTextContents()).toEqual(['64', '128', '1.77', 'Planned'])
      const size = page.getByLabel('People per group', { exact: true })
      await size.fill('1')
      const invalid = page.getByText('Enter a whole number from 2 to 100,000.')
      await invalid.waitFor()
      expect(await page.getByRole('table').count()).toBe(0)
      const graph = page.getByRole('link', { name: 'Causal graph' })
      const power = page.getByRole('link', { name: 'Power and assurance' })
      await graph.click()
      await power.click()
      expect(await size.inputValue()).toBe('1')
      await invalid.waitFor()
      await size.fill('80')
      await size.fill('100')
      await planned.getByText('1.41').waitFor()
      expect(await planned.getByRole('cell').allTextContents()).toEqual(['100', '200', '1.41', 'Planned'])

      await graph.click()
      const outcome = page.getByRole('combobox', { name: 'Outcome', exact: true })
      await page.getByRole('button', { name: 'Variable Score' }).click()
      const name = page.getByLabel('Variable name', { exact: true })
      await name.fill('Exam result')
      await page.getByRole('button', { name: 'Variable Practice' }).click()
      await page.getByRole('button', { name: 'Variable Exam result' }).waitFor()
      expect(await name.inputValue()).toBe('Practice')
      await power.click()
      expect(await size.inputValue()).toBe('100')
      await graph.click()
      expect(await outcome.locator('option:checked').textContent()).toBe('Exam result')

      await page.goto('/causal')
      expect(await outcome.locator('option:checked').textContent()).toBe('Score')
      await checkEditor(page)
      await page.goto('/causal')
      await checkAnalysis(page, engine === chromium)
      await checkTransfer(page, engine === chromium)
      await page.goto('/')
      await page.waitForURL('**/power')
      await planned.waitFor()
      await checkPlanner(page, engine === chromium)
      expect(errors).toEqual([])
      expect([...requests]).toEqual([new URL(baseURL).origin])
    } finally {
      await browser.close()
    }
  },
  browserTimeout,
)

test.each(browsers)(
  'plans Bayesian studies locally in $name',
  async ({ engine }) => {
    const baseURL = server.resolvedUrls?.local[0]
    if (!baseURL) throw new Error('The static server did not start.')
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ baseURL })
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (url.origin === new URL(baseURL).origin) return route.continue()
        errors.push(url.origin)
        return route.abort()
      })
      await page.goto('/power')
      await checkSimulation(page, engine === chromium ? runExample : undefined)
      expect(errors).toEqual([])
    } finally {
      await browser.close()
    }
  },
  browserTimeout,
)
