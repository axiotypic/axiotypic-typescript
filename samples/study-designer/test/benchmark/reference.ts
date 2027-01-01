import type { fit } from '../../src/bayesian/fit.ts'
import { prior, scores } from './data.ts'

// Means of eight fits of these same observations in .NET. See the benchmark notes for reproduction.
export const references = [
  { two: false, gain: 5, probability: 0.99953125, width: 5.256470439 },
  { two: true, gain: 5, probability: 0.98303125, width: 6.541981927 },
  { two: false, gain: 0, probability: 0.597625, width: 5.328421672 },
  { two: true, gain: 0, probability: 0.30634375, width: 6.53562514 },
]

export function cases({ two, gain }: (typeof references)[number]) {
  const data = scores(two, 70, gain, 1702)
  return Array.from({ length: 8 }, (_, i) => ({ data, prior, seed: BigInt(1702 + i) }))
}

export function compare(reference: (typeof references)[number], fits: ReturnType<typeof fit>[]) {
  const probability = fits.reduce((sum, f) => sum + (f.answer?.probability ?? NaN), 0) / fits.length
  const width = fits.reduce((sum, f) => sum + (f.answer?.width ?? NaN), 0) / fits.length
  const passed =
    fits.length === 8 &&
    fits.every((f) => f.answer !== null) &&
    Math.abs(probability - reference.probability) <= 0.04 &&
    Math.abs(width - reference.width) <= 0.05 * reference.width
  return { ...reference, measured: { probability, width }, passed }
}
