import { graphRows, type Study, type Point, type Arrow } from './graph.ts'

// Keep coordinates in the file independent of the size of the browser window.
export function frame(study: Study, available: number) {
  // Size the canvas from the structure so it stays still as a variable moves.
  const rows = graphRows(study)
  const compact = available < 560
  const boxWidth = compact ? 96 : 136
  const boxHeight = compact ? 44 : 50
  const left = boxWidth / 2 + (compact ? 12 : 24)
  const top = boxHeight / 2 + 32
  const width = Math.max(338, available, ...rows.map((row) => row.length * (boxWidth + 16)))
  const height = Math.max(460, study.variables.length * 45, rows.length * 100)
  return { width, height, left, top, boxWidth, boxHeight, spanX: width - 2 * left, spanY: height - 2 * top }
}

export type Frame = ReturnType<typeof frame>

export function place(point: Point, box: Frame): Point {
  return { x: box.left + point.x * box.spanX, y: box.top + point.y * box.spanY }
}

export function atPoint(study: Study, box: Frame, point: Point) {
  return study.variables.findLast((v) => {
    const p = place(v, box)
    return Math.abs(point.x - p.x) <= box.boxWidth / 2 + 4 && Math.abs(point.y - p.y) <= box.boxHeight / 2 + 4
  })
}

function boundary(start: Point, end: Point, box: Frame, margin: number) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const scale = Math.min(1, (box.boxWidth / 2 + margin) / Math.abs(dx), (box.boxHeight / 2 + margin) / Math.abs(dy))
  return { x: start.x + dx * scale, y: start.y + dy * scale }
}

export function draw(study: Study, box: Frame) {
  const nodes = study.variables.map((v) => ({ ...place(v, box), id: v.id }))
  const labels: Point[] = []
  const overlaps = (p: Point) =>
    nodes.some((n) => Math.abs(p.x - n.x) < box.boxWidth / 2 + 25 && Math.abs(p.y - n.y) < box.boxHeight / 2 + 13) ||
    labels.some((l) => Math.abs(p.x - l.x) < 49 && Math.abs(p.y - l.y) < 24)
  return study.arrows.map((arrow: Arrow) => {
    const from = nodes.find((n) => n.id === arrow.from)
    const to = nodes.find((n) => n.id === arrow.to)
    if (!from || !to) throw new RangeError('Missing arrow endpoint.')
    // Bend long arrows around boxes that would hide the line.
    const dx = to.x - from.x
    const dy = to.y - from.y
    const middle = { x: from.x + dx / 2, y: from.y + dy / 2 }
    const blocked = nodes.some((n) => {
      if (n === from || n === to) return false
      const fraction = ((n.x - from.x) * dx + (n.y - from.y) * dy) / (dx * dx + dy * dy)
      return (
        fraction > 0 &&
        fraction < 1 &&
        Math.abs(n.x - from.x - dx * fraction) < box.boxWidth / 2 + 6 &&
        Math.abs(n.y - from.y - dy * fraction) < box.boxHeight / 2 + 6
      )
    })
    if (blocked) {
      if (Math.abs(dx) > Math.abs(dy)) middle.y += middle.y < box.height / 2 ? 96 : -96
      else if (Math.abs(dx) > box.boxWidth / 2) middle.x += middle.x < box.width / 2 ? -box.boxWidth : box.boxWidth
      else middle.x += middle.x < box.width / 2 ? box.boxWidth + 60 : -box.boxWidth - 60
    }
    const start = boundary(from, middle, box, 4)
    const end = boundary(to, middle, box, 9)
    function between(t: number) {
      const u = 1 - t
      return {
        x: u * u * start.x + 2 * u * t * middle.x + t * t * end.x,
        y: u * u * start.y + 2 * u * t * middle.y + t * t * end.y,
      }
    }
    const label = [0.5, 0.38, 0.62, 0.25, 0.75].map(between).find((p) => !overlaps(p)) ?? between(0.5)
    labels.push(label)
    return {
      start,
      end,
      label,
      path: 'M' + start.x + ' ' + start.y + ' Q' + middle.x + ' ' + middle.y + ' ' + end.x + ' ' + end.y,
    }
  })
}
