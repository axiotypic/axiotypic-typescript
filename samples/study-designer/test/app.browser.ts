import { chromium, firefox, webkit, type Browser, type Page } from 'playwright'
import { beforeAll, describe, expect, test } from 'vitest'
import { checkSimulation } from './simulation-checks.ts'
import { checkEditor, checkKeyboardScroll, checkShortArrow } from './editor-checks.ts'
import { checkAnalysis, checkDesignSwitch, checkTransfer } from './analysis-checks.ts'
import { serveBuild, workerViolation } from './static-host.ts'
import { checkPlanExample } from './run-example.ts'

let server: Awaited<ReturnType<typeof serveBuild>>
beforeAll(async () => {
  server = await serveBuild()
  return () => server.close()
})

test('serves only static files and routes without study data', async () => {
  const { baseURL } = server
  const read = (path: string) => fetch(new URL(path, baseURL), { headers: { Accept: 'text/html' } })
  expect((await read('/power?gain=5')).status).toBe(404)
  expect((await read('/analysis')).status).toBe(404)
  expect((await fetch(new URL('/causal', baseURL), { method: 'POST', body: 'study' })).status).toBe(405)
  expect((await read('/causal')).headers.get('content-security-policy')).toContain("connect-src 'none'")
})

async function checkPlanner(page: Page) {
  const gain = page.getByLabel('Expected gain')
  const copy = page.getByRole('button', { name: 'Copy report' })
  expect(await gain.inputValue()).toBe('')
  expect(await copy.isDisabled()).toBe(true)
  await page.getByRole('button', { name: 'Try a 5-point gain' }).click()
  const results = page.getByRole('region', { name: 'Results' })
  await results.getByText('64 people per group', { exact: true }).waitFor()
  await results.getByText('148 people per group', { exact: true }).waitFor()
  expect(await page.getByRole('row', { name: '64 80.1% 66.7%' }).count()).toBe(1)
  expect(await page.getByRole('img').count()).toBe(4)
  await checkPlanExample(page, 'people per group')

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
  await checkPlanExample(page, 'people per group')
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
  expect(await page.getByRole('img').count()).toBe(4)
  const fixed = await checkPlanExample(page, 'pairs')
  expect(fixed).toContain("PlannedTTest.paired(10, 'TwoSided'")
}

describe.each([chromium, firefox, webkit].map((engine) => ({ engine, name: engine.name() })))('$name', ({ engine }) => {
  let browser: Browser
  beforeAll(async () => {
    browser = await engine.launch()
    return () => browser.close()
  }, 60_000)

  async function verify(check: (page: Page) => Promise<void>) {
    const context = await browser.newContext({ baseURL: server.baseURL, serviceWorkers: 'block' })
    try {
      const errors: string[] = []
      await context.route('**/*', (route) => {
        const request = route.request()
        if (request.method() === 'GET' && server.allowed.has(request.url()) && !request.postDataBuffer()) {
          return route.continue()
        }
        // Avoid printing any study inputs that were part of an unexpected request.
        errors.push('Unexpected ' + request.method() + ' request for ' + request.resourceType())
        return route.abort()
      })
      const page = await context.newPage()
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error' && message.text().startsWith(workerViolation)) errors.push(message.text())
      })
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          throw new Error('Blocked by ' + event.violatedDirective)
        })
      })
      await check(page)
      expect(await context.storageState({ indexedDB: true })).toEqual({ cookies: [], origins: [] })
      if (errors.length) throw new Error(errors.join('\n'))
    } finally {
      await context.close()
    }
  }

  function workflow(name: string, check: (page: Page) => Promise<void>) {
    test(name, () => verify(check), 120_000)
  }

  test('the privacy check fails even when a worker catches a blocked fetch', async () => {
    const run = verify(async (page) => {
      await page.goto('/power')
      await page.getByRole('row', { name: /Planned/ }).waitFor()
      const script = [...server.allowed].find((url) => url.includes('/fit.worker-'))
      if (!script) throw new Error('Missing fit worker.')
      const created = page.waitForEvent('worker')
      await page.evaluateHandle((url) => new Worker(url, { type: 'module' }), script)
      const worker = await created
      await worker.evaluate(async () => {
        // A blocked request never reaches routing. Wait for its separate policy event.
        const blocked = new Promise<void>((resolve) => {
          self.addEventListener('securitypolicyviolation', () => resolve(), { once: true })
        })
        await fetch('/power').catch(() => undefined)
        await blocked
      })
    })
    await expect(run).rejects.toThrow('Worker blocked by connect-src')
  }, 30_000)

  workflow('keeps edits across routes, discards stale results and starts fresh on reload', async (page) => {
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
    // Navigate with the keyboard, then confirm that an incomplete field survived the route change.
    await page.getByLabel('Score standard deviation').press('Tab')
    expect(await size.evaluate((input) => input === document.activeElement)).toBe(true)
    await graph.press('Enter')
    await page.waitForURL('**/causal')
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

    await page.goto('/power')
    expect(await size.inputValue()).toBe('64')
  })
  workflow('compares power and assurance from the root route', async (page) => {
    await page.goto('/')
    await page.waitForURL('**/power')
    await page.getByRole('row', { name: /Planned/ }).waitFor()
    await checkPlanner(page)
  })
  workflow('plans for meaningful gains and narrow intervals', async (page) => {
    await page.goto('/power')
    await page.getByRole('button', { name: 'Try a 5-point gain' }).click()
    const minimum = page.getByLabel('Smallest gain that matters')
    const width = page.getByLabel('Maximum width of the confidence interval')
    const results = page.getByRole('region', { name: 'Results' })
    expect(await width.count()).toBe(0)
    await minimum.fill('2')
    await results.getByText('189 people per group').waitFor()
    await results.getByText('84.1%', { exact: true }).waitFor()
    await page.getByRole('combobox', { name: 'What counts as significant?' }).selectOption('GainOrLoss')
    await page.getByLabel('Significance level').fill('0.05')
    await results.getByText('71 people per group').waitFor()
    await results.getByText('52%', { exact: true }).waitFor()
    await checkPlanExample(page, 'people per group')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    await width.fill('0')
    expect(await width.getAttribute('aria-invalid')).toBe('true')
    await width.fill('6')
    await minimum.fill('-1')
    expect(await minimum.getAttribute('aria-invalid')).toBe('true')
    await page.getByRole('combobox', { name: 'Analysis', exact: true }).selectOption('PosteriorProbability')
    expect(await minimum.count()).toBe(0)
    expect(await page.getByLabel('Maximum width of the 95% interval').inputValue()).toBe('6')
    await page.getByRole('button', { name: 'Run simulation' }).waitFor()
  })
  workflow('reconnects the nearer end of a short arrow', checkShortArrow)
  workflow('keeps keyboard moves in view', checkKeyboardScroll)
  workflow('edits, saves and reopens a graph', async (page) => {
    await page.goto('/causal')
    await checkEditor(page)
  })
  workflow('compares adjustments and identifies hidden causes', async (page) => {
    await page.goto('/causal')
    await checkAnalysis(page)
  })
  workflow('sends only the chosen regression to the planner', checkTransfer)
  workflow('restores the analysis after planning a regression', checkDesignSwitch)
  workflow('runs, repeats and stops Bayesian studies locally', async (page) => {
    await page.goto('/power')
    await checkSimulation(page, engine === chromium)
  })
})
