import { solveFalling } from './root-finding.ts'

/** How far a peak can be above the higher end of its step. */
export const RISE: number = 1 / 32

/** A function at one point, with limits for the step that starts there, in either direction. */
export interface Point {
  readonly value: number
  readonly slope: number
  readonly secondDerivative: number

  /**
   * The length of the step. If the second derivative is never below `-c` on the step, this must be at most
   * `1 / (2 √c)`. A peak is at most half a step from the nearer end of its step, so it is at most
   * `c step² / 8` above that end.
   */
  readonly step: number

  /** The largest size that the third derivative can have on the step. */
  readonly thirdDerivative: number
}

/** A step, or a part of one. */
interface Part {
  readonly lower: number
  readonly atLower: Point
  readonly upper: number
  readonly atUpper: Point

  /** How far below zero the second derivative can be. */
  readonly largestFall: number

  /** The largest size that the third derivative can have. */
  readonly thirdDerivative: number
}

/**
 * Finds the highest point of a smooth function that can have several peaks.
 *
 * It first walks along in steps, which are short enough that no peak inside a step is more than `RISE` above the ends
 * of the step. That rules out most of the line. Two peaks can still share a step with a dip between them, and the
 * slopes at the ends don't show it. So it splits each step that is left, until every part is one of these:
 *
 * - too low to hold a point above the highest peak so far
 * - too steep at one end for the slope to reach zero
 * - curved downward throughout, so that it holds at most one peak, which the slopes at its ends show
 *
 * If two peaks differ by less than rounding does, about 1e-13 in the logarithm of a likelihood, it can take either.
 */
export class PeakSearch {
  readonly #evaluate: (x: number) => Point
  readonly #steps: Part[] = []
  #best = -Infinity

  constructor(evaluate: (x: number) => Point) {
    this.#evaluate = evaluate
  }

  /**
   * Walks away from a point until the caller says that nothing higher lies ahead.
   *
   * @param start - Where to start.
   * @param direction - 1 to walk up, or -1 to walk down.
   * @param isFinished - Decides, from the place and the highest value so far, whether to stop. The walk only asks where
   * the function is too low for a peak to be near.
   */
  walk(start: number, direction: -1 | 1, isFinished: (x: number, best: number) => boolean): void {
    let position = start
    let point = this.#evaluate(start)
    this.#best = Math.max(this.#best, point.value)
    while (point.value >= this.#best - RISE || !isFinished(position, this.#best)) {
      const nextPosition = position + direction * point.step
      const next = this.#evaluate(nextPosition)
      this.#best = Math.max(this.#best, next.value)
      if (Math.max(point.value, next.value) >= this.#best - RISE) {
        const ends =
          direction > 0
            ? { lower: position, atLower: point, upper: nextPosition, atUpper: next }
            : { lower: nextPosition, atLower: next, upper: position, atUpper: point }
        // The length of the step gives the limit for the second derivative back.
        const largestFall = 0.25 / (point.step * point.step)
        this.#steps.push({ ...ends, largestFall, thirdDerivative: point.thirdDerivative })
      }
      position = nextPosition
      point = next
    }
  }

  /** Gets the highest peak that the walks passed. */
  getHighest(): number {
    // A closer search would only compare rounding errors.
    const tolerance = 1e-13 + 1e-15 * Math.abs(this.#best)
    let highest = -Infinity
    let position = NaN

    // Only a point with no slope can be a peak.
    const offer = (x: number, { slope, value }: Point): void => {
      if (slope === 0 && value > highest) {
        highest = value
        position = x
      }
    }
    for (const { lower, atLower, upper, atUpper } of this.#steps) {
      offer(lower, atLower)
      offer(upper, atUpper)
    }

    // The steps that surely hold a peak are on top, because a high peak rules out more of the others.
    const parts = this.#steps.toSorted((a, b) => Number(hasTurn(a)) - Number(hasTurn(b)))
    const split = (part: Part, middle: number, point: Point): void => {
      offer(middle, point)
      parts.push({ ...part, upper: middle, atUpper: point }, { ...part, lower: middle, atLower: point })
    }
    for (let part = parts.pop(); part !== undefined; part = parts.pop()) {
      const { lower, atLower, upper, atUpper, largestFall, thirdDerivative } = part
      const width = upper - lower
      const rise = (largestFall * width * width) / 8
      const end = Math.max(atLower.value, atUpper.value)
      if (end + rise <= highest + tolerance) continue

      if (hasTurn(part)) {
        // This comes before the check of the slopes. If the peak is at an end, the slope at the other end can equal its
        // limit. The solver leaves a little of the slope, so this sets it to 0. The parts on both sides then have no
        // turn.
        const peak = solveFalling((x) => this.#evaluate(x).slope, lower, upper)
        split(part, peak, { ...this.#evaluate(peak), slope: 0 })
        continue
      }

      // Without a turn, a peak needs a slope that can reach zero and a curve that can bend upward somewhere.
      const canReachZero = atLower.slope <= largestFall * width && atUpper.slope >= -largestFall * width
      const canBendUpward = atLower.secondDerivative + atUpper.secondDerivative + thirdDerivative * width >= 0
      if (!canReachZero || !canBendUpward) continue
      if (rise > tolerance) {
        const middle = lower + width / 2
        split(part, middle, this.#evaluate(middle))
      } else if (end > highest + tolerance) {
        highest = end
        position = atLower.value >= atUpper.value ? lower : upper
      }
    }
    return position
  }
}

/** Says whether the function rises at the start of a part and falls at its end, so that a peak lies between. */
function hasTurn({ atLower, atUpper }: Part): boolean {
  return atLower.slope > 0 && atUpper.slope < 0
}
