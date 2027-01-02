import { type Analysis, type Choice, type Remedy, smallestEffect, peopleLimit } from './analysis.ts'
import { variable, type Study } from './graph.ts'
import { writeGraph } from './graph-file.ts'
import { formula } from './regression.ts'
import { reportWriter } from './report.ts'
import { count, percent, points } from './summary.ts'

function amount(value: number | null) {
  if (value === null) return 'Unavailable'
  if (Math.abs(value) < 1e-12) return '0.00'
  return Math.abs(value) < 0.005 ? points(value) : value.toFixed(2)
}

function size(choice: Choice) {
  if (!choice.valid || choice.finds === null || Math.abs(choice.finds) <= smallestEffect) return 'None'
  return choice.peopleNeeded === null ? 'Over ' + count(peopleLimit) : count(choice.peopleNeeded)
}

function describeFrontDoor(result: Analysis, name: (id: number) => string) {
  const analysis = result.frontDoor
  if (!analysis || analysis.finds === null) return null
  const { carriers, others, steps, finds } = analysis
  const cause = name(result.cause)
  const outcome = name(result.outcome)
  const through = new Intl.ListFormat('en-US').format(carriers.map(name))
  const single = carriers.length === 1
  const rows = steps.map(({ carrier, fromCause }) => [
    formula({ cause, outcome: name(carrier), adjusted: [] }),
    cause,
    amount(fromCause),
  ])
  rows.push([
    formula({ cause, outcome, adjusted: [...carriers, ...others].map(name) }),
    through,
    steps.map((step) => amount(step.toOutcome)).join(', '),
  ])
  const method = single
    ? 'Multiply the two coefficients.'
    : 'For each of ' + through + ', multiply the two coefficients and then add the products.'
  const estimate = 'The front-door estimate through ' + through + ' in a large study is ' + amount(finds) + '.'
  return {
    title: 'Front-door analysis',
    estimate,
    subtitle:
      method +
      ' ' +
      estimate +
      ' The planner cannot calculate power or sample size for this combination of coefficients.',
    headings: ['Regression', 'Keep coefficients for', 'Estimate'],
    rows,
    caution:
      'Check that every causal path from ' +
      cause +
      ' to ' +
      outcome +
      ' passes through ' +
      (single ? through : 'at least one of ' + through) +
      '. Check whether anything missing from the graph affects ' +
      (single ? through : 'any of them') +
      ' and also affects ' +
      cause +
      ' or ' +
      outcome +
      '.',
  }
}

export function describeAnalysis(study: Study, result: Analysis) {
  const { cause, outcome, people, targetPercent, current, impossible, effect, fault } = result
  const name = (id: number) => variable(study, id).name
  const names = (ids: number[]) => (ids.length ? ids.map(name).join(', ') : 'None')
  const regression = formula({
    cause: name(cause),
    outcome: name(outcome),
    adjusted: current.adjusted.map(name),
  })
  const frontDoor = describeFrontDoor(result, name)
  const target = count(targetPercent) + '%'
  const difference = (choice: Choice) => (effect === null || choice.finds === null ? null : choice.finds - effect)
  const zero = effect !== null && Math.abs(effect) <= smallestEffect
  function notice() {
    if (impossible) {
      const reason =
        impossible.explained > 1 ? 'more than its total variation' : 'too much to estimate the effects reliably'
      return (
        'The causes of ' +
        name(impossible.id) +
        ' explain ' +
        percent(impossible.explained) +
        ' of its variation, ' +
        reason +
        '. Reduce one or more incoming effects.'
      )
    }
    if (current.finds === null)
      return 'The variables are too closely related for a reliable estimate. Check the effects.'
    if (fault) {
      const path = fault.path
        .map((v, i) => {
          const previous = fault.path[i - 1]
          const connector = i === 0 ? '' : fault.arrows[i - 1]?.from === previous ? ' → ' : ' ← '
          return connector + name(Number(v))
        })
        .join('')
      if (!result.hasAnswer) {
        const alternative = frontDoor
          ? ' A front-door analysis can estimate the total effect.'
          : result.effectArrows.length
            ? ' Another kind of analysis may work.'
            : ''
        return (
          'No adjustment using the measured variables answers the question.' +
          alternative +
          ' ' +
          fault.message +
          ' ' +
          path
        )
      }
      const reason =
        amount(difference(current)) === '0.00'
          ? 'The estimates agree to two decimals, but the graph still allows bias.'
          : 'More people cannot remove this bias.'
      return [reason, fault.message, path].join(' ')
    }
    if (zero)
      return result.effectArrows.length
        ? 'The paths have a combined effect at or near zero. There is no effect to plan for.'
        : 'There is no causal path from ' + name(cause) + ' to ' + name(outcome) + '.'
    if (current.peopleNeeded === null)
      return 'The target needs more than ' + count(peopleLimit) + ' people. The search stopped there.'
    return (
      'This choice estimates the total effect of ' +
      name(cause) +
      ' on ' +
      name(outcome) +
      ' under the assumptions in the graph.'
    )
  }
  const metrics = [
    ['Total effect', amount(effect)],
    [frontDoor ? 'Selected regression' : 'Estimated effect', amount(current.finds)],
    ['Bias', amount(difference(current))],
    [
      current.valid ? 'Power' : 'Significant results',
      current.power === null ? 'Unavailable' : zero && current.valid ? 'None' : percent(current.power),
    ],
    ['People for ' + target, size(current)],
  ] as const
  const valid = result.choices.filter((c) => c.valid).length
  const compared = result.choices.length
  const complete = compared === result.choiceCount
  const coverage =
    compared === 1
      ? 'There are no other measured variables to adjust for.'
      : complete
        ? count(valid) + ' of ' + count(compared) + ' choices are valid.'
        : 'Partial comparison. Showing ' +
          count(compared) +
          ' of ' +
          count(result.choiceCount) +
          ' choices, including the current selection and up to 50 minimal sets.'
  const predictionNote = !result.predictions.length
    ? 'The graph implies no independence between measured pairs.'
    : (result.hasAllPredictions ? '' : 'Partial list. Showing the first 100 predictions. ') +
      'If the graph is right, each pair is independent among people who match on the listed variables. A disagreement calls the graph into question.'
  function row(choice: Choice) {
    return [
      names(choice.adjusted),
      choice.valid ? 'Valid' : 'Invalid',
      amount(choice.finds),
      amount(difference(choice)),
      choice.power === null ? 'Unavailable' : percent(choice.power),
      size(choice),
    ]
  }
  function rescales(r: Remedy) {
    return r.randomize?.some(({ from, to, effect: revised }) => {
      const original = study.arrows.find((a) => a.from === from && a.to === to)
      return original && Math.abs(original.effect - revised) > 1e-6
    })
  }
  function remedy(r: Remedy) {
    return r.randomize ? 'Randomize ' + name(cause) : 'Measure ' + names(r.measure)
  }
  const note =
    'Effects are in standard deviations of ' +
    name(outcome) +
    ' per standard deviation of ' +
    name(cause) +
    '. The one-sided test uses level 0.025. Its power applies to the causal question only when the chosen adjustment is valid.'
  return {
    name,
    names,
    frontDoor,
    regression,
    notice: notice(),
    metrics,
    coverage,
    predictionNote,
    row,
    remedy,
    rescales,
    note,
    headings: ['Adjust for', 'Validity', 'Estimate', 'Bias', 'Significant at ' + count(people), 'People for ' + target],
    predictions: result.predictions.map((p) => [name(p.first), name(p.second), names(p.given)]),
    predictionHeadings: ['First variable', 'Second variable', 'Hold constant'],
  }
}

