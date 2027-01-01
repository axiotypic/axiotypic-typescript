import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { preview, type PreviewServer } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { checkEditor } from './editor-checks.ts'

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

const browsers = [chromium, firefox, webkit].map((engine) => ({ engine, name: engine.name() }))

test.each(browsers)(
  'loads both routes and keeps edits in $name',
  async ({ engine }) => {
    const baseURL = server.resolvedUrls?.local[0]
    if (!baseURL) throw new Error('The static server did not start.')
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ baseURL })
      page.setDefaultTimeout(5000)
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
      await page.goto('/')
      await page.waitForURL('**/power')
      await planned.waitFor()
      expect(errors).toEqual([])
      expect([...requests]).toEqual([new URL(baseURL).origin])
    } finally {
      await browser.close()
    }
  },
  60_000,
)
