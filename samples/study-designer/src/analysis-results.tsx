import { createColumnHelper, FlexRender, tableFeatures, useTable } from '@tanstack/react-table'
import { useNavigate, useRouteContext } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { applyRemedy, questionProblem, type Analysis } from './analysis.ts'
import { analysisCode, analysisReport, type describeAnalysis } from './analysis-report.ts'
import { adjust, type Study } from './graph.ts'
import { Icon } from './icon.tsx'
import { Share } from './share.tsx'
import { studyFromGraph } from './study-from-graph.ts'
import { startAnalysis } from './work.ts'

export function useAnalysis(study: Study) {
  // The calculation uses IDs. A rename or move only changes how we display its result.
  const problem = questionProblem(study)
  const key = problem
    ? null
    : JSON.stringify(study, (field, value: unknown) =>
        field === 'x' || field === 'y' || field === 'name' || field === 'lines' ? undefined : value,
      )
  const [last, setLast] = useState<{ key: string; result: Analysis | null }>()
  useEffect(() => {
    if (!key) return undefined
    return startAnalysis(study, (result) => setLast({ key, result }))
  }, [key])
  const result = last?.key === key ? last.result : undefined
  const message =
    problem ??
    (result === null ? 'Could not calculate the comparison. Check the graph and try again.' : 'Comparing adjustments…')
  return { result, message, problem }
}

type View = ReturnType<typeof describeAnalysis>

export function AnalysisSummary({ view, message, warning }: { view: View | null; message: string; warning: boolean }) {
  return (
    <section aria-label="Analysis summary" className="panel analysis-summary" role="status">
      {view ? (
        <>
          {view.metrics.map(([label, value], i) => (
            <div key={label} className={warning && (i === 1 || i === 2) ? 'caution' : ''}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
          <button type="button" onClick={() => document.getElementById('selected-analysis')?.focus()}>
            <Icon name="table" /> Compare
          </button>
          {view.frontDoor && <p>{view.frontDoor.estimate}</p>}
        </>
      ) : (
        <p>{message}</p>
      )}
    </section>
  )
}

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, string[]>()

function Table({
  title,
  subtitle,
  headings,
  rows,
  caution,
  pageSize = 8,
  selected,
  choose,
}: {
  title: string
  subtitle: string
  headings: string[]
  rows: string[][]
  caution?: string
  pageSize?: number
  selected?: number
  choose?: (index: number) => void
}) {
  const [page, setPage] = useState(0)
  const start = page * pageSize
  const columns = helper.columns(
    headings.map((header, index) => helper.accessor((row) => row[index], { id: header, header })),
  )
  const table = useTable({ features, columns, data: rows.slice(start, start + pageSize) })
  return (
    <section className="panel analysis-table">
      <div className="heading">
        <h2>
          <Icon name="table" />
          {title}
        </h2>
        {rows.length > pageSize && (
          <div className="pagination">
            <button type="button" disabled={!page} aria-label={'Previous ' + title} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <span aria-live="polite">
              {start + 1}–{Math.min(rows.length, start + pageSize)} of {rows.length}
            </span>
            <button
              type="button"
              disabled={start + pageSize >= rows.length}
              aria-label={'Next ' + title}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        )}
      </div>
      <p>{subtitle}</p>
      {!!rows.length && (
        <div className="scroll-table">
          <table aria-label={title} className={choose ? 'choice-table' : undefined}>
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => (
                    <th key={header.id} scope="col">
                      <FlexRender header={header} />
                    </th>
                  ))}
                  {choose && <th scope="col">Choice</th>}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => {
                const index = start + row.index
                const active = index === selected
                return (
                  <tr key={row.id} className={active ? 'current' : undefined}>
                    {row.getAllCells().map((cell, i) => (
                      <td key={cell.id} data-heading={headings[i]}>
                        {choose && i === 1 ? (
                          <span className={row.original[i] === 'Valid' ? 'valid-choice' : 'invalid-choice'}>
                            {row.original[i]}
                          </span>
                        ) : (
                          <FlexRender cell={cell} />
                        )}
                      </td>
                    ))}
                    {choose && (
                      <td>
                        {active ? (
                          'Selected'
                        ) : (
                          <button
                            type="button"
                            aria-label={'Use adjustment: ' + row.original[0]}
                            onClick={() => choose(index)}
                          >
                            Use
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {caution && <p className="caution">{caution}</p>}
    </section>
  )
}

export function AnalysisResults({
  study,
  result,
  view,
  change,
}: {
  study: Study
  result: Analysis
  view: View
  change: (study: Study) => void
}) {
  const { power } = useRouteContext({ from: '/causal' })
  const navigate = useNavigate()
  const next = studyFromGraph(study, result, power.state.values)
  const best = result.choices[0]
  function planStudy() {
    if (!next) return
    power.reset(next, { keepDefaultValues: true })
    void navigate({ to: '/power' })
  }

  function choose(index: number) {
    const row = result.choices[index]
    if (row) change(adjust(study, row.adjusted))
    document.getElementById('selected-analysis')?.focus()
  }
  return (
    <div className="analysis-results">
      <section className="panel selected-analysis">
        <div className="heading">
          <h2>
            <Icon name="chart" /> Selected analysis
          </h2>
          <Share content={{ report: () => analysisReport(study, result), code: () => analysisCode(study) }} />
        </div>
        <div className="formula">{view.regression}</div>
        <p className={result.fault || result.impossible ? 'caution' : ''}>{view.notice}</p>
        {!result.impossible && (
          <>
            <p>{view.note}</p>
            <div className="graph-actions">
              {next && (
                <button type="button" className="filled" onClick={planStudy}>
                  <Icon name="chart" /> Plan this study in Power and assurance
                </button>
              )}
              {best?.valid && result.current !== best && best.peopleNeeded !== null && (
                <button type="button" className="outlined" onClick={() => choose(0)}>
                  Use the smallest study shown · {view.names(best.adjusted)} · {best.peopleNeeded} people
                </button>
              )}
            </div>
          </>
        )}
      </section>
      {view.frontDoor && <Table {...view.frontDoor} pageSize={view.frontDoor.rows.length} />}
      {!result.impossible && result.remedies.length > 0 && (
        <section className="panel remedies">
          <h2>{view.frontDoor ? 'Other ways to answer the question' : 'Changes that would make adjustment work'}</h2>
          {result.remedies.map((r) => (
            <div key={view.remedy(r)}>
              <button className="outlined" type="button" onClick={() => change(applyRemedy(study, r))}>
                {view.remedy(r)}
              </button>
              <p>
                {r.randomize &&
                  (view.rescales(r)
                    ? 'Remove incoming arrows and rescale the remaining effects. '
                    : 'Remove incoming arrows. ')}
                {r.choice.adjusted.length
                  ? 'Adjust for ' + view.names(r.choice.adjusted) + '. '
                  : 'No adjustment needed. '}
                {r.choice.peopleNeeded !== null &&
                  r.choice.peopleNeeded + ' people for ' + result.targetPercent + '% power.'}
              </p>
            </div>
          ))}
        </section>
      )}
      {!result.impossible && (
        <Table
          title="Compare adjustments"
          subtitle={
            view.coverage +
            (result.hasAnswer && result.choices.length > 1
              ? ' Valid choices come first, ordered by the number of people needed.'
              : '')
          }
          headings={view.headings}
          rows={result.choices.map(view.row)}
          selected={result.choices.indexOf(result.current)}
          choose={choose}
        />
      )}
      <Table
        title="Predictions"
        subtitle={view.predictionNote}
        headings={view.predictionHeadings}
        rows={view.predictions}
      />
    </div>
  )
}
