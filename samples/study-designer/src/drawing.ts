import { drawingSize, type Study, type Point, type Arrow } from './graph.ts'

// Keep coordinates in the file independent of the size of the browser window.
export function frame(study: Study, available: number) {
  const { columnsNeeded, lines } = drawingSize(study)
  const compact = available < 560
  const boxWidth = compact ? 96 : 136
  const boxHeight = compact ? 44 : 50
  const left = boxWidth / 2 + (compact ? 12 : 24)
  const top = boxHeight / 2 + 32
  const width = Math.max(338, available, columnsNeeded * (boxWidth + 16))
  const height = 460 + (lines - 5) * 100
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

function boundary(start: Point, end: Point, box: Frame) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const scale = Math.min(1, (box.boxWidth / 2 + 3) / Math.abs(dx), (box.boxHeight / 2 + 3) / Math.abs(dy))
  return { x: start.x + dx * scale, y: start.y + dy * scale }
}

interface Bounds extends Point {
  width: number
  height: number
}

// Count the area covered, allowing two pixels between neighboring outlines.
function overlap(a: Bounds, b: Bounds) {
  const width = Math.min(a.width, b.width, (a.width + b.width) / 2 + 2 - Math.abs(a.x - b.x))
  const height = Math.min(a.height, b.height, (a.height + b.height) / 2 + 2 - Math.abs(a.y - b.y))
  return Math.max(0, width) * Math.max(0, height)
}

const shares = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]

function placeLabel(start: Point, middle: Point, end: Point, text: string, box: Frame, occupied: Bounds[]) {
  const width = Math.max(44, 12 + 8 * text.length)
  const height = 22
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy)
  const nx = length ? -dy / length : 0
  const ny = length ? dx / length : 1
  let best = { x: middle.x, y: middle.y, width, height }
  let least = Infinity
  function consider(x: number, y: number) {
    const label = {
      x: Math.max(width / 2 + 1, Math.min(box.width - width / 2 - 1, x)),
      y: Math.max(height / 2 + 1, Math.min(box.height - height / 2 - 1, y)),
      width,
      height,
    }
    let area = 0
    for (const rect of occupied) {
      area += overlap(label, rect)
      if (area >= least) return
    }
    best = label
    least = area
  }

  // Prefer the middle of the whole arrow, including the head. Move beside
  // the curve if the effect would hide more than 70% of the arrow.
  const beside = (Math.abs(nx) * width + Math.abs(ny) * height) / 2 + 3
  const hidden = Math.min(width / Math.abs(dx), height / Math.abs(dy))
  for (const offset of hidden > 0.7 ? [beside, -beside] : [0, beside, -beside]) {
    for (const t of shares) {
      const u = 1 - t
      consider(
        u * u * start.x + 2 * u * t * middle.x + t * t * end.x + offset * nx,
        u * u * start.y + 2 * u * t * middle.y + t * t * end.y + offset * ny,
      )
      if (least === 0) return { label: best, area: least }
    }
  }

  // A narrow gap can leave room only outside the pair of boxes. Try both
  // sides and shift along the gap if a third box occupies the middle.
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  const step = horizontal ? width : height
  const outside = horizontal ? (box.boxHeight + height) / 2 + 3 : (box.boxWidth + width) / 2 + 3
  for (const shift of [0, -step / 2, step / 2, -step, step]) {
    for (const offset of [-outside, outside]) {
      consider(middle.x + (horizontal ? shift : offset), middle.y + (horizontal ? offset : shift))
      if (least === 0) return { label: best, area: least }
    }
  }
  return { label: best, area: least }
}

export function draw(study: Study, box: Frame) {
  const nodes = study.variables.map((v) => ({ ...place(v, box), id: v.id, width: box.boxWidth, height: box.boxHeight }))
  const edges = study.arrows.map((arrow: Arrow) => {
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
    const start = boundary(from, middle, box)
    const end = boundary(to, middle, box)
    return {
      start,
      end,
      middle,
      short: Math.hypot(end.x - start.x, end.y - start.y) <= 8,
      text: Number(arrow.effect.toPrecision(3)).toString().replace('-', '−'),
      path: 'M' + start.x + ' ' + start.y + ' Q' + middle.x + ' ' + middle.y + ' ' + end.x + ' ' + end.y,
    }
  })

  // Giving a constrained arrow first choice can leave enough room for both labels.
  function layout(order: typeof edges) {
    const occupied: Bounds[] = [...nodes]
    let total = 0
    const placed = order.map((edge) => {
      const { label, area } = placeLabel(edge.start, edge.middle, edge.end, edge.text, box, occupied)
      occupied.push(label)
      total += area
      return { ...edge, label }
    })
    return { placed, total }
  }
  const first = layout(edges)
  if (first.total === 0 || edges.length < 2) return first.placed
  const second = layout(edges.toReversed())
  return second.total < first.total ? second.placed.toReversed() : first.placed
}
