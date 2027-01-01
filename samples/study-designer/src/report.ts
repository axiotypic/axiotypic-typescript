import { factories, searchLimit, type StudyPlan } from './planner.ts'
import { describePlan, percent } from './summary.ts'

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

const line = (values: string[]) => '| ' + values.join(' | ') + ' |'

const row = (values: string[], cell: string) =>
  '<tr>' + values.map((v) => `<${cell}>${escapeHtml(v)}</${cell}>`).join('') + '</tr>'

// Both clipboard formats describe the same figures and include the same rows as the page.
export function report(plan: StudyPlan) {
  const { assumptions, metrics, goals, notices, headings, table, descriptions } = describePlan(plan)
  const markdown: string[] = []
  const html: string[] = []
  function heading(depth: number, text: string) {
    markdown.push('#'.repeat(depth) + ' ' + text)
    html.push(`<h${depth}>${escapeHtml(text)}</h${depth}>`)
  }
  function paragraph(text: string) {
    markdown.push(text)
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

  heading(1, 'Power and assurance')
  heading(2, 'Assumptions')
  addTable(['Assumption', 'Value'], assumptions)
  heading(2, 'Results')
  for (const notice of notices) paragraph(notice)
  const results = [...metrics.map((m) => [m.name, m.value, m.note]), ...goals.map((g) => [g.name, g.value, ''])]
  if (plan.sizes.assurance)
    results.push(['Assurance ceiling', percent(plan.sizes.assurance.ceiling), 'Chance of a true gain.'])
  addTable(['Result', 'Value', 'Note'], results)
  paragraph(descriptions.estimates)
  if (plan.sizes.assurance) paragraph(descriptions.plausible)
  paragraph(descriptions.sensitivity)
  heading(2, 'Chances by size')
  paragraph(descriptions.chances)
  addTable(headings, table)
  return { markdown: markdown.join('\n\n'), html: html.join('\n') }
}

export function exampleCode({ input }: StudyPlan) {
  const { design, size, standardDeviation, gain, gainStandardDeviation, claim, level, target } = input
  const factory = 'PlannedTTest.' + factories[design]
  const both = claim === 'GainOrLoss'
  const lines = [
    `import { ${gainStandardDeviation === null ? '' : 'NormalDistribution, '}PlannedTTest } from '@axiotypic/statistics'`,
    '',
    `const test = ${factory}(${standardDeviation}, '${both ? 'TwoSided' : 'Greater'}', ${level})`,
    `const size = ${size}`,
    `const gain = ${gain}`,
    `const target = ${target}`,
    'const { power, exaggeration } = test.getResult(size, gain)',
    `const forPower = test.findSize(target, gain, ${searchLimit})`,
    'console.log({ power, exaggeration, sizeForPower: forPower.size ?? forPower.status })',
  ]
  if (gainStandardDeviation === null) {
    lines.push('console.log({ smallestGain: test.findEffect(size, target) })')
  } else {
    lines.push('', `const gains = new NormalDistribution(gain, ${gainStandardDeviation})`)
    if (both)
      lines.push(
        '// Only significant gains count for assurance.',
        `const gainTest = ${factory}(${standardDeviation}, 'Greater', ${level / 2})`,
      )
    const success = both ? 'gainTest' : 'test'
    lines.push(
      `const assurance = ${success}.getProbabilityOfSuccess(size, gains)`,
      `const needed = ${success}.findSize(target, gains, ${searchLimit})`,
      'console.log({ assurance, ceiling: needed.ceiling, sizeForAssurance: needed.size ?? needed.status })',
    )
  }
  return lines.join('\n') + '\n'
}
