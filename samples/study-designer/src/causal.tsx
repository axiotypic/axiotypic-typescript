import { useSelector } from '@tanstack/react-form'
import type { Forms } from './main.tsx'
import { Icon } from './icon.tsx'

const variables = [
  ['cause', 'Cause'],
  ['outcome', 'Outcome'],
  ['common', 'Common cause'],
] as const

const checkName = ({ value }: { value: string }) => (value.trim() ? undefined : 'Enter a variable name.')

export function Causal({ form }: { form: Forms['causal'] }) {
  const values = useSelector(form.store, (state) => state.values)
  return (
    <>
      <title>Causal graph | Study Designer</title>
      <h1>Causal graph</h1>
      <p className="intro">Explore how a third variable could affect both the cause and the outcome.</p>
      <div className="grid">
        <section className="panel inputs">
          <div className="heading">
            <h2>
              <Icon name="inputs" />
              Variables
            </h2>
            <button type="button" onClick={() => form.reset()}>
              <Icon name="reset" />
              Reset
            </button>
          </div>
          {variables.map(([key, label]) => (
            <form.Field key={key} name={key} validators={{ onMount: checkName, onChange: checkName }}>
              {(field) => (
                <div>
                  <label htmlFor={key}>{label}</label>
                  <input
                    id={key}
                    maxLength={32}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    aria-invalid={!field.state.meta.isValid}
                    aria-describedby={key + '-error'}
                  />
                  <span className="error" id={key + '-error'} role="alert">
                    {field.state.meta.errors[0]}
                  </span>
                </div>
              )}
            </form.Field>
          ))}
        </section>
        <section className="panel causal">
          <h2>
            <Icon name="graph" />
            Assumed relationships
          </h2>
          <p>Each arrow points from a possible cause to its effect.</p>
          <div className="diagram">
            <svg aria-hidden="true">
              <defs>
                <marker id="arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto-start-reverse">
                  <path d="M0 0 6 3 0 6Z" fill="currentColor" />
                </marker>
              </defs>
              <g stroke="currentColor" strokeWidth="2" markerEnd="url(#arrow)">
                <line x1="43%" y1="34%" x2="21%" y2="65%" />
                <line x1="57%" y1="34%" x2="79%" y2="65%" />
                <line x1="34%" y1="78%" x2="66%" y2="78%" />
              </g>
            </svg>
            {variables.map(([key, label]) => (
              <div className={key} key={key}>
                <span>{label}</span>
                <strong>{values[key].trim() || '…'}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  )
}
