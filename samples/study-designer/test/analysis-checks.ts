import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright'
import { expect } from 'vitest'

export async function checkAnalysis(page: Page, runCode: boolean) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const summary = page.getByRole('status', { name: 'Analysis summary' })
  const metric = (value: string) => summary.getByText(value, { exact: true }).waitFor()
  const choices = page.getByRole('table', { name: 'Compare adjustments' })
  const effects = page.locator('.edge[aria-describedby="effect-path"] .shaft')
  const bias = page.locator('.edge[aria-describedby="bias-path"] .shaft')
  await metric('132')
  await metric('85.1%')
  expect(await effects.count()).toBe(3)
  expect(await effects.first().evaluate((el) => getComputedStyle(el).markerEnd)).toContain('#tip-accent')
  expect(await choices.getByRole('row').nth(1).getByRole('cell').allTextContents()).toEqual([
    'Prior grade, Exam version',
    'Valid',
    '0.20',
    '0.00',
    '85.1%',
    '132',
    'Selected',
  ])
  await button('Next Predictions').click()
  await page.getByText('9–12 of 12').waitFor()
  await button('Previous Predictions').click()
  await button('Use adjustment: Prior grade').click()
  await metric('178')
  await button('Use adjustment: None').click()
  await metric('0.36')
  await metric('0.16')
  await metric('None')
  expect(await bias.count()).toBe(2)
  expect(await bias.first().evaluate((el) => getComputedStyle(el).strokeDasharray)).not.toBe('none')
  await page.locator('p.caution').filter({ hasText: 'Tutoring ← Prior grade → Score' }).waitFor()

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await button('Copy report').click()
  const report = page.getByLabel('Report', { exact: true })
  const markdown = await report.inputValue()
  expect(markdown).toContain('| Adjust for | None |')
  expect(markdown).toContain('| Estimated effect | 0.36 |')
  expect(markdown).toContain('## Predictions')
  await page.getByLabel('Report format').selectOption('html')
  expect(await report.inputValue()).toContain('<h2>Predictions</h2>')
  await button('Close').click()
  await button('Show code').click()
  const code = await page.getByLabel('TypeScript', { exact: true }).inputValue()
  if (runCode) {
    const output = execFileSync(process.execPath, ['--input-type=module'], {
      input: code,
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      encoding: 'utf8',
    })
    expect(output.trim()).toBe(markdown.trim())
  }
  await button('Close').click()

  await button('Undo').click()
  await metric('178')
  expect(await bias.count()).toBe(0)
  expect(await effects.count()).toBe(3)
  await button('Redo').click()
  await metric('0.36')
  expect(await bias.count()).toBe(2)

  await button('Variable Prior grade').click()
  await page.getByLabel('Measured', { exact: true }).uncheck()
  await button('Measure Prior grade').click()
  await metric('132')
  await button('Undo').click()
  await button('Randomize Tutoring').click()
  await metric('142')
  expect(await page.locator('.edge').count()).toBe(7)
  await button('Arrow from Tutoring to Score').click()
  const effect = page.getByLabel('Effect', { exact: true })
  await effect.fill('1.5')
  await effect.press('Enter')
  await summary.getByText(/Reduce one or more incoming effects/).waitFor()
  expect(await choices.count()).toBe(0)
  expect(await summary.locator('strong').count()).toBe(0)

  await button('Tutoring example').click()
  await metric('132')
  await page.setViewportSize({ width: 390, height: 844 })
  const use = button('Use adjustment: None')
  await use.scrollIntoViewIfNeeded()
  const box = await use.boundingBox()
  expect(box && box.x + box.width).toBeLessThanOrEqual(390)
  await use.click()
  await metric('0.36')
  await page.setViewportSize({ width: 1280, height: 720 })
}
