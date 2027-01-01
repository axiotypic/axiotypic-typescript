import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { atPoint, draw, frame, place } from './drawing.ts'
import { nodeKey, edgeKey } from './editor.ts'
import { defaultEffect, updateVariable, variable, type Arrow, type Point, type Study } from './graph.ts'
import type { Analysis } from './analysis.ts'

interface Props {
  study: Study
  result: Analysis | null | undefined
  readStudy: () => Study
  selection: string
  source: number | null | undefined
  select: (key: string) => void
  move: (study: Study) => void
  connect: (arrow: Arrow, old?: Arrow) => void
  cancel: () => void
  inspect: () => void
}

type Grip = { kind: 'move'; id: number } | { kind: 'link'; id: number; old?: Arrow; reverse?: boolean }
interface Gesture {
  grip: Grip
  pointer: number
  start: Point
  now: Point
  study: Study
}

function coordinates(event: PointerEvent<SVGSVGElement>) {
  const transform = event.currentTarget.getScreenCTM()
  const point = new DOMPoint(event.clientX, event.clientY)
  return transform ? point.matrixTransform(transform.inverse()) : point
}

function role(study: Study, id: number) {
  if (id === study.cause) return 'Cause'
  if (id === study.outcome) return 'Outcome'
  if (study.adjusted.includes(id)) return 'Adjusted'
  return ''
}

const effectText = (value: number) => Number(value.toPrecision(3)).toString().replace('-', '−')

