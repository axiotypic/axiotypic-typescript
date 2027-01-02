import { useSelector } from '@tanstack/react-form'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Chart, Sizes } from './comparison.tsx'
import { Icon } from './icon.tsx'
import { analysisFor, claims, type defaults, designs, problems, readInputs, units, type StudyInputs } from './inputs.ts'
import type { Forms } from './main.tsx'
import type { SavedWork } from './planner.ts'
import type { Plan } from './precision.ts'
import { formula, meaning } from './regression.ts'
import { Results } from './results.tsx'
import { Share } from './share.tsx'
import { exampleCode, report } from './report.ts'
import { readSimulation } from './simulation-inputs.ts'
import { Simulation } from './simulation-page.tsx'
import { startComparison, type Result } from './work.ts'

function useCalculation(input: Plan | StudyInputs | null) {
  const saved = useRef<SavedWork>(undefined)
  const [finished, setFinished] = useState<{ input: Plan | StudyInputs; result: Result | null }>()
  useEffect(() => {
    if (!input) return undefined
    return startComparison({ input, saved: saved.current }, (result) => {
      if (result && 'sizes' in result) saved.current = { sizes: result.sizes, bySize: result.bySize }
      setFinished({ input, result })
    })
  }, [input])
  // Hide the old result on the render that receives an edit, before the previous worker is stopped.
  return finished?.input === input ? finished.result : undefined
}

function calculation(values: typeof defaults) {
  const study = readInputs(values)
  const { gain, ...other } = problems(study)
  const { size, design, standardDeviation } = study
  const total = other.size ? '–' : (design === 'TwoSample' ? 2 * size : size).toLocaleString('en-US')
  if (Object.values(other).some(Boolean)) return { input: null, total }
  if (values.gain === '' && design !== 'Regression') return { input: { design, size, standardDeviation }, total }
  return { input: gain ? null : study, total }
}

