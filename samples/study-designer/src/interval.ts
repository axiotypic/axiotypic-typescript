import { BetaDistribution, GammaDistribution, StudentTDistribution } from '@axiotypic/statistics'
import type { Plan } from './precision.ts'
import { minimumSize } from './regression.ts'
import { search } from './size-search.ts'

// A two-sided confidence interval has width twice the critical t value times the estimated standard error.
export function intervalPrecision(
  design: Plan['design'] | { adjusted: number },
  spread: number,
  level: number,
  width: number,
) {
  const first = typeof design === 'string' ? 2 : minimumSize(design.adjusted)
  const groups = design === 'TwoSample' ? 2 : 1
  function probabilityAt(size: number) {
    const degrees = typeof design === 'string' ? groups * (size - 1) : size - design.adjusted - 2
    const critical = new StudentTDistribution(degrees).upperQuantile(level / 2)
    const ratio = width / (2 * critical * spread)
    if (typeof design === 'string') {
      // The sample variance divided by the true variance is a chi-square divided by its degrees of freedom.
      return new GammaDistribution(degrees / 2, degrees / 2).cumulativeProbability((size / groups) * ratio ** 2)
    }
    // In a regression the remaining variation of the cause also varies across studies.
    // The ratio of independent chi-squares U/V is at most r exactly when U/(U+V) <= r/(1+r).
    const r = degrees * ratio ** 2
    const share = new BetaDistribution(degrees / 2, (degrees + 1) / 2)
    return share.cumulativeProbability(r / (1 + r))
  }

  function findSize(target: number, limit: number) {
    // At small sizes a very low target can be met and then missed. Check each size before doubling.
    return search(first, limit, target, 1, probabilityAt, first + 64)
  }
  return { probabilityAt, findSize }
}

// Keep the exact markers even if a sharp rise falls between points on the power curve.
export function intervalCurve(
  probabilityAt: (size: number) => number,
  points: { size: number; narrow: number | null }[],
) {
  const curve: { x: number; y: number }[] = []
  function add(x: number, y: number) {
    const last = curve.at(-1)
    if (last && x - last.x > 1 && Math.abs(y - last.y) > 0.04) {
      const middle = Math.floor((x + last.x) / 2)
      add(middle, probabilityAt(middle))
      add(x, y)
    } else curve.push({ x, y })
  }
  for (const { size, narrow } of points.toSorted((a, b) => a.size - b.size)) {
    if (narrow !== null && size !== curve.at(-1)?.x) add(size, narrow)
  }
  return curve
}
