import { expect, test } from 'vitest'
import { draw, frame, place } from '../src/drawing.ts'
import { blank, type Point, type Study } from '../src/graph.ts'
import { readGraph } from '../src/graph-file.ts'

function checkLabels(study: Study, width: number) {
  const box = frame(study, width)
  const edges = draw(study, box)
  expect(edges).toHaveLength(study.arrows.length)
  for (const { label } of edges) {
    expect(label.x).toBeGreaterThanOrEqual(label.width / 2)
    expect(label.x).toBeLessThanOrEqual(box.width - label.width / 2)
    expect(label.y).toBeGreaterThanOrEqual(label.height / 2)
    expect(label.y).toBeLessThanOrEqual(box.height - label.height / 2)
    for (const v of study.variables) {
      const p = place(v, box)
      expect(
        Math.abs(label.x - p.x) >= (box.boxWidth + label.width) / 2 ||
          Math.abs(label.y - p.y) >= (box.boxHeight + label.height) / 2,
      ).toBe(true)
    }
    for (const { label: other } of edges) {
      if (label === other) break
      expect(
        Math.abs(label.x - other.x) >= (other.width + label.width) / 2 ||
          Math.abs(label.y - other.y) >= (other.height + label.height) / 2,
      ).toBe(true)
    }
  }
  return edges
}

function closePair(a: Point, b: Point, reverse: boolean, extra: Point[] = []): Study {
  return {
    ...blank,
    variables: [a, b, ...extra].map(({ x, y }, id) => ({ id, name: 'V' + id, isMeasured: true, x, y })),
    arrows: [{ from: reverse ? 1 : 0, to: reverse ? 0 : 1, effect: 0.2 }],
  }
}

// The narrowest three-column layout leaves 13 pixels between adjacent boxes.
test.each([0, 1])('short arrows in both directions keep their effects inside the drawing at y = %i', (y) => {
  for (const reverse of [false, true]) {
    const study = closePair({ x: 0, y }, { x: 0.5, y }, reverse)
    const [edge] = checkLabels(study, 338)
    if (!edge) throw new Error('Missing arrow.')
    expect((edge.end.x - edge.start.x) * (reverse ? -1 : 1)).toBeGreaterThan(5)
    expect(edge.label.x).toBeCloseTo((edge.start.x + edge.end.x) / 2)
  }
})

test('a nearby third box leaves room for the effect on the other side', () => {
  for (const y of [0.32, 0.68]) {
    const study = closePair({ x: 0, y: 0.5 }, { x: 0.5, y: 0.5 }, false, [{ x: 0.25, y }])
    checkLabels(study, 338)
  }
})

test('a short vertical arrow leaves its effect beside the boxes', () => {
  for (const x of [0, 1]) checkLabels(closePair({ x, y: 0 }, { x, y: 0.16 }, false), 338)
})

test('crossing arrows keep wide effects separate and in the original order', () => {
  const { study } = readGraph('dag { A [pos="0,0"] B [pos="1,1"] C [pos="0,1"] D [pos="1,0"] A -> B C -> D }')
  const arrows = study.arrows.map(({ from, to }, i) => ({ from, to, effect: i ? 0.2 : -1.23e-8 }))
  const edges = checkLabels({ ...study, arrows }, 338)
  expect(edges.map((e) => e.text)).toEqual(['−1.23e-8', '0.2'])
  expect(edges[0]?.label.width).toBeGreaterThan(44)
})

test('effect labels on a long chain leave all the boxes clear', () => {
  const { study } = readGraph('dag { A -> B -> C -> D -> E -> F -> G -> H -> I -> J -> K -> L -> M -> N -> O }')
  for (const width of [338, 756]) checkLabels(study, width)
})
