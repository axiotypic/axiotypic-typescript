import { NormalDistribution } from '@axiotypic/statistics'
import { useEffect, useRef, useState } from 'react'
import { SizeTable } from './comparison.tsx'
import { units } from './inputs.ts'
import { Plot } from './results.tsx'
import { Share } from './share.tsx'
import { simulate, type SimulationState } from './simulation.ts'
import type { SimulationRequest } from './simulation-inputs.ts'
import { describeSimulation, simulationCode, simulationReport } from './simulation-report.ts'
import { count } from './summary.ts'

function distribution(mean: number, spread: number) {
  const normal = new NormalDistribution(mean, spread)
  return Array.from({ length: 81 }, (_, i) => {
    const x = mean + ((i - 40) / 10) * spread
    return { x, y: normal.density(x) }
  })
}

function Assumptions({ plan }: Pick<SimulationRequest, 'plan'>) {
  const { priorMean, priorStandardDeviation, gain, gainStandardDeviation } = plan
  const series = [
    {
      label: 'Prior for analysis',
      color: '#6c50ba',
      data: distribution(priorMean, priorStandardDeviation),
      fill: true,
    },
  ]
  if (gainStandardDeviation !== null) {
    series.push({
      label: 'Plausible gains',
      color: '#00796f',
      data: distribution(gain, gainStandardDeviation),
      fill: true,
    })
  }
  const description =
    'The prior describes what you believe before seeing the data. ' +
    (gainStandardDeviation === null
      ? 'The dashed line marks the fixed gain.'
      : 'Plausible gains describe how the true gain varies across studies.')
  return (
    <Plot
      title="Prior and possible gains"
      description={description}
      axis="Gain in points"
      series={series}
      limits={gainStandardDeviation === null ? [gain] : []}
    />
  )
}

function Claims({ state, request }: { state: SimulationState; request: SimulationRequest }) {
  const { finished } = state
  const { sizes } = request
  const series = [
    {
      label: 'Claims at the expected gain',
      color: '#00796f',
      data: finished.map((r) => ({ x: r.size, y: r.claims.middle })),
    },
    { label: 'False claims', color: '#b45c1a', data: finished.map((r) => ({ x: r.size, y: r.falseClaims.middle })) },
  ]
  if (request.plan.gainStandardDeviation !== null) {
    series.push({
      label: 'True gain and claim',
      color: '#6c50ba',
      data: finished.flatMap((r) => (r.success ? [{ x: r.size, y: r.success.middle }] : [])),
    })
  }
  return (
    <Plot
      title="Claims by size"
      description="Each point shows the share of studies that met the rule at that size. False claims come from studies with no gain."
      series={series}
      axis={units[request.plan.design]}
      target={request.target}
      whole={sizes.length === 1}
      sizes={sizes}
      markers={series.flatMap((line) => line.data.map((point) => ({ ...point, color: line.color })))}
    />
  )
}

// Power keys this component by the form values. An edit discards the old view
// immediately and aborts its workers, even if the next edit restores the values.
export function Simulation({
  request,
  tryGain,
}: {
  request: SimulationRequest | null
  tryGain: (() => void) | undefined
}) {
  const controller = useRef<AbortController | null>(null)
  const [state, setState] = useState<SimulationState>()
  const [failed, setFailed] = useState(false)
  useEffect(() => () => controller.current?.abort(), [])

  if (!request)
    return (
      <section className="panel prompt">
        <h2>{tryGain ? 'Start with the gain' : 'Check the study inputs'}</h2>
        <p>Enter a gain and valid simulation settings to compare sizes.</p>
        {tryGain && (
          <button type="button" onClick={tryGain}>
            Try a 5-point gain
          </button>
        )}
      </section>
    )

  const { plan, sizes } = request
  const unit = units[plan.design].toLowerCase()
  const total = plan.studies * (plan.gainStandardDeviation === null ? 2 : 3) * sizes.length
  const running = state?.running
  const view = state && describeSimulation(request, state)
  const latest = view?.latest
  async function run() {
    if (controller.current) return
    setFailed(false)
    const active = new AbortController()
    controller.current = active
    try {
      // Each fit reports progress. Limit updates to the page while still showing every size.
      let nextUpdate = 0
      const result = await simulate(plan, sizes, {
        signal: active.signal,
        onProgress(progress) {
          const now = performance.now()
          if (progress.finishedStudies === 0 || now >= nextUpdate) {
            nextUpdate = now + 150
            setState(progress)
          }
        },
      })
      setState(result)
    } catch {
      setFailed(true)
      setState(undefined)
    } finally {
      controller.current = null
    }
  }

  return (
    <div className="preview simulation">
      <section className="panel prompt">
        <div className="heading">
          <h2>Bayesian simulation</h2>
          {running ? (
            <button type="button" onClick={() => controller.current?.abort()}>
              Stop
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => void run()}>
              Run simulation
            </button>
          )}
        </div>
        <p>
          Claim a gain when its probability after seeing the data exceeds {plan.claimAbove}. A 95% interval is narrow if
          it spans at most {plan.narrowWidth} points.
        </p>
        <div role="status">
          {state && running ? (
            <>
              Size {state.finished.length + 1} of {sizes.length} · {count(running)} {unit} ·{' '}
              {count(state.finishedStudies)} of {count(state.studiesPerSize)} studies
            </>
          ) : state?.isStopped ? (
            <>
              Stopped after {state.finished.length} of {sizes.length} sizes.
            </>
          ) : state ? (
            <>Completed {count(total)} studies.</>
          ) : (
            <>
              {count(total)} studies · {count(plan.studies)} per assumption at each size
            </>
          )}
        </div>
        {state && running && (
          <progress aria-label="Studies at this size" max={state.studiesPerSize} value={state.finishedStudies} />
        )}
        {failed && <p role="alert">The browser could not run the simulation. Try again.</p>}
      </section>
      {state && view && latest && (
        <>
          <section className="panel headline">
            <div className="heading">
              <h2>
                At {count(latest.size)} {unit}
              </h2>
              {!running && (
                <Share
                  content={{ report: () => simulationReport(request, state), code: () => simulationCode(request) }}
                />
              )}
            </div>
            <div className="metrics">
              {view.metrics.map(([label, value]) => (
                <div key={label}>
                  <h3>{label}</h3>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          </section>
          <Claims state={state} request={request} />
        </>
      )}
      {view && (
        <div className="rates">
          <SizeTable title="Results by size" headings={view.labels} rows={view.rows} />
          <p>{view.note}</p>
        </div>
      )}
      <Assumptions plan={plan} />
    </div>
  )
}
