import { useRef, useState } from 'react'
import { Icon } from './icon.tsx'
import { adjust, checkChoice, choose, missingEndpoint, type Study } from './graph.ts'
import { maxBytes, readGraph, writeGraph } from './graph-file.ts'

// Keep a partially typed value out of the graph. Commit a valid edit once, on blur or Enter.
export function Entry({
  label,
  value,
  validate,
  apply,
  unit,
  id,
}: {
  label: string
  value: string | number | null
  validate: (text: string) => string | null
  apply: (text: string) => void
  unit?: string
  id: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? String(value ?? '')
  const problem = draft === null ? null : validate(text)
  return (
    <div className="entry">
      <label htmlFor={id}>{label}</label>
      <div className="with-unit">
        <input
          id={id}
          value={text}
          maxLength={typeof value === 'string' ? 40 : undefined}
          inputMode={typeof value === 'string' ? 'text' : 'decimal'}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              setDraft(null)
            }
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          onBlur={() => {
            if (draft !== null && !problem && draft !== String(value ?? '')) apply(text)
            setDraft(null)
          }}
          aria-invalid={!!problem}
          aria-describedby={id + '-problem'}
        />
        {unit && <span>{unit}</span>}
      </div>
      <span className="error" id={id + '-problem'} role="alert">
        {problem}
      </span>
    </div>
  )
}

export function VariablePicker({
  label,
  variables,
  value,
  onChange,
}: {
  label: string
  variables: Study['variables']
  value: number | null
  onChange: (id: number | null) => void
}) {
  return (
    <label>
      {label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">Choose…</option>
        {variables.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
            {v.isMeasured ? '' : ' (hidden)'}
          </option>
        ))}
      </select>
    </label>
  )
}

function peopleProblem(text: string) {
  const value = Number(text)
  return Number.isInteger(value) && value >= 20 && value <= 100_000 ? null : 'Enter a whole number from 20 to 100,000.'
}
function targetProblem(text: string) {
  return Number(text) > 2.5 && Number(text) <= 99.9 ? null : 'Enter a target above 2.5, up to 99.9.'
}

export function Question({ study, change }: { study: Study; change: (next: Study) => void }) {
  const result = checkChoice(study)
  // A blank picker must leave the other endpoint in place. Once both are
  // selected, choosing the opposite variable swaps the two roles.
  function choices(selected: number | null, other: number | null) {
    return study.variables.filter((v) => (v.isMeasured || v.id === selected) && (selected !== null || v.id !== other))
  }
  const others = study.variables.filter((v) => v.id !== study.cause && v.id !== study.outcome)
  const problem = peopleProblem(String(study.people)) ?? targetProblem(String(study.targetPercent))
  return (
    <section className="panel question">
      <h2>
        <Icon name="inputs" />
        Study question
      </h2>
      <VariablePicker
        label="Cause"
        variables={choices(study.cause, study.outcome)}
        value={study.cause}
        onChange={(id) => change(choose(study, 'cause', id))}
      />
      <VariablePicker
        label="Outcome"
        variables={choices(study.outcome, study.cause)}
        value={study.outcome}
        onChange={(id) => change(choose(study, 'outcome', id))}
      />
      <fieldset>
        <legend>Adjust for</legend>
        {!others.length && <p>No other variables.</p>}
        {others.map((v) => (
          <label className="tick-box" key={v.id}>
            <input
              type="checkbox"
              checked={study.adjusted.includes(v.id)}
              disabled={!v.isMeasured}
              onChange={(e) =>
                change(
                  adjust(
                    study,
                    e.target.checked ? [...study.adjusted, v.id] : study.adjusted.filter((id) => id !== v.id),
                  ),
                )
              }
            />
            {v.name}
            {!v.isMeasured && <small>Hidden</small>}
          </label>
        ))}
      </fieldset>
      <div className="study-size">
        <Entry
          label="People"
          id="people"
          value={study.people}
          validate={(text) => (text.trim() ? peopleProblem(text) : null)}
          apply={(text) => change({ ...study, people: text.trim() ? Number(text) : null })}
        />
        <Entry
          label="Target power"
          id="target-power"
          value={study.targetPercent}
          unit="%"
          validate={(text) => (text.trim() ? targetProblem(text) : null)}
          apply={(text) => change({ ...study, targetPercent: text.trim() ? Number(text) : null })}
        />
      </div>
      {problem && <small className="error">{problem}</small>}
      <div className={'verdict ' + (result?.valid ? 'valid' : '')} role="status">
        <strong>
          {!result ? 'Study question incomplete' : result.valid ? 'Valid adjustment' : 'Check the adjustment'}
        </strong>
        <p>{result?.message ?? missingEndpoint(study)}</p>
      </div>
    </section>
  )
}

function save(study: Study) {
  const url = URL.createObjectURL(new Blob([writeGraph(study)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'study-designer-causal-graph.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function GraphFiles({ study, load }: { study: Study; load: (study: Study, note: string | null) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  function open(value: string) {
    try {
      const parsed = readGraph(value)
      load(parsed.study, parsed.note)
      dialog.current?.close()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not open this graph.')
    }
  }

  async function read(input: File) {
    if (input.size > maxBytes) {
      setProblem('The graph file exceeds 1,000,000 bytes.')
      return
    }
    setBusy(true)
    try {
      const data = await input.arrayBuffer()
      open(new TextDecoder('utf-8', { fatal: true }).decode(data))
    } catch {
      setProblem('Could not read the file. Choose a UTF-8 graph file.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="outlined"
        onClick={() => {
          setProblem('')
          dialog.current?.showModal()
        }}
      >
        <Icon name="open" />
        Open
      </button>
      <button type="button" className="filled" onClick={() => save(study)}>
        <Icon name="save" />
        Save graph
      </button>
      <dialog
        ref={dialog}
        className="open-study"
        aria-labelledby="open-title"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
      >
        <h2 id="open-title">Open a graph</h2>
        <p>Choose a Study Designer JSON file or a DAGitty text file. Your graph stays on this device.</p>
        <input
          hidden
          ref={file}
          type="file"
          accept=".json,.txt,.dag,.dagitty,.dot"
          onChange={(event) => {
            const input = event.target.files?.[0]
            event.target.value = ''
            if (input) void read(input)
          }}
        />
        <button type="button" className="outlined" disabled={busy} onClick={() => file.current?.click()}>
          <Icon name="open" />
          Choose file
        </button>
        <label>
          Or paste DAGitty text or JSON
          <textarea
            ref={text}
            rows={6}
            placeholder="dag { X -> Y }"
            spellCheck={false}
            onChange={() => setProblem('')}
          />
        </label>
        <span className="error" role="alert">
          {problem}
        </span>
        <div className="graph-actions">
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="button" className="filled" disabled={busy} onClick={() => open(text.current?.value ?? '')}>
            Open text
          </button>
        </div>
      </dialog>
    </>
  )
}
