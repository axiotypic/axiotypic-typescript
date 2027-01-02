import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Locator, Page } from 'playwright'
import { expect } from 'vitest'
import { readGraph } from '../src/graph-file.ts'
import { tutoring } from '../src/graph.ts'

async function center(item: Locator) {
  const rect = await item.boundingBox()
  if (!rect) throw new Error('Missing graph item.')
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

async function drag(page: Page, source: Locator, destination: Locator) {
  // A focused inspector can scroll the diagram. Wait for a visible grip before measuring it.
  await source.hover()
  const a = await center(source)
  const b = await center(destination)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 6 })
  await page.mouse.up()
}

export async function checkShortArrow(page: Page) {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/causal')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Open').click()
  await page
    .getByRole('textbox', { name: /paste DAGitty/ })
    .fill('dag { A [pos="0,0"] B [pos="1,0"] C [pos="2,1"] A -> B }')
  await button('Open text').click()
  const arrow = button('Arrow from A to B')
  const target = button('Variable C').locator('rect')
  await page.locator('#add-variable:focus').waitFor()
  await arrow.press('Enter')
  // Both handles can receive the same press. Use real pointer coordinates so
  // Playwright does not wait for the handle painted on top to move out of the way.
  async function reconnect(end: 'from' | 'to') {
    await page.locator('.drawing').scrollIntoViewIfNeeded()
    const a = await center(arrow.locator('[data-end="from"]'))
    const b = await center(arrow.locator('[data-end="to"]'))
    expect(b.x - a.x).toBeCloseTo(7)
    const c = await center(target)
    await page.mouse.move(end === 'from' ? a.x : b.x, a.y)
    await page.mouse.down()
    await page.mouse.move(c.x, c.y, { steps: 6 })
    await page.mouse.up()
    await button(end === 'from' ? 'Arrow from C to B' : 'Arrow from A to C').waitFor()
    await button('Undo').click()
    await arrow.locator('[data-end="from"]').waitFor()
  }
  await reconnect('from')
  await reconnect('to')
  await button('Variable A').click()
  await arrow.locator('.coefficient').click()
  expect(await arrow.getAttribute('aria-pressed')).toBe('true')
}

export async function checkKeyboardScroll(page: Page) {
  await page.setViewportSize({ width: 360, height: 540 })
  await page.goto('/causal')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page
    .getByRole('textbox', { name: /paste DAGitty/ })
    .fill('dag { A -> B -> C -> D -> E -> F -> G -> H -> I -> J }')
  await page.getByRole('button', { name: 'Open text' }).click()
  await page.locator('#add-variable:focus').waitFor()
  const first = page.getByRole('button', { name: 'Variable A', exact: true })
  await first.focus()
  async function move(key: 'ArrowDown' | 'ArrowUp') {
    // oxlint-disable-next-line no-await-in-loop -- Each key must move the variable from the previous position.
    for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+' + key)
    await expect
      .poll(() =>
        first.evaluate((el, down) => {
          const rect = el.getBoundingClientRect()
          const diagram = el.closest('svg')?.getBoundingClientRect()
          if (!diagram) return false
          const gap = down ? diagram.bottom - rect.bottom : rect.top - diagram.top
          return gap < 40 && document.activeElement === el && rect.top >= 0 && rect.bottom <= innerHeight
        }, key === 'ArrowDown'),
      )
      .toBe(true)
  }
  await move('ArrowDown')
  await move('ArrowUp')
}

