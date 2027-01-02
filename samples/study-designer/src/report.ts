import { factories, searchLimit, type StudyPlan } from './planner.ts'
import { describePlan, percent } from './summary.ts'

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// A graph can supply variable names containing table separators or markup.
const line = (values: string[]) =>
  '| ' + values.map((v) => escapeHtml(v).replaceAll(/[\\|`*_[\]]/g, '\\$&')).join(' | ') + ' |'

const row = (values: string[], cell: string) =>
  '<tr>' + values.map((v) => `<${cell}>${escapeHtml(v)}</${cell}>`).join('') + '</tr>'

// Both clipboard formats describe the same figures and include the same rows as the page.
export function reportWriter() {
  const markdown: string[] = []
  const html: string[] = []
  function heading(depth: number, text: string) {
    markdown.push('#'.repeat(depth) + ' ' + text)
    html.push(`<h${depth}>${escapeHtml(text)}</h${depth}>`)
  }
  function paragraph(text: string) {
    markdown.push(escapeHtml(text).replaceAll(/[\\|`*_[\]]/g, '\\$&'))
    html.push('<p>' + escapeHtml(text) + '</p>')
  }
  function addTable(labels: string[], rows: string[][]) {
    markdown.push([line(labels), line(labels.map(() => '---')), ...rows.map(line)].join('\n'))
    html.push(
      '<table><thead>' +
        row(labels, 'th') +
        '</thead><tbody>' +
        rows.map((values) => row(values, 'td')).join('') +
        '</tbody></table>',
    )
  }

  function finish() {
    return { markdown: markdown.join('\n\n'), html: html.join('\n') }
  }
  return { heading, paragraph, addTable, finish }
}

export function report(plan: StudyPlan) {
  const { assumptions, metrics, goals, notices, headings, table, descriptions } = describePlan(plan)
  const { heading, paragraph, addTable, finish } = reportWriter()
  heading(1, 'Power and assurance')
  heading(2, 'Assumptions')
  addTable(['Assumption', 'Value'], assumptions)
  heading(2, 'Results')
  for (const notice of notices) paragraph(notice)
  const results = [...metrics.map((m) => [m.name, m.value, m.note]), ...goals.map((g) => [g.name, g.value, ''])]
  if (plan.sizes.assurance)
    results.push(['Assurance ceiling', percent(plan.sizes.assurance.ceiling), descriptions.ceiling])
  addTable(['Result', 'Value', 'Note'], results)
  paragraph(descriptions.estimates)
  if (plan.sizes.assurance) paragraph(descriptions.plausible)
  paragraph(descriptions.sensitivity)
  heading(2, 'Chances by size')
  paragraph(descriptions.chances)
  if (plan.width !== null) paragraph(descriptions.precision)
  addTable(headings, table)
  return finish()
}

export function exampleCode({ input, matters, width }: StudyPlan) {
  const { design, size, standardDeviation, gain, gainStandardDeviation, claim, level, target } = input
  const regression = input.design === 'Regression' ? input.regression : null
  const imports = [
    ...(gainStandardDeviation === null ? [] : ['NormalDistribution']),
    ...(regression ? [] : ['PlannedTTest']),
  ]
  const factory =
    design === 'Regression'
      ? `regressionTest(${standardDeviation} * ${input.regression.spread}, ${input.regression.adjusted.length}`
      : `PlannedTTest.${factories[design]}(${standardDeviation}`
  const direction = regression?.lowersOutcome ? 'Less' : 'Greater'
  const both = claim === 'GainOrLoss'
  const lines = [
    ...(imports.length ? [`import { ${imports.join(', ')} } from '@axiotypic/statistics'`] : []),
    ...(regression ? ["import { regressionTest } from './src/regression.ts'"] : []),
    ...(both ? ["import { intervalPrecision } from './src/interval.ts'"] : []),
    '',
    `const test = ${factory}, '${both ? 'TwoSided' : direction}', ${level})`,
    `const size = ${size}`,
    ...(regression?.lowersOutcome ? ['// A lower outcome is a gain, so the coefficient is negative.'] : []),
    `const gain = ${regression?.lowersOutcome ? -gain : gain}`,
    `const target = ${target}`,
    `const { power, exaggeration${both ? ', wrongSignRate' : ''} } = test.getResult(size, gain)`,
    `const forPower = test.findSize(target, gain, ${searchLimit})`,
    'console.log({ power, exaggeration, sizeForPower: forPower.size ?? forPower.status })',
  ]
  if (gainStandardDeviation === null) {
    lines.push('console.log({ smallestGain: Math.abs(test.findEffect(size, target)) })')
  } else {
    lines.push('', `const gains = new NormalDistribution(gain, ${gainStandardDeviation})`)
    if (both)
      lines.push(
        '// Only significant gains count for assurance.',
        `const gainTest = ${factory}, '${direction}', ${level / 2})`,
      )
    const success = both ? 'gainTest' : 'test'
    if (matters) lines.push(`const minimumGain = ${regression?.lowersOutcome ? -matters : matters}`)
    const minimum = matters ? ', minimumGain' : ''
    lines.push(
      `const assurance = ${success}.getProbabilityOfSuccess(size, gains${minimum})`,
      `const needed = ${success}.findSize(target, gains, ${searchLimit}${minimum})`,
      'console.log({ assurance, ceiling: needed.ceiling, sizeForAssurance: needed.size ?? needed.status })',
    )
  }
  if (width !== null) {
    const kind = regression ? `{ adjusted: ${regression.adjusted.length} }` : `'${design}'`
    const spread = regression ? `${standardDeviation} * ${regression.spread}` : String(standardDeviation)
    lines.push(
      '',
      `const interval = intervalPrecision(${kind}, ${spread}, ${level}, ${width})`,
      `const forWidth = interval.findSize(target, ${searchLimit})`,
      'console.log({ wrongSignRate, narrow: interval.probabilityAt(size), sizeForWidth: forWidth.size ?? forWidth.status })',
    )
  }
  return lines.join('\n') + '\n'
}
