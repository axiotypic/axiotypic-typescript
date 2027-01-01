import type { Page } from 'playwright'
import { expect } from 'vitest'

export async function checkSimulation(page: Page, runExample?: (code: string) => string) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const design = page.getByRole('combobox', { name: 'Study design' })
  const sizes = page.getByLabel(/comma-separated sizes/)
  const run = button('Run simulation')
  const table = page.getByRole('table', { name: 'Results by size' })
  await page.getByRole('combobox', { name: 'Analysis', exact: true }).selectOption({ label: 'Posterior probability' })
  await button('Try a 5-point gain').click()
  expect(await sizes.inputValue()).toBe('50, 70, 90')
  await page.getByText(/1,800 studies/).waitFor()
  await page.getByRole('img', { name: /Prior and possible gains/ }).waitFor()
  await field('Prior mean').fill('')
  expect(await field('Prior mean').getAttribute('aria-invalid')).toBe('true')
  expect(await run.count()).toBe(0)
  await field('Prior mean').fill('-1')
  await field('Studies per assumption').fill('20')
  await sizes.fill('50')
  await run.click()
  await page.getByText('Completed 60 studies.').waitFor()
  await page.getByRole('img', { name: /Claims by size/ }).waitFor()
  expect(await table.locator('tbody tr').count()).toBe(7)
  expect(await table.innerText()).toContain('of 60')
  expect(await table.innerText()).toContain('True gain and claim')
  await page.getByText(/95% Wilson intervals/).waitFor()

  // Inspect the clipboard item in Chromium without replacing the system clipboard.
  if (runExample) {
    await page.evaluate(() => {
      const clipboard = {
        async write([item]: ClipboardItem[]) {
          if (!item) throw new Error('Expected a report.')
          document.body.dataset['markdown'] = await (await item.getType('text/plain')).text()
          document.body.dataset['html'] = await (await item.getType('text/html')).text()
        },
      }
      Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
    })
    await button('Copy report').click()
    await page.getByRole('status').filter({ hasText: 'Report copied.' }).waitFor()
  }

  // The manual fallback must expose the same content in both formats.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await button('Copy report').click()
  const text = field('Report')
  expect(await text.inputValue()).toContain('| Studies without an answer |')
  expect(await text.inputValue()).toContain('mean -1')
  if (runExample) expect(await page.locator('body').getAttribute('data-markdown')).toBe(await text.inputValue())
  await field('Report format').selectOption('html')
  expect(await text.inputValue()).toContain('<td>Claim at the expected gain</td>')
  if (runExample) expect(await page.locator('body').getAttribute('data-html')).toBe(await text.inputValue())
  await button('Close').click()

  async function example() {
    await button('Show code').click()
    const source = await field('TypeScript').inputValue()
    await button('Close').click()
    return source
  }
  const uncertain = await example()
  expect(uncertain).toContain('"priorMean": -1')
  await design.selectOption('Paired')
  expect(await table.count()).toBe(0)
  await field('The gain is uncertain').uncheck()
  await run.click()
  await page.getByText('Completed 40 studies.').waitFor()
  expect(await table.locator('tbody tr').count()).toBe(5)
  expect(await table.innerText()).not.toContain('True gain and claim')
  const fixed = await example()
  expect(fixed).toContain('"design": "Paired"')
  if (runExample) {
    expect(JSON.parse(runExample(uncertain))).toMatchObject({ size: 50, studies: 60, success: {} })
    expect(JSON.parse(runExample(fixed))).toMatchObject({ size: 50, studies: 40, success: null })
  }

  await design.selectOption('OneSample')
  await sizes.fill('10, 20')
  // Click Stop on the first progress update for the second size, even on a fast machine.
  await page.evaluate(() => {
    const status = document.querySelector('.simulation [role=status]')
    if (!status) throw new Error('Missing simulation status.')
    const observer = new MutationObserver(() => {
      if (!status.textContent.startsWith('Size 2 of 2')) return
      observer.disconnect()
      document.querySelector<HTMLButtonElement>('.simulation .prompt button')?.click()
    })
    observer.observe(status, { childList: true, characterData: true, subtree: true })
  })
  await run.click()
  await page.getByText('Stopped after 1 of 2 sizes.').waitFor()
  expect(await table.innerText()).toContain('of 40')
  expect(await table.innerText()).toContain('Not run')
  await field('Studies per assumption').fill('10000')
  await run.click()
  await page.getByRole('progressbar').waitFor()
  await field('Seed').fill('1')
  await run.waitFor()
  expect(await table.count()).toBe(0)
  expect(await button('Copy report').count()).toBe(0)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
}