export async function checkEditor(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const distance = button('Variable Distance')
  const box = distance.locator('rect')
  await box.hover()
  const start = await center(box)
  async function checkPosition() {
    await page.evaluate(() => window.scrollTo(0, 0))
    const position = await center(box)
    expect(position.x).toBeCloseTo(start.x, 2)
    expect(position.y).toBeCloseTo(start.y, 2)
  }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 45, start.y + 38, { steps: 5 })
  expect((await center(distance.locator('rect'))).x).toBeCloseTo(start.x + 45, 0)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await checkPosition()
  expect(await button('Undo').isDisabled()).toBe(true)
  await button('Variable Prior grade').click()
  await field('Variable name').fill('Baseline grade')
  // Hover waits for a stable, visible target without committing the focused name.
  await box.hover()
  const from = await center(box)
  expect(await field('Variable name').evaluate((el) => el === document.activeElement)).toBe(true)
  await page.mouse.down()
  await page.mouse.move(from.x + 32, from.y + 40, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await center(box)).x).toBeCloseTo(from.x + 32, 0)
  expect(await button('Variable Baseline grade').count()).toBe(1)
  await button('Undo').click()
  await checkPosition()
  await button('Redo').click()
  await expect.poll(async () => (await center(box)).x).toBeCloseTo(from.x + 32, 0)
  await page.keyboard.press('Control+z')
  await checkPosition()

  await distance.press('ArrowRight')
  expect((await center(distance.locator('rect'))).x).toBeGreaterThan(start.x)
  await button('Undo').click()
  await distance.click()
  await drag(page, distance.locator('.grip'), button('Variable Practice'))
  const link = button('Arrow from Distance to Practice')
  await link.waitFor()
  expect(await field('Effect').inputValue()).toBe('0.2')
  await field('Effect').fill('-0.65')
  await drag(page, link.locator('[data-end="to"]'), button('Variable Score'))
  const reconnected = button('Arrow from Distance to Score')
  await reconnected.waitFor()
  expect(await field('Effect').inputValue()).toBe('-0.65')
  await button('Reverse arrow').click()
  await page.getByText(/This would make a loop.*Distance → Tutoring → Score → Distance/).waitFor()
  expect(await reconnected.count()).toBe(1)
  await reconnected.press('Delete')
  await page.locator('#node-2:focus').waitFor()
  expect(await reconnected.count()).toBe(0)
  await button('Add variable').click()
  await field('Variable name').fill('Age')
  await field('Variable name').press('Enter')
  await field('Measured').uncheck()
  const age = button('Variable Age')
  expect(await age.textContent()).toContain('Hidden')
  await age.press('Delete')
  await page.locator('#node-6:focus').waitFor()
  await page.keyboard.press('Control+z')
  await age.waitFor()
  await page.keyboard.press('Control+Shift+z')
  expect(await age.count()).toBe(0)

  await button('Arrange').click()
  expect(await page.getByText('Valid adjustment').count()).toBe(1)
  await button('Tutoring example').click()
  await field('Prior grade').uncheck()
  await page.getByText('Check the adjustment').waitFor()
  await field('Prior grade').check()
  const downloadEvent = page.waitForEvent('download')
  await button('Save graph').click()
  const file = await downloadEvent
  const saved = await readFile(await file.path(), 'utf8')
  expect(readGraph(saved).study).toEqual(tutoring)
  await button('New graph').click()
  expect(await page.locator('.vertex').count()).toBe(0)
  await button('Open').click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'study.json', mimeType: 'application/json', buffer: Buffer.from(saved) })
  await distance.waitFor()
  expect(await page.locator('.edge').count()).toBe(9)

  // The .NET export uses a different size and target from the built-in study.
  const example = fileURLToPath(new URL('./tutoring.dotnet.json', import.meta.url))
  await button('Open').click()
  await page.locator('input[type=file]').setInputFiles(example)
  await page.locator('#add-variable:focus').waitFor()
  expect(await field('People').inputValue()).toBe('184')
  expect(await field('Target power').inputValue()).toBe('89.5')
  await field('People').fill('210')
  await field('People').press('Enter')
  await page.getByRole('status', { name: 'Analysis summary' }).getByText('172', { exact: true }).waitFor()
  const exported = page.waitForEvent('download')
  await button('Save graph').click()
  const roundTrip = await readFile(await (await exported).path(), 'utf8')
  const original = JSON.parse(await readFile(example, 'utf8')) as Record<string, unknown>
  expect(JSON.parse(roundTrip)).toEqual({ ...original, people: 210 })

  await button('Open').click()
  const paste = page.getByRole('textbox', { name: /paste DAGitty/ })
  await paste.fill('{"version":1,"version":1}')
  await button('Open text').click()
  await page.getByText(/duplicate field/).waitFor()
  expect(await page.locator('.vertex').count()).toBe(7)
  await paste.fill(JSON.stringify({ ...original, version: 2 }))
  await button('Open text').click()
  await page.getByText(/Unsupported graph version/).waitFor()
  expect(await field('People').inputValue()).toBe('210')
  await paste.fill('dag { A [e] B [o] A -> B }')
  await button('Open text').click()
  await page.getByText(/Each arrow starts at 0.2/).waitFor()
  await page.locator('#add-variable:focus').waitFor()
  await button('Arrow from A to B').press('r')
  await button('Arrow from B to A').waitFor()
  await button('Delete arrow').click()
  await page.locator('#node-1:focus').waitFor()
  await button('Add arrow').press('Enter')
  await page.getByRole('combobox', { name: 'From' }).selectOption({ label: 'A' })
  await page.getByRole('combobox', { name: 'To', exact: true }).selectOption({ label: 'B' })
  await button('Connect').press('Enter')
  await page.locator('#edge-0:focus').waitFor()
  await button('Add variable').press('Enter')
  await page.locator('#variable-name:focus').waitFor()
  await field('Variable name').fill('C')
  await field('Variable name').press('Enter')
  await button('Arrow from A to B').press('Enter')
  const to = page.getByRole('combobox', { name: 'To', exact: true })
  // Move on before the next animation frame, while the diagram still has a pending focus request.
  await to.evaluate((select) => {
    select.addEventListener('change', () => queueMicrotask(() => document.getElementById('people')?.focus()), {
      once: true,
    })
  })
  await to.selectOption({ label: 'C' })
  await button('Arrow from A to C').waitFor()
  const focused = await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => resolve(document.activeElement?.id))),
  )
  expect(focused).toBe('people')
  await page.getByRole('combobox', { name: 'Cause', exact: true }).selectOption({ label: 'B' })
  await page.getByRole('combobox', { name: 'Outcome', exact: true }).selectOption({ label: 'C' })
  await field('People').fill('321')
  await field('Target power').fill('90')
  await field('Target power').press('Enter')
  const editedDownload = page.waitForEvent('download')
  await button('Save graph').click()
  const edited = await readFile(await (await editedDownload).path(), 'utf8')
  expect(readGraph(edited).study).toMatchObject({
    cause: 1,
    outcome: 2,
    people: 321,
    targetPercent: 90,
    arrows: [{ from: 0, to: 2, effect: 0.2 }],
  })

  await button('Open').click()
  await paste.fill('dag { A -> B -> C -> D -> E -> F -> G -> H }')
  await button('Open text').click()
  const height = () =>
    page.getByRole('group', { name: 'Study diagram' }).evaluate((svg) => svg.getBoundingClientRect().height)
  const tall = await height()
  await button('Arrow from D to E').click()
  await button('Delete arrow').click()
  expect(await height()).toBe(tall)
  const tallDownload = page.waitForEvent('download')
  await button('Save graph').click()
  const tallFile = await readFile(await (await tallDownload).path(), 'utf8')
  expect(JSON.parse(tallFile)).toMatchObject({ lines: 8 })
  await button('Arrange').click()
  expect(await height()).toBeLessThan(tall)
  await button('Open').click()
  await paste.fill(tallFile)
  await button('Open text').click()
  expect(await height()).toBe(tall)

  const cause = page.getByRole('combobox', { name: 'Cause', exact: true })
  const outcome = page.getByRole('combobox', { name: 'Outcome', exact: true })
  const summary = page.getByRole('status', { name: 'Analysis summary' })
  const compare = button('Compare')
  await button('Open').click()
  await paste.fill('dag { X [e,o] W [e] V [e] U [latent] W -> X V -> X }')
  await button('Open text').click()
  await summary.getByText('Choose the cause.').waitFor()
  expect(await compare.count()).toBe(0)
  expect(await button('Copy report').count()).toBe(0)
  await page.getByText(/possible causes are W and V/).waitFor()
  expect(await cause.locator('option').allTextContents()).toEqual(['Choose…', 'W', 'V'])
  expect(await outcome.locator('option:checked').textContent()).toBe('X')
  await cause.selectOption({ label: 'V' })
  await compare.waitFor()
  await button('Undo').click()
  await summary.getByText('Choose the cause.').waitFor()
  await button('Redo').click()
  await compare.waitFor()
  await outcome.selectOption({ label: 'V' })
  expect(await cause.locator('option:checked').textContent()).toBe('X')

  await button('Open').click()
  await paste.fill('dag { T [e] Y [o] Z [o] T -> Y T -> Z }')
  await button('Open text').click()
  await summary.getByText('Choose the outcome.').waitFor()
  expect(await outcome.locator('option').allTextContents()).toEqual(['Choose…', 'Y', 'Z'])
  await outcome.selectOption({ label: 'Z' })
  await compare.waitFor()
  await page.getByText('Z ~ T', { exact: true }).waitFor()
  await button('Variable Z').click()
  await field('Measured').uncheck()
  expect(await outcome.locator('option:checked').textContent()).toBe('Z (hidden)')
  expect(await cause.locator('option').allTextContents()).not.toContain('Z (hidden)')
}