export function analysisReport(study: Study, result: Analysis) {
  const { heading, paragraph, addTable, finish } = reportWriter()
  const view = describeAnalysis(study, result)
  const { name, names } = view
  heading(1, 'Causal graph')
  heading(2, 'Selected analysis')
  addTable(
    ['Question', 'Value'],
    [
      ['Cause', name(result.cause)],
      ['Outcome', name(result.outcome)],
      ['Adjust for', names(result.current.adjusted)],
      ['Regression', view.regression],
      ['People', count(result.people)],
      ['Target power', count(result.targetPercent) + '%'],
      ['Adjustment', result.current.valid ? 'Valid' : 'Invalid'],
    ],
  )
  paragraph(view.notice)
  if (!result.impossible) {
    addTable(
      ['Result', 'Value'],
      view.metrics.map(([label, value]) => [label, value]),
    )
    paragraph(view.note)
    if (view.frontDoor) {
      const { title, subtitle, headings, rows, caution } = view.frontDoor
      heading(2, title)
      paragraph(subtitle)
      addTable(headings, rows)
      paragraph(caution)
    }
  }
  heading(2, 'Assumed effects')
  const label = (id: number) => name(id) + (variable(study, id).isMeasured ? '' : ' (hidden)')
  addTable(
    ['Cause', 'Affects', 'Effect'],
    study.arrows.map((a) => [label(a.from), label(a.to), String(a.effect)]),
  )
  if (!result.impossible) {
    heading(2, 'Compare adjustments')
    paragraph(view.coverage)
    addTable(view.headings, result.choices.map(view.row))
    if (result.remedies.length) {
      heading(2, 'Changes to the study')
      paragraph(
        'Each change gives a valid adjustment.' +
          (result.remedies.some(view.rescales) ? ' Randomization changes the scale of the effects.' : ''),
      )
      addTable(
        ['Change', 'Adjust for', 'Estimate', 'Power', 'People for ' + count(result.targetPercent) + '%'],
        result.remedies.map((r) => [
          view.remedy(r),
          names(r.choice.adjusted),
          amount(r.choice.finds),
          r.choice.power === null ? 'Unavailable' : percent(r.choice.power),
          size(r.choice),
        ]),
      )
    }
  }
  heading(2, 'Predictions')
  paragraph(view.predictionNote)
  if (view.predictions.length) addTable(view.predictionHeadings, view.predictions)
  return finish()
}

// Embed data as a quoted JSON string. Names can contain punctuation and TypeScript syntax.
export function analysisCode(study: Study) {
  return [
    "import { analyze } from './src/analysis.ts'",
    "import { readGraph } from './src/graph-file.ts'",
    "import { analysisReport } from './src/analysis-report.ts'",
    '',
    'const { study } = readGraph(' + JSON.stringify(writeGraph(study)) + ')',
    'const result = analyze(study)',
    'console.log(analysisReport(study, result).markdown)',
    '',
  ].join('\n')
}
