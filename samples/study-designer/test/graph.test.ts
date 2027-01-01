import { expect, test } from 'vitest'
import recorded from '../../../test-data/recorded/study-designer.json' with { type: 'json' }
import { edit, initialEditor, nodeKey, redo, undo } from '../src/editor.ts'
import {
  addVariable,
  adjust,
  arrange,
  arrowProblem,
  blank,
  checkChoice,
  choose,
  connect,
  removeVariable,
  tutoring,
  updateVariable,
  variable,
} from '../src/graph.ts'

test('up to 15 variables have distinct names and positions', () => {
  let study = blank
  for (let i = 0; i < 15; i++) {
    const before = study
    study = addVariable(study)
    const added = variable(study, i)
    expect(added.isMeasured).toBe(true)
    for (const v of before.variables) expect(Math.hypot(v.x - added.x, v.y - added.y)).toBeGreaterThan(0.1)
  }
  expect(variable(study, 0)).toMatchObject({ name: 'New variable', x: 0.5, y: 0.5 })
  expect(variable(study, 14).name).toBe('New variable 15')
  expect(() => addVariable(study)).toThrow(/15/)
  for (const name of ['  ', 'score', 'A\nB', 'x'.repeat(41)])
    expect(() => updateVariable(tutoring, 0, { name })).toThrow(RangeError)
})

test('setting a role swaps the two endpoints and keeps adjustments eligible', () => {
  expect(choose(tutoring, 'cause', 5)).toMatchObject({ cause: 5, outcome: 3 })
  expect(choose(tutoring, 'outcome', 0)).toMatchObject({ outcome: 0, adjusted: [1] })
  const hidden = updateVariable(tutoring, 0, { isMeasured: false })
  expect(hidden.adjusted).toEqual([1])
  expect(() => adjust(hidden, [0])).toThrow(RangeError)
  expect(checkChoice(hidden)?.valid).toBe(false)
  const smaller = removeVariable(tutoring, 3)
  expect(smaller.arrows.every((a) => a.from !== 3 && a.to !== 3)).toBe(true)
  expect(smaller.cause).toBeNull()
  expect(checkChoice(smaller)).toBeNull()
  expect(tutoring.arrows).toHaveLength(9)
})

test('a replacement keeps the effect, checks for a loop without the old arrow and preserves the original graph', () => {
  const old = tutoring.arrows[0]
  if (!old) throw new Error('Missing first arrow.')
  const reconnected = connect(tutoring, { ...old, to: 4 }, old)
  expect(reconnected.arrows[0]).toEqual({ from: 0, to: 4, effect: 0.4 })
  expect(connect(tutoring, { ...old, from: 3, to: 0 }, old).arrows[0]).toEqual({ from: 3, to: 0, effect: 0.4 })
  expect(arrowProblem(tutoring, { from: 4, to: 0, effect: 0.2 })?.loop).toEqual([0, 3, 4, 0])
  expect(() => connect(tutoring, old)).toThrow(/already/)
  expect(() => connect(tutoring, { ...old, from: 0, to: 0 })).toThrow(/different/)
  for (const effect of [-2.01, 2.01, NaN]) expect(() => connect(tutoring, { ...old, effect }, old)).toThrow(RangeError)
  expect(tutoring.arrows[0]).toEqual(old)
})

test('arranging or dragging keeps all 32 .NET decisions and all effects', () => {
  const arranged = arrange(tutoring)
  for (const a of arranged.arrows) expect(variable(arranged, a.from).y).toBeLessThan(variable(arranged, a.to).y)
  const moved = updateVariable(arranged, 1, { x: -2, y: 20 })
  expect(variable(moved, 1)).toMatchObject({ x: 0, y: 1 })
  expect(moved.arrows).toBe(tutoring.arrows)
  expect(moved.people).toBe(tutoring.people)
  expect(moved.targetPercent).toBe(tutoring.targetPercent)
  for (const choice of recorded.tutoring.choices) {
    const ids = tutoring.variables.filter((v) => choice.adjusted.includes(v.name)).map((v) => v.id)
    const original = checkChoice(adjust(tutoring, ids))
    expect(original?.valid).toBe(choice.valid)
    expect(checkChoice(adjust(moved, ids))).toEqual(original)
  }
})

test('history groups repeated moves and a new edit clears redo', () => {
  const first = edit(initialEditor, updateVariable(tutoring, 1, { x: 0.4 }), nodeKey(1), 'move')
  const second = edit(first, updateVariable(first.study, 1, { x: 0.25 }), nodeKey(1), 'move')
  expect(undo(second).study).toBe(tutoring)
  expect(redo(undo(second)).study).toBe(second.study)
  const changed = edit(undo(second), blank, '')
  expect(redo(changed)).toBe(changed)
})

test('an invalid adjustment names the selected collider and shows the path it opens', () => {
  const choice = checkChoice({
    ...tutoring,
    cause: 3,
    outcome: 5,
    adjusted: [6],
    arrows: [
      { from: 3, to: 6, effect: 0.2 },
      { from: 5, to: 6, effect: 0.2 },
    ],
  })
  expect(choice?.valid).toBe(false)
  expect(choice?.message).toContain('Tutoring → Survey reply ← Score')
  expect(choice?.message.match(/Survey reply/g)).toHaveLength(2)
})
