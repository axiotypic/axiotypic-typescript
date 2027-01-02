import { expect, test } from 'vitest'
import files from '../../../test-data/axiotypic-dotnet/study-designer-files.json' with { type: 'json' }
import { invalidQuestionFields } from '../src/analysis.ts'
import { readGraph, writeGraph } from '../src/graph-file.ts'
import { choose, variable, type Study } from '../src/graph.ts'

interface GraphFile {
  variables: { name: string; x?: number; y?: number }[]
}

function expectedGraph(study: Study, file: GraphFile) {
  const expected = structuredClone(file)
  for (const [id, point] of expected.variables.entries()) {
    const { x, y } = variable(study, id)
    if (point.x === undefined && point.y === undefined) {
      // With no complete DAGitty layout, the planner puts each parent above its children.
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(1)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(1)
      for (const arrow of study.arrows) {
        if (arrow.to === id) expect(variable(study, arrow.from).y).toBeLessThan(y)
      }
    } else {
      expect(Math.abs(x - (point.x ?? NaN))).toBeLessThanOrEqual(files.tolerances.x)
      expect(Math.abs(y - (point.y ?? NaN))).toBeLessThanOrEqual(files.tolerances.y)
    }
    // Compare the rest of the saved file exactly, including the positions the planner chose.
    point.x = x
    point.y = y
  }
  return expected
}

test.each(files.valid)(
  'opens and saves the .NET graph file: $name',
  ({ name, text, saved, paddedTo, isDagitty, problems }) => {
    const { study, note } = readGraph(text.padEnd(paddedTo ?? 0))
    expect(note !== null).toBe(Boolean(isDagitty))
    let selected = study
    // The pinned file predates axiotypic-dotnet#2560. Choose Prior grade to reproduce its saved question.
    if (name === 'DAGitty with two exposures and a name in quotes' && saved?.cause) {
      expect(study.cause).toBeNull()
      expect(note).toContain('Prior grade and T')
      expect(readGraph(writeGraph(study)).study).toEqual(study)
      selected = choose(study, 'cause', 0)
    }
    expect(invalidQuestionFields(selected)).toEqual(problems)
    const written = writeGraph(selected)
    expect(JSON.parse(written)).toStrictEqual(expectedGraph(selected, saved ?? (JSON.parse(text) as GraphFile)))
    const reopened = readGraph(written)
    expect(reopened.note).toBeNull()
    expect(reopened.study).toEqual(selected)
    expect(writeGraph(reopened.study)).toBe(written)
  },
)

// The planner reports errors as messages. Match the part that identifies each .NET failure.
const failures: Record<string, RegExp> = {
  notAGraph: /Expected a version 1 Study Designer graph|duplicate field/,
  unsupportedVersion: /Unsupported graph version/,
  duplicateName: /Another variable has this name/,
  emptyName: /Enter a name\./,
  longName: /up to 40 characters/,
  controlCharacter: /name on one line/,
  unknownVariable: /unknown variable/,
  effectOutOfRange: /effect from -2 to 2/,
  repeatedArrow: /repeats an arrow/,
  selfArrow: /endpoints must be distinct|cannot point to itself/,
  loop: /directed cycle/,
  causeIsOutcome: /different variables for cause and outcome/,
  cannotAdjust: /Adjust only for measured variables/,
  tooManyVariables: /up to 15 variables/,
  tooLarge: /exceeds 1,000,000 bytes/,
  dagittySyntax: /Expected a dag block|Expected a variable or group/,
  twoHeadedArrow: /Only directed arrows/,
  noVariables: /DAGitty graph is empty/,
}

test('the shared graph files have distinct names and cover all failure categories', () => {
  const names = [...files.valid, ...files.invalid].map(({ name }) => name)
  expect(new Set(names).size).toBe(names.length)
  expect(new Set(files.invalid.map(({ failure }) => failure))).toEqual(new Set(Object.keys(failures)))
})

test.each(files.invalid)(
  'rejects the .NET graph file: $name ($failure)',
  ({ text, paddedTo, failure, line, column, repair }) => {
    const input = text.padEnd(paddedTo ?? 0)
    const reason = failures[failure]
    if (!reason) throw new Error('Unknown graph file failure: ' + failure)
    const open = () => readGraph(input)
    expect(open).toThrow(reason)
    if (line !== undefined) expect(open).toThrow(expect.objectContaining({ name: 'DagittyFormatError', line, column }))

    if (repair) {
      const parts = input.split(repair.replace)
      expect(parts).toHaveLength(2)
      expect(() => readGraph(parts.join(repair.with))).not.toThrow()
    }
  },
)
