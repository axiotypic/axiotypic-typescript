import { useSelector } from '@tanstack/react-form'
import { useEffect, useRef, useState } from 'react'
import type { Forms } from './main.tsx'
import { Icon } from './icon.tsx'
import { edit, undo, redo, edgeKey, nodeKey, type Editor } from './editor.ts'
import { GraphCanvas } from './graph-canvas.tsx'
import { Entry, GraphFiles, Question, VariablePicker } from './graph-controls.tsx'
import { AnalysisResults, AnalysisSummary, useAnalysis } from './analysis-results.tsx'
import { describeAnalysis } from './analysis-report.ts'
import {
  addVariable,
  arrange,
  arrowProblem,
  blank,
  connect,
  defaultEffect,
  maxVariables,
  nameProblem,
  removeVariable,
  tutoring,
  updateVariable,
  variable,
  type Arrow,
  type Study,
} from './graph.ts'

interface DraftArrow {
  from: number | null
  to: number | null
  effect: number
}

function focus(id: string) {
  const previous = document.activeElement
  requestAnimationFrame(() => {
    // The user may already be editing another field by the time the graph renders.
    const current = document.activeElement
    if (current !== previous && current?.matches('input, select, textarea')) return
    const element = document.getElementById(id)
    element?.focus()
    if (element instanceof HTMLInputElement) element.select()
  })
}

