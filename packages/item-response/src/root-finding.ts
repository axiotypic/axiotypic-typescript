interface Point {
  readonly x: number
  readonly y: number
}

/**
 * Finds where a function crosses zero from above, or the end of the range nearest to that place.
 *
 * Rounding can put the crossing just outside a range that should hold it.
 */
export function solveFalling(evaluate: (x: number) => number, lower: number, upper: number): number {
  const at = (x: number): Point => ({ x, y: evaluate(x) })
  if (!(lower < upper)) return lower
  const start = at(lower)
  if (start.y <= 0) return lower
  const end = at(upper)
  return end.y >= 0 ? upper : solveBetween(at, start, end)
}

/** Finds a zero between two points with different signs, by Brent's method. */
function solveBetween(at: (x: number) => Point, start: Point, end: Point): number {
  // The point b has the smaller size of y, and a is on the other side of zero.
  let [a, b] = Math.abs(start.y) < Math.abs(end.y) ? [end, start] : [start, end]
  let previous = a
  let previousDistance = Math.abs(b.x - a.x)
  let isHalved = true
  for (;;) {
    const width = Math.abs(a.x - b.x)
    const tolerance = 1e-12 + 1e-15 * Math.abs(b.x)
    if (b.y === 0 || width <= tolerance) return b.x

    // A step that is longer than half of an earlier one makes too little progress. Halving the range always makes
    // enough.
    const distance = Math.abs(b.x - previous.x)
    const limit: number = isHalved ? distance : previousDistance
    const exact = interpolate(a, b, previous)
    const step = Math.abs(exact) < tolerance / 2 ? (Math.sign(a.x - b.x) * tolerance) / 2 : exact
    const trial = b.x + step
    isHalved = !(
      limit > tolerance &&
      Math.abs(exact) < Math.min(0.75 * width, limit / 2) &&
      trial > Math.min(a.x, b.x) &&
      trial < Math.max(a.x, b.x)
    )
    const next = at(isHalved ? (a.x + b.x) / 2 : trial)

    previousDistance = distance
    previous = b
    if (next.y < 0 === a.y < 0) a = next
    else b = next
    if (Math.abs(a.y) < Math.abs(b.y)) [a, b] = [b, a]
  }
}

/** Estimates the step from b to zero with a curve through three points, or with a line through two. */
function interpolate(a: Point, b: Point, c: Point): number {
  const ratio = b.y / a.y
  const line = (b.x - a.x) * (ratio / (1 - ratio))
  if (c.y === a.y || c.y === b.y) return line
  return line * (c.y / (c.y - a.y)) + (c.x - b.x) * (b.y / (b.y - c.y)) * (a.y / (a.y - c.y))
}