export function Power({ form }: { form: Forms['power'] }) {
  const values = useSelector(form.store, (state) => state.values)
  const { design, uncertain } = values
  const regression = design === 'Regression' ? values.regression : null
  const unit = units[design]
  const simulation = useMemo(
    () => (analysisFor(values) === 'PosteriorProbability' ? readSimulation(values) : null),
    [values],
  )
  const { input, total } = useMemo(
    () => (simulation ? { input: null, total: '' } : calculation(values)),
    [values, simulation],
  )
  const result = useCalculation(input)
  const plan = result && 'planned' in result ? result : undefined
  const size = Number(values.size)

  type Name = keyof ReturnType<typeof problems> | keyof ReturnType<typeof readSimulation>['errors']
  function numberField(name: Name, label: string, suffix?: string) {
    const validate = ({ value }: { value: string }) => {
      const current = { ...form.state.values, [name]: value }
      const bayesian = analysisFor(current) === 'PosteriorProbability'
      if (name === 'gain' && value === '' && !bayesian)
        return current.design === 'Regression' ? 'Enter the gain you expect.' : undefined
      const errors: Partial<Record<Name, string | undefined>> = bayesian
        ? readSimulation(current).errors
        : problems(readInputs(current))
      return errors[name]
    }
    return (
      <form.Field
        name={name}
        validators={{
          onMount: validate,
          onChange: validate,
          onChangeListenTo:
            name === 'targetPercent' ? ['level', 'design', 'meansAnalysis'] : ['design', 'meansAnalysis'],
        }}
      >
        {(field) => (
          <div>
            <label htmlFor={name}>{label}</label>
            <div className={suffix ? 'with-unit' : undefined}>
              <input
                id={name}
                type={name === 'sizes' ? 'text' : 'number'}
                step={['size', 'seed', 'studies'].includes(name) ? '1' : 'any'}
                placeholder={name === 'gain' ? 'Enter a gain' : undefined}
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                aria-invalid={!field.state.meta.isValid}
                aria-describedby={name + '-error'}
              />
              {suffix && <span>{suffix}</span>}
            </div>
            <span className="error" role="alert" id={name + '-error'}>
              {field.state.meta.errors[0]}
            </span>
          </div>
        )}
      </form.Field>
    )
  }

  return (
    <>
      <title>Power and assurance | Study Designer</title>
      <div className="heading planner-heading">
        <h1>Power and assurance</h1>
        {!simulation && (
          <Share
            key={JSON.stringify(values)}
            content={plan ? { report: () => report(plan), code: () => exampleCode(plan) } : undefined}
          />
        )}
      </div>
      <p className="intro">How likely is your study to find a gain, and how many people will it need?</p>
      <div className="grid planner">
        <section className="panel inputs">
          <div className="heading">
            <h2>
              <Icon name="inputs" />
              Study inputs
            </h2>
            <button type="button" onClick={() => form.reset()}>
              <Icon name="reset" />
              Reset
            </button>
          </div>
          <form.Field name="meansAnalysis">
            {(field) => (
              <label>
                Analysis
                <select
                  value={analysisFor(values)}
                  disabled={!!regression}
                  onChange={(event) =>
                    field.handleChange(
                      event.target.value === 'PosteriorProbability' ? 'PosteriorProbability' : 'PValue',
                    )
                  }
                >
                  <option value="PValue">p-value</option>
                  <option value="PosteriorProbability">Posterior probability</option>
                </select>
              </label>
            )}
          </form.Field>
          <form.Field name="design">
            {(field) => (
              <label>
                Study design
                <select
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value as StudyInputs['design'])}
                >
                  {Object.entries(designs).map(([key, label]) =>
                    key !== 'Regression' || values.regression ? (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ) : null,
                  )}
                </select>
              </label>
            )}
          </form.Field>
          {regression && (
            <div className="regression">
              <div className="formula">{formula(regression)}</div>
              <p>{meaning(regression)}</p>
            </div>
          )}
          {numberField('gain', 'Expected gain', 'points')}
          <form.Field name="uncertain">
            {(field) => (
              <label className="check">
                <input
                  type="checkbox"
                  checked={field.state.value}
                  onChange={(event) => field.handleChange(event.target.checked)}
                />
                The gain is uncertain
              </label>
            )}
          </form.Field>
          {uncertain && numberField('gainStandardDeviation', 'Standard deviation of plausible gains', 'points')}
          {uncertain && !simulation && numberField('gainThatMatters', 'Smallest gain that matters', 'points')}
          {numberField(
            'standardDeviation',
            design === 'Paired' ? 'Standard deviation of changes' : 'Score standard deviation',
            'points',
          )}
          {simulation ? (
            <>
              <h3>Prior for the analysis</h3>
              {numberField('priorMean', 'Prior mean', 'points')}
              {numberField('priorStandardDeviation', 'Prior standard deviation', 'points')}
              <h3>Decision rule</h3>
              {numberField('claimAbove', 'Claim a gain above this probability')}
              {numberField('narrowWidth', 'Maximum width of the 95% interval', 'points')}
              <h3>Simulation</h3>
              {numberField('sizes', unit + ' (comma-separated sizes)')}
              {numberField('studies', 'Studies per assumption')}
              <div className="pair">
                {numberField('seed', 'Seed')}
                {numberField('targetPercent', 'Target', '%')}
              </div>
            </>
          ) : (
            <>
              {numberField('size', unit)}
              <form.Field name="claim">
                {(field) => (
                  <label>
                    What counts as significant?
                    <select
                      value={field.state.value}
                      onChange={(event) => field.handleChange(event.target.value as StudyInputs['claim'])}
                    >
                      {Object.entries(claims).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </form.Field>
              <div className="pair">
                {numberField('level', 'Significance level')}
                {numberField('targetPercent', 'Target', '%')}
              </div>
              {values.claim === 'GainOrLoss' &&
                numberField('narrowWidth', 'Maximum width of the confidence interval', 'points')}
              <div className="total">
                <Icon name="people" />
                Total participants
                <strong>{total}</strong>
              </div>
            </>
          )}
        </section>
        {simulation ? (
          <Simulation
            key={JSON.stringify(values)}
            request={simulation.request}
            tryGain={values.gain === '' ? () => form.setFieldValue('gain', '5') : undefined}
          />
        ) : !input ? (
          <p className="panel message">
            {values.gain === '' && !regression
              ? 'Enter the gain you expect and check the other study inputs.'
              : 'Check the study inputs to see the results.'}
          </p>
        ) : !result ? (
          <p className="panel message" role="status">
            {result === null ? 'Could not calculate the study.' : 'Calculating…'}
          </p>
        ) : 'planned' in result ? (
          <Results plan={result} />
        ) : (
          <div className="preview">
            <section className="panel prompt">
              <h2>Start with the gain</h2>
              <p>
                Enter the improvement you expect. Until then, you can compare how precisely different sizes estimate it.
              </p>
              <button type="button" onClick={() => form.setFieldValue('gain', '5')}>
                Try a 5-point gain
              </button>
            </section>
            <Chart comparison={result} size={size} unit={unit} />
            <Sizes comparison={result} size={size} unit={unit} twoGroups={design === 'TwoSample'} />
          </div>
        )}
      </div>
    </>
  )
}
