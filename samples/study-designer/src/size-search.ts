export function search(
  first: number,
  limit: number,
  target: number,
  ceiling: number,
  probabilityAt: (n: number) => number,
  scanThrough = first,
) {
  if (target >= ceiling)
    return { status: 'OutOfReach', size: null, ceiling, probability: probabilityAt(limit) } as const
  let low = first - 1
  let high = first
  let probability = probabilityAt(high)
  while (probability < target && high < limit) {
    low = high
    high = Math.min(limit, high < scanThrough ? high + 1 : 2 * high)
    probability = probabilityAt(high)
  }
  if (probability < target) return { status: 'LargestSizeTooSmall', size: null, ceiling, probability } as const
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    const candidate = probabilityAt(middle)
    if (candidate >= target) {
      high = middle
      probability = candidate
    } else low = middle
  }
  return { status: 'Found', size: high, ceiling, probability } as const
}
