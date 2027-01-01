import { useSelector } from '@tanstack/react-form'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { describeAnalysis } from './analysis-report.ts'
import { AnalysisResults, AnalysisSummary, useAnalysis } from './analysis-results.tsx'
import { edgeKey, edit } from './editor.ts'
import type { Study } from './graph.ts'
import type { Forms } from './main.tsx'

export function AnalysisPage({ form, children }: { form: Forms['causal']; children: ReactNode }) {
  const study = useSelector(form.store, (state) => state.values.editor.study)
  const { result, message, problem } = useAnalysis(study)
  const view = result ? describeAnalysis(study, result) : null
  const [revision, setRevision] = useState(0)
  const editor = useRef<HTMLDivElement>(null)

  function change(next: Study) {
    form.setFieldValue('editor', (current) => edit(current, next, ''))
    // Discard any unfinished arrow or inspector edit when applying a different design.
    setRevision((value) => value + 1)
  }

  // Associate the editor's arrows with their legend entries only while the result is current.
  useLayoutEffect(() => {
    if (!result) return undefined
    const marked: Element[] = []
    study.arrows.forEach(({ from, to }, index) => {
      const bias = result.fault?.arrows.some((a) => Number(a.from) === from && Number(a.to) === to)
      const effect = result.effectArrows.some((a) => a.from === from && a.to === to)
      if (!bias && !effect) return
      const arrow = editor.current?.querySelector('#' + edgeKey(index))
      if (!arrow) return
      arrow.setAttribute('aria-describedby', bias ? 'bias-path' : 'effect-path')
      marked.push(arrow)
    })
    return () => {
      for (const arrow of marked) arrow.removeAttribute('aria-describedby')
    }
  }, [result, study.arrows, revision])

  return (
    <div className="graph-page comparison">
      <AnalysisSummary
        view={result?.impossible ? null : view}
        message={result?.impossible && view ? view.notice : message}
        warning={!!result?.fault}
      />
      <div ref={editor} className="comparison-editor" key={revision}>
        {children}
      </div>
      <div className="path-legend">
        <span className="path-key" id="effect-path">
          Effect path
        </span>
        <span className="path-key" id="bias-path">
          Bias path
        </span>
        <svg width="0" height="0" aria-hidden="true">
          <defs>
            <marker
              id="tip-bias"
              markerWidth="8"
              markerHeight="8"
              refX="5"
              refY="4"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M0 0 L8 4 L0 8 Z" fill="#ae4a17" />
            </marker>
          </defs>
        </svg>
      </div>
      <div id="selected-analysis" tabIndex={-1}>
        {result && view ? (
          <AnalysisResults study={study} result={result} view={view} change={change} />
        ) : (
          !problem && (
            <div className="analysis-wait">
              <p>{message}</p>
            </div>
          )
        )}
      </div>
    </div>
  )
}