export function GraphCanvas({
  study,
  readStudy,
  result,
  selection,
  source,
  select,
  move,
  connect,
  cancel,
  inspect,
}: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(720)
  const [drag, setDrag] = useState<Gesture | null>(null)
  const gesture = drag?.study === study ? drag : null
  const box = frame(study, width)
  const { boxWidth: w, boxHeight: h } = box

  useEffect(() => {
    const el = container.current
    if (!el) return undefined
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    function stop() {
      setDrag(null)
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape' || event.ctrlKey || event.metaKey) stop()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', stop)
    }
  }, [])

  function begin(event: PointerEvent<SVGGElement>, grip: Grip, key: string) {
    if (!event.isPrimary || event.button !== 0) return
    event.stopPropagation()
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return
    select(key)
    if (source !== undefined) return
    document.getElementById(key)?.focus({ preventScroll: true })
    // Moving focus commits an inspector edit before React renders the new study.
    // A changed effect also replaces the arrow we need to reconnect.
    const committed = readStudy()
    let currentGrip = grip
    if (grip.kind === 'link' && grip.old) {
      const old = committed.arrows[study.arrows.indexOf(grip.old)]
      if (!old || old.from !== grip.old.from || old.to !== grip.old.to) return
      currentGrip = { ...grip, old }
    }
    svg.setPointerCapture(event.pointerId)
    const start = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()?.inverse())
    setDrag({ grip: currentGrip, pointer: event.pointerId, start, now: start, study: committed })
  }

  function preview(g: Gesture) {
    const { grip, start, now } = g
    const dx = now.x - start.x
    const dy = now.y - start.y
    if (Math.hypot(dx, dy) <= 4) return null
    const v = variable(study, grip.id)
    if (grip.kind === 'move')
      return { moved: updateVariable(study, v.id, { x: v.x + dx / box.spanX, y: v.y + dy / box.spanY }) }
    const hit = atPoint(study, box, now)
    const target = hit?.id === v.id ? undefined : hit
    const fixed = place(v, box)
    const [a, b] = grip.reverse ? [now, fixed] : [fixed, now]
    const next = target
      ? {
          from: grip.reverse ? target.id : v.id,
          to: grip.reverse ? v.id : target.id,
          effect: grip.old?.effect ?? defaultEffect,
        }
      : null
    return { a, b, next, target, old: grip.old }
  }

  function finish(event: PointerEvent<SVGSVGElement>) {
    if (!gesture || event.pointerId !== gesture.pointer) return
    setDrag(null)
    const dropped = preview({ ...gesture, now: coordinates(event) })
    if (dropped?.moved) move(dropped.moved)
    else if (dropped?.next) connect(dropped.next, dropped.old)
  }

  const pending = gesture ? preview(gesture) : null
  const current = pending?.moved ?? study
  const edges = draw(current, box)
  function interactive(key: string, label: string) {
    return {
      id: key,
      tabIndex: 0,
      role: 'button',
      'aria-label': label,
      'aria-pressed': selection === key,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          if (selection === key && source === undefined) inspect()
          else select(key)
        }
      },
      onClick: (event: React.MouseEvent) => {
        if (event.detail === 0) select(key)
      },
    }
  }

  return (
    <div className="drawing" ref={container}>
      <svg
        className="network"
        aria-label="Study diagram"
        role="group"
        width={box.width}
        height={box.height}
        onPointerMove={(event) => {
          if (gesture && gesture.pointer === event.pointerId) setDrag({ ...gesture, now: coordinates(event) })
        }}
        onPointerUp={finish}
        onPointerCancel={() => setDrag(null)}
        onLostPointerCapture={() => setDrag(null)}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) cancel()
        }}
      >
        <defs>
          {['normal', 'accent', 'bias'].map((kind) => (
            <marker
              key={kind}
              id={'tip-' + kind}
              markerWidth="8"
              markerHeight="8"
              refX="5"
              refY="4"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path
                d="M0 0 L8 4 L0 8 Z"
                fill={kind === 'accent' ? '#00796f' : kind === 'bias' ? '#ae4a17' : '#647e92'}
              />
            </marker>
          ))}
        </defs>
        {current.arrows.map((arrow, i) => {
          const key = edgeKey(i)
          const focused = selection === key
          const shape = edges[i]
          if (!shape) return null
          const start = variable(current, arrow.from).name
          const end = variable(current, arrow.to).name
          const bias = result?.fault?.arrows.some((a) => Number(a.from) === arrow.from && Number(a.to) === arrow.to)
          const effect = result?.effectArrows.some((a) => a.from === arrow.from && a.to === arrow.to)
          const kind = bias ? 'bias' : effect ? 'accent' : 'normal'
          return (
            <g
              key={key}
              {...interactive(key, 'Arrow from ' + start + ' to ' + end)}
              className={'edge ' + kind}
              onPointerDown={(event) => {
                event.stopPropagation()
                if (source !== undefined) return
                select(key)
                event.currentTarget.focus({ preventScroll: true })
              }}
            >
              <title>
                {start} → {end}, effect {arrow.effect}
                {bias ? ', bias path' : effect ? ', effect path' : ''}
              </title>
              <path d={shape.path} fill="none" stroke="transparent" strokeWidth={18} />
              <path d={shape.path} className="shaft" markerEnd={'url(#tip-' + kind + ')'} />
              <g transform={'translate(' + shape.label.x + ' ' + shape.label.y + ')'}>
                <rect className="coefficient" x="-22" y="-11" width="44" height="22" rx="7" />
                <text y="4">{effectText(arrow.effect)}</text>
              </g>
              {focused &&
                [true, false].map((reverse) => {
                  const point = reverse ? shape.start : shape.end
                  return (
                    <g
                      key={String(reverse)}
                      className="grip"
                      data-end={reverse ? 'from' : 'to'}
                      onPointerDown={(event) =>
                        begin(event, { kind: 'link', old: arrow, id: reverse ? arrow.to : arrow.from, reverse }, key)
                      }
                    >
                      <circle cx={point.x} cy={point.y} r="8" />
                    </g>
                  )
                })}
            </g>
          )
        })}
        {pending?.a && (
          <line
            className="preview"
            x1={pending.a.x}
            y1={pending.a.y}
            x2={pending.b.x}
            y2={pending.b.y}
            markerEnd="url(#tip-accent)"
          />
        )}
        {current.variables.map((v) => {
          const at = place(v, box)
          const label = role(current, v.id)
          const caption = [label, v.isMeasured ? '' : 'Hidden'].filter(Boolean).join(' · ')
          const key = nodeKey(v.id)
          const chosen = selection === key || source === v.id || pending?.target?.id === v.id
          const limit = w < 110 ? 13 : 17
          const chars = Array.from(v.name)
          return (
            <g
              key={key}
              {...interactive(key, 'Variable ' + v.name)}
              transform={'translate(' + at.x + ' ' + at.y + ')'}
              className={[
                'vertex',
                label.toLowerCase(),
                chosen ? 'selected' : '',
                v.isMeasured ? '' : 'hidden',
                source !== undefined ? 'linking' : '',
              ].join(' ')}
              onPointerDown={(event) => begin(event, { kind: 'move', id: v.id }, key)}
            >
              <title>
                {v.name}
                {caption ? ' · ' + caption : ''}
              </title>
              <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="10" />
              {caption && (
                <text className="caption" y="-6">
                  {caption}
                </text>
              )}
              <text className="var-name" y={caption ? 11 : 5}>
                {chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : v.name}
              </text>
              {source === undefined && (
                <g
                  className="grip add-link"
                  transform={'translate(' + (at.x > box.width * 0.78 ? -w / 2 : w / 2) + ' 0)'}
                  onPointerDown={(event) => begin(event, { kind: 'link', id: v.id }, key)}
                >
                  <title>Drag to another variable to add an arrow</title>
                  <circle r="9" />
                  <path d="M-4 0h8M0-4v8" stroke="white" strokeWidth="1.6" />
                </g>
              )}
            </g>
          )
        })}
      </svg>
      {!study.variables.length && <p className="empty-graph">Add a variable to start your graph.</p>}
    </div>
  )
}
