import { useSelector } from '@tanstack/react-form'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Chart, Sizes } from './comparison.tsx'
import { Icon } from './icon.tsx'
import { claims, designs, problems, readInputs, units, type StudyInputs } from './inputs.ts'
import type { Forms } from './main.tsx'
import type { SavedWork } from './planner.ts'
import { type Design, type Plan, sizeError } from './precision.ts'
import { Results } from './results.tsx'
import { Share } from './share.tsx'
import { exampleCode, report } from './report.ts'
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

export function Power({ form }: { form: Forms['power'] }) {
  const values = useSelector(form.store, (state) => state.values)
  const { design, uncertain } = values
  const unit = units[design]
  const input = useMemo(() => {
    const study = readInputs(values)
    const { gain, ...other } = problems(study)
    if (Object.values(other).some(Boolean)) return null
    if (values.gain === '')
      return { design: study.design, size: study.size, standardDeviation: study.standardDeviation }
    return gain ? null : study
  }, [values])
  const result = useCalculation(input)
  const plan = result && 'planned' in result ? result : undefined
  const size = Number(values.size)

  function numberField(name: keyof ReturnType<typeof problems>, label: string, suffix?: string) {
    const validate = ({ value }: { value: string }) => {
      if (name === 'gain' && value === '') return undefined
      return problems(readInputs({ ...form.state.values, [name]: value }))[name]
    }
    return (
      <form.Field
        name={name}
        validators={{
          onMount: validate,
          onChange: validate,
          onChangeListenTo: name === 'targetPercent' ? ['level'] : [],
        }}
      >
        {(field) => (
          <div>
            <label htmlFor={name}>{label}</label>
            <div className={suffix ? 'with-unit' : undefined}>
              <input
                id={name}
                type="number"
                step={name === 'size' ? '1' : 'any'}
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
        <Share
          key={JSON.stringify(values)}
          content={plan ? { report: () => report(plan), code: () => exampleCode(plan) } : undefined}
        />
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
          <form.Field name="design">
            {(field) => (
              <label>
                Study design
                <select
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value as Design)}
                >
                  {Object.entries(designs).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </form.Field>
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
          {numberField(
            'standardDeviation',
            design === 'Paired' ? 'Standard deviation of changes' : 'Score standard deviation',
            'points',
          )}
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
          <div className="total">
            <Icon name="people" />
            Total participants
            <strong>
              {sizeError(size) ? '–' : (design === 'TwoSample' ? 2 * size : size).toLocaleString('en-US')}
            </strong>
          </div>
        </section>
        {!input ? (
          <p className="panel message">Check the study inputs to see the results.</p>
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