export function Causal({ form }: { form: Forms['causal'] }) {
  const editor = useSelector(form.store, (state) => state.values.editor)
  const { study, selection } = editor
  const { result, message, problem: inputProblem } = useAnalysis(study)
  const view = result ? describeAnalysis(study, result) : null
  const [draft, setDraft] = useState<DraftArrow | null>(null)
  const [problem, setProblem] = useState('')
  const help = useRef<HTMLDialogElement>(null)
  const selected = study.variables.find((v) => nodeKey(v.id) === selection)
  const edge = study.arrows.find((_, i) => edgeKey(i) === selection)
  const endPoints = draft ?? edge
  const from = draft?.from
  const setEditor = (next: Editor) => form.setFieldValue('editor', next)
  function clear() {
    setDraft(null)
    setProblem('')
  }
  function change(next: Study, key?: string, note = editor.note) {
    clear()
    // Pressing another item selects it and blurs the old input in the same event.
    // Keep that selection when the input commits its value.
    form.setFieldValue('editor', (current) => edit(current, next, key ?? current.selection, null, note))
  }
  function open(next: Study, note: string | null = null) {
    change(next, '', note)
    focus('add-variable')
  }
  function step(direction: typeof undo) {
    clear()
    const next = direction(editor)
    setEditor(next)
    focus(next.selection || 'add-variable')
  }
  function saveArrow(arrow: Arrow, old?: Arrow) {
    const issue = arrowProblem(study, arrow, old)
    if (issue) {
      const path = issue.loop?.map((id) => variable(study, id).name).join(' → ')
      setProblem(path ? issue.message + ' ' + path : issue.message)
      return
    }
    const key = edgeKey(old ? study.arrows.indexOf(old) : study.arrows.length)
    change(connect(study, arrow, old), key)
    focus(key)
  }
  function select(key: string) {
    const point = study.variables.find((v) => nodeKey(v.id) === key)
    if (draft && point) {
      setProblem('')
      if (draft.from === null) setDraft({ ...draft, from: point.id })
      else saveArrow({ from: draft.from, to: point.id, effect: draft.effect })
      return
    }
    clear()
    form.setFieldValue('editor', (current) => ({ ...current, selection: key, group: null }))
  }
  function add() {
    const next = addVariable(study)
    const added = next.variables.at(-1)
    if (!added) return
    change(next, nodeKey(added.id))
    focus('variable-name')
  }
  function remove(key: string) {
    const v = study.variables.find((item) => nodeKey(item.id) === key)
    const arrowIndex = study.arrows.findIndex((_, index) => edgeKey(index) === key)
    if (!v && arrowIndex < 0) return
    const next = v ? removeVariable(study, v.id) : { ...study, arrows: study.arrows.filter((_, i) => i !== arrowIndex) }
    const neighbor = v ? (next.variables[study.variables.indexOf(v)] ?? next.variables.at(-1)) : undefined
    const old = study.arrows[arrowIndex]
    const after = neighbor ? nodeKey(neighbor.id) : old ? nodeKey(old.from) : ''
    change(next, after)
    focus(after || 'add-variable')
  }
  function reverse(arrow: Arrow) {
    saveArrow({ ...arrow, from: arrow.to, to: arrow.from }, arrow)
  }
  function inspect() {
    focus(selected ? 'variable-name' : 'effect')
  }
  function cancel() {
    clear()
    form.setFieldValue('editor', (current) => ({ ...current, selection: '', group: null }))
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (
        document.querySelector('dialog[open]') ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      )
        return
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
        event.preventDefault()
        step(key === 'y' || event.shiftKey ? redo : undo)
        return
      }
      if (event.key === 'Escape') {
        if (draft || problem) clear()
        else cancel()
        return
      }
      if (!(event.target instanceof SVGGElement) || draft) return
      const id = event.target.id
      if (key === 'delete' || key === 'backspace') {
        event.preventDefault()
        remove(id)
      }
      const arrow = study.arrows.find((_, i) => edgeKey(i) === id)
      if (arrow && key === 'r') reverse(arrow)
      const v = study.variables.find((n) => nodeKey(n.id) === id)
      if (!v || !key.startsWith('arrow')) return
      event.preventDefault()
      const delta = event.shiftKey ? 0.1 : 0.02
      const dx = event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0
      const dy = event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0
      clear()
      setEditor(
        edit(
          event.repeat ? editor : { ...editor, group: null },
          updateVariable(study, v.id, { x: v.x + dx, y: v.y + dy }),
          id,
          'move',
        ),
      )
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })

  function endpoint(side: 'from' | 'to', id: number | null) {
    setProblem('')
    if (draft) setDraft({ ...draft, [side]: id })
    else if (edge && id !== null) saveArrow({ ...edge, [side]: id }, edge)
  }
  function newArrow() {
    setProblem('')
    setDraft({ from: selected?.id ?? null, to: null, effect: defaultEffect })
  }
  return (
    <div className="graph-page">
      <title>Causal graph | Study Designer</title>
      <div className="graph-header">
        <div>
          <h1>Causal graph</h1>
          <p className="intro">Choose what to adjust for and compare the effect, bias and study size.</p>
        </div>
        <div className="graph-actions">
          <button type="button" onClick={() => open(blank)}>
            <Icon name="file" />
            New graph
          </button>
          <GraphFiles study={study} load={open} />
        </div>
      </div>
      {editor.note && (
        <p className="file-note" role="status">
          {editor.note}
          <button type="button" onClick={() => setEditor({ ...editor, note: null })}>
            Dismiss
          </button>
        </p>
      )}
      <AnalysisSummary
        view={result?.impossible ? null : view}
        message={result?.impossible && view ? view.notice : message}
        warning={!!result?.fault}
      />
      <div className="graph-grid">
        <div>
          <section className="panel graph-panel" aria-label="Graph editor">
            <div className="graph-tools">
              <button type="button" id="add-variable" disabled={study.variables.length >= maxVariables} onClick={add}>
                <Icon name="plus" />
                Add variable
              </button>
              <button
                type="button"
                aria-pressed={!!draft}
                disabled={study.variables.length < 2}
                onClick={draft ? clear : newArrow}
              >
                <Icon name="link" />
                Add arrow
              </button>
              <div className="spacer" />
              <button
                type="button"
                aria-label="Undo"
                title="Undo"
                disabled={!editor.past.length}
                onClick={() => step(undo)}
              >
                <Icon name="undo" />
              </button>
              <button
                type="button"
                aria-label="Redo"
                title="Redo"
                disabled={!editor.future.length}
                onClick={() => step(redo)}
              >
                <Icon name="redo" />
              </button>
              <button type="button" disabled={study.variables.length < 2} onClick={() => change(arrange(study))}>
                <Icon name="arrange" />
                Arrange
              </button>
            </div>
            <GraphCanvas
              study={study}
              result={result}
              readStudy={() => form.getFieldValue('editor').study}
              selection={selection}
              source={from}
              select={select}
              inspect={inspect}
              cancel={cancel}
              move={(next) => change(next)}
              connect={saveArrow}
            />
            <div className="inspector">
              {problem && (
                <p className="error" role="alert">
                  {problem}
                </p>
              )}
              {draft && (
                <p role="status">{from === null ? 'Select the start of the arrow.' : 'Select the end of the arrow.'}</p>
              )}
              <div className="edit-row">
                {!draft && (
                  <label>
                    Selection
                    <select
                      value={selection}
                      onChange={(event) => {
                        select(event.target.value)
                        focus(event.target.value)
                      }}
                    >
                      <option value="">Select an item</option>
                      <optgroup label="Variables">
                        {study.variables.map((v) => (
                          <option key={v.id} value={nodeKey(v.id)}>
                            {v.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Arrows">
                        {study.arrows.map((a, i) => (
                          <option key={i} value={edgeKey(i)}>
                            {variable(study, a.from).name} → {variable(study, a.to).name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </label>
                )}
                {selected && !draft && (
                  <>
                    <Entry
                      key={selection}
                      id="variable-name"
                      label="Variable name"
                      value={selected.name}
                      validate={(s) => nameProblem(study, selected.id, s)}
                      apply={(name) => change(updateVariable(study, selected.id, { name }))}
                    />
                    <label className="tick-box">
                      <input
                        type="checkbox"
                        checked={selected.isMeasured}
                        onChange={(e) => change(updateVariable(study, selected.id, { isMeasured: e.target.checked }))}
                      />
                      Measured
                    </label>
                  </>
                )}
                {endPoints && (
                  <>
                    <VariablePicker
                      label="From"
                      study={study}
                      value={endPoints.from}
                      onChange={(id) => endpoint('from', id)}
                    />
                    <VariablePicker
                      label="To"
                      study={study}
                      value={endPoints.to}
                      onChange={(id) => endpoint('to', id)}
                    />
                    <Entry
                      id="effect"
                      label="Effect"
                      value={endPoints.effect}
                      validate={(text) => (text.trim() && Math.abs(Number(text)) <= 2 ? null : 'Use −2 to 2.')}
                      apply={(text) => {
                        const effect = Number(text)
                        if (draft) setDraft({ ...draft, effect })
                        else if (edge) change(connect(study, { ...edge, effect }, edge))
                      }}
                    />
                    {draft ? (
                      <div className="graph-actions">
                        <button
                          type="button"
                          disabled={draft.from === null || draft.to === null}
                          className="filled"
                          onClick={() => {
                            if (draft.from !== null && draft.to !== null)
                              saveArrow({ from: draft.from, to: draft.to, effect: draft.effect })
                          }}
                        >
                          Connect
                        </button>
                        <button type="button" onClick={clear}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      edge && (
                        <button
                          type="button"
                          aria-label="Reverse arrow"
                          title="Reverse arrow"
                          onClick={() => reverse(edge)}
                        >
                          <Icon name="reverse" />
                        </button>
                      )
                    )}
                  </>
                )}
                {!draft && (selected || edge) ? (
                  <button
                    type="button"
                    className="remove"
                    aria-label={selected ? 'Delete variable' : 'Delete arrow'}
                    title="Delete"
                    onClick={() => remove(selection)}
                  >
                    <Icon name="trash" />
                  </button>
                ) : null}
                {!draft && !selection && <p>Drag a variable to move it. Select a variable or an arrow to edit it.</p>}
              </div>
            </div>
          </section>
          <div className="graph-meta">
            <span>
              {study.variables.length} / {maxVariables} variables · {study.arrows.length} arrows
            </span>
            <span className="path-key effect-path">Effect path</span>
            <span className="path-key bias-path">Bias path</span>
            <button type="button" onClick={() => help.current?.showModal()}>
              <Icon name="help" />
              Controls
            </button>
            <button type="button" onClick={() => open(tutoring)}>
              <Icon name="reset" />
              Tutoring example
            </button>
          </div>
        </div>
        <Question study={study} change={(next) => change(next)} />
      </div>
      <div id="selected-analysis" tabIndex={-1}>
        {result && view ? (
          <AnalysisResults study={study} result={result} view={view} change={(next) => change(next, '')} />
        ) : (
          !inputProblem && (
            <div className="analysis-wait">
              <p>{message}</p>
            </div>
          )
        )}
      </div>
      <dialog ref={help} aria-labelledby="controls-title">
        <h2 id="controls-title">Graph controls</h2>
        <p>Drag a variable to move it or use the arrow keys. Hold Shift for a larger step.</p>
        <p>
          Drag the plus on a variable to another variable, or use Add arrow. To reconnect, drag either end of a selected
          arrow or use From and To. Effects range from −2 to 2 standard deviations.
        </p>
        <p>
          Tab to an item and press Enter to select it. Press Enter again to edit. Use R to reverse an arrow, Delete to
          remove an item and Escape to cancel a drag.
        </p>
        <p>Use Ctrl or Command with Z to undo. Add Shift to redo.</p>
        <form method="dialog">
          <button>Close</button>
        </form>
      </dialog>
    </div>
  )
}
