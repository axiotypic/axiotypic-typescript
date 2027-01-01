import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright'
import { expect } from 'vitest'

function runExample(source: string) {
  return execFileSync(process.execPath, ['--input-type=module'], {
    input: source,
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    encoding: 'utf8',
  })
}

export async function checkAnalysis(page: Page, runCode: boolean) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const summary = page.getByRole('status', { name: 'Analysis summary' })
  const metric = (value: string) => summary.getByText(value, { exact: true }).waitFor()
  const choices = page.getByRole('table', { name: 'Compare adjustments' })
  const plan = button('Plan this study in Power and assurance')
  await metric('132')
  await metric('85.1%')
  expect(await plan.count()).toBe(1)
  expect(await page.locator('.edge.accent').count()).toBe(3)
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
  expect(await plan.count()).toBe(0)
  expect(await page.locator('.edge.bias').count()).toBe(2)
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
  if (runCode) expect(runExample(code).trim()).toBe(markdown.trim())
  await button('Close').click()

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
  expect(await plan.count()).toBe(0)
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

export async function checkTransfer(page: Page, runCode: boolean) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const plan = button('Plan this study in Power and assurance')
  const summary = page.getByRole('status', { name: 'Analysis summary' })
  const results = page.getByRole('region', { name: 'Results' })
  const gain = field('Expected gain')
  const design = page.getByRole('combobox', { name: 'Study design', exact: true })
  await page.goto('/causal')
  await summary.getByText('132').waitFor()
  await plan.click()
  await page.waitForURL('**/power')
  expect(await design.inputValue()).toBe('Regression')
  expect(await gain.inputValue()).toBe('2')
  expect(await field('Standard deviation of plausible gains').inputValue()).toBe('1')
  expect(await field('People').inputValue()).toBe('150')
  expect(await page.getByRole('combobox', { name: 'What counts as significant?' }).inputValue()).toBe('GainOnly')
  expect(await field('Significance level').inputValue()).toBe('0.025')
  await page.getByText('score ~ tutoring + prior grade + exam version').waitFor()
  await results.getByText('85.1%').waitFor()
  await results.getByText('132 people').waitFor()
  await results.getByText('231 people').waitFor()

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await button('Copy report').click()
  const report = await field('Report').inputValue()
  expect(report).toContain('| Regression | score ~ tutoring + prior grade + exam version |')
  expect(report).toContain('| 150 | 85.1% | 71.8% |')
  await button('Close').click()
  await button('Show code').click()
  const code = await field('TypeScript').inputValue()
  expect(code).toContain('regressionTest(10 * ')
  if (runCode) {
    const output = runExample(code)
    expect(output).toContain('sizeForPower: 132')
    expect(output).toContain('sizeForAssurance: 231')
  }
  await button('Close').click()

  // An empty gain must not show the precision preview for a group mean.
  await gain.fill('')
  await page.getByText('Enter the gain you expect.').waitFor()
  expect(await button('Copy report').isDisabled()).toBe(true)
  expect(await page.getByText('Start with the gain').count()).toBe(0)
  await gain.fill('3')
  await field('Score standard deviation').fill('15')
  await field('People').fill('5')
  await page.getByText('Enter a whole number from 6 to 100,000.').waitFor()
  await design.selectOption('Paired')
  await page.getByText('At 5 pairs').waitFor()
  await design.selectOption('Regression')
  await page.getByText('Enter a whole number from 6 to 100,000.').waitFor()
  await field('People').fill('180')
  await page.getByRole('link', { name: 'Causal graph' }).click()
  await button('Use adjustment: Prior grade').click()
  await summary.getByText('178').waitFor()
  await page.getByRole('link', { name: 'Power and assurance' }).click()
  expect(await gain.inputValue()).toBe('3')
  expect(await field('People').inputValue()).toBe('180')
  await page.getByText('score ~ tutoring + prior grade + exam version').waitFor()

  // Only an explicit second transfer should replace the saved regression.
  await page.goBack()
  await summary.getByText('178').waitFor()
  await button('Arrow from Tutoring to Score').click()
  await field('Effect').fill('-0.5')
  await field('Effect').press('Enter')
  await summary.getByText('-0.42', { exact: true }).first().waitFor()
  await plan.click()
  await page.getByText('score ~ tutoring + prior grade', { exact: true }).waitFor()
  await page.getByText(/The gain is the decrease in score/).waitFor()
  expect(await gain.inputValue()).toBe('6.3')
  expect(await field('Standard deviation of plausible gains').inputValue()).toBe('3.15')
  expect(await field('People').inputValue()).toBe('150')
  await button('Show code').click()
  const lower = await field('TypeScript').inputValue()
  expect(lower).toContain('const gain = -6.3')
  expect(lower).toContain("'Less', 0.025")
  if (runCode) expect(runExample(lower)).toContain('sizeForAssurance:')
  await button('Close').click()
  await button('Reset').click()
  expect(await design.inputValue()).toBe('TwoSample')
  expect(await design.locator('option[value="Regression"]').count()).toBe(0)
  await page.getByRole('link', { name: 'Causal graph' }).click()
  await summary.getByText('-0.42', { exact: true }).first().waitFor()
  await button('Undo').click()
  await summary.getByText('178').waitFor()

  // The indirect effect is 0.08. Cancel it, then leave a total effect of 0.00000001.
  await button('Arrow from Tutoring to Score').click()
  await field('Effect').fill('-0.08')
  await field('Effect').press('Enter')
  await page.getByText(/combined effect at or near zero/).waitFor()
  expect(await plan.count()).toBe(0)
  await field('Effect').fill('-0.07999999')
  await field('Effect').press('Enter')
  await plan.click()
  await results.getByText(/The search stopped at/).waitFor()
  expect(Number(await gain.inputValue())).toBe(1e-7)
  expect(Number(await field('Standard deviation of plausible gains').inputValue())).toBe(5e-8)
}
