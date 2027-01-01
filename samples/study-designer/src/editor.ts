import { tutoring, type Study } from './graph.ts'

export const nodeKey = (id: number) => 'node-' + id
export const edgeKey = (index: number) => 'edge-' + index

interface Snapshot {
  study: Study
  selection: string
  note: string | null
}

export interface Editor extends Snapshot {
  past: readonly Snapshot[]
  future: readonly Snapshot[]
  group: string | null
}

export const initialEditor: Editor = { study: tutoring, selection: '', past: [], future: [], group: null, note: null }

function snapshot({ study, selection, note }: Editor): Snapshot {
  return { study, selection, note }
}

export function edit(
  editor: Editor,
  study: Study,
  selection = editor.selection,
  group: string | null = null,
  note = editor.note,
): Editor {
  if (study === editor.study && note === editor.note) return { ...editor, selection, group: null }
  const past = group !== null && editor.group === group ? editor.past : [...editor.past, snapshot(editor)]
  return { study, selection, note, past, future: [], group }
}

export function undo(editor: Editor): Editor {
  const previous = editor.past.at(-1)
  return previous
    ? { ...previous, past: editor.past.slice(0, -1), future: [...editor.future, snapshot(editor)], group: null }
    : editor
}

export function redo(editor: Editor): Editor {
  const next = editor.future.at(-1)
  return next
    ? { ...next, past: [...editor.past, snapshot(editor)], future: editor.future.slice(0, -1), group: null }
    : editor
}
