import { useSelector } from '@tanstack/react-form'
import { useEffect, useState } from 'react'
import { Chart, Sizes } from './comparison.tsx'
import { Icon } from './icon.tsx'
import type { Forms } from './main.tsx'
import { type Comparison, type Design, type Plan, sizeError, spreadError } from './precision.ts'
import { startComparison } from './work.ts'

const units = { TwoSample: 'People per group', OneSample: 'People', Paired: 'Pairs' }
const checkSize = ({ value }: { value: string }) => sizeError(Number(value))
const checkSpread = ({ value }: { value: string }) => spreadError(Number(value))

export function Power({ form }: { form: Forms['power'] }) {
  const values = useSelector(form.store, (state) => state.values)
  const { design } = values
  const size = Number(values.size)
  const standardDeviation = Number(values.standardDeviation)
  const valid = !sizeError(size) && !spreadError(standardDeviation)
  const unit = units[design]
  return (
    <>
      <title>Power and assurance | Study Designer</title>
      <h1>Power and assurance</h1>
      <p className="intro">See how sample size affects the precision of your estimate.</p>
      <div className="grid">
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
                  <option value="TwoSample">Two equal groups</option>
                  <option value="OneSample">One group</option>
                  <option value="Paired">Paired changes</option>
                </select>
              </label>
            )}
          </form.Field>
          <form.Field name="size" validators={{ onMount: checkSize, onChange: checkSize }}>
            {(field) => (
              <div>
                <label htmlFor="size">{unit}</label>
                <input
                  id="size"
                  type="number"
                  min="2"
                  max="100000"
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  aria-invalid={!field.state.meta.isValid}
                  aria-describedby="size-error"
                />
                <span className="error" role="alert" id="size-error">
                  {field.state.meta.errors[0]}
                </span>
              </div>
            )}
          </form.Field>
          <form.Field name="standardDeviation" validators={{ onMount: checkSpread, onChange: checkSpread }}>
            {(field) => (
              <div>
                <label htmlFor="spread">
                  {design === 'Paired' ? 'Standard deviation of changes' : 'Score standard deviation'}
                </label>
                <div className="with-unit">
                  <input
                    id="spread"
                    type="number"
                    min="0.001"
                    max="100000"
                    step="any"
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    aria-invalid={!field.state.meta.isValid}
                    aria-describedby="spread-error"
                  />
                  <span>points</span>
                </div>
                <span className="error" role="alert" id="spread-error">
                  {field.state.meta.errors[0]}
                </span>
              </div>
            )}
          </form.Field>
          <div className="total">
            <Icon name="people" />
            Total participants{' '}
            <strong>
              {sizeError(size) ? '–' : (design === 'TwoSample' ? 2 * size : size).toLocaleString('en-US')}
            </strong>
          </div>
        </section>
        {valid ? (
          <Results key={JSON.stringify(values)} design={design} size={size} standardDeviation={standardDeviation} />
        ) : (
          <p className="panel message">Check the study inputs to see the comparison.</p>
        )}
      </div>
    </>
  )
}

function Results({ design, size, standardDeviation }: Plan) {
  const [result, setResult] = useState<Comparison | null>()
  useEffect(() => startComparison({ design, size, standardDeviation }, setResult), [design, size, standardDeviation])
  if (!result)
    return (
      <p className="panel message" role="status">
        {result === null ? 'Could not calculate the comparison.' : 'Calculating…'}
      </p>
    )
  return (
    <>
      <Chart comparison={result} size={size} unit={units[design]} />
      <Sizes comparison={result} size={size} unit={units[design]} twoGroups={design === 'TwoSample'} />
    </>
  )
}
