import { type Plan, sizeError, spreadError } from './precision.ts'
import { minimumSize, type RegressionDesign } from './regression.ts'

export const designs = {
  TwoSample: 'Two equal groups',
  OneSample: 'One group',
  Paired: 'Paired changes',
  Regression: 'From the causal graph',
}
export const units = { TwoSample: 'People per group', OneSample: 'People', Paired: 'Pairs', Regression: 'People' }
export const minimumRegressionAmount = 1e-9
export const claims = { GainOnly: 'Gain only (one-sided)', GainOrLoss: 'Gain or loss (two-sided)' }

interface RegressionPlan {
  design: 'Regression'
  regression: RegressionDesign
  analysis: 'PValue'
  size: number
  standardDeviation: number
}

export type StudyInputs = (Plan | RegressionPlan) & {
  gain: number
  gainStandardDeviation: number | null
  gainThatMatters?: number
  narrowWidth?: number
  claim: keyof typeof claims
  level: number
  target: number
}

export const defaults = {
  meansAnalysis: 'PValue' as 'PValue' | 'PosteriorProbability',
  priorMean: '0',
  priorStandardDeviation: '5',
  claimAbove: '0.975',
  narrowWidth: '7',
  gainThatMatters: '0',
  sizes: '50, 70, 90',
  studies: '200',
  seed: '1702',
  design: 'TwoSample' as StudyInputs['design'],
  regression: null as RegressionDesign | null,
  gain: '',
  uncertain: true,
  gainStandardDeviation: '3',
  standardDeviation: '10',
  size: '64',
  claim: 'GainOnly' as keyof typeof claims,
  level: '0.025',
  targetPercent: '80',
}

// A regression always uses a p-value. Keep the choice for studies of means until the user returns.
export function analysisFor(values: typeof defaults) {
  return values.design === 'Regression' ? 'PValue' : values.meansAnalysis
}

export function readInputs(values: typeof defaults): StudyInputs {
  const { design, regression } = values
  const fields = {
    claim: values.claim,
    gain: Number(values.gain),
    standardDeviation: Number(values.standardDeviation),
    gainStandardDeviation: values.uncertain ? Number(values.gainStandardDeviation) : null,
    gainThatMatters: values.uncertain ? (values.gainThatMatters.trim() ? Number(values.gainThatMatters) : NaN) : 0,
    narrowWidth: values.claim === 'GainOrLoss' ? Number(values.narrowWidth) : Number(defaults.narrowWidth),
    size: Number(values.size),
    level: Number(values.level),
    target: Number(values.targetPercent) / 100,
  }
  if (design !== 'Regression') return { design, ...fields }
  if (!regression) throw new RangeError('Choose a regression on the causal graph page.')
  return { design, regression, analysis: 'PValue', ...fields }
}

export function smallestSize(input: StudyInputs) {
  return input.design === 'Regression' ? minimumSize(input.regression.adjusted.length) : 2
}

export function problems(input: StudyInputs) {
  // A chain of small effects in a graph can produce a gain below the usual input limit.
  const minimum = input.design === 'Regression' ? minimumRegressionAmount : 0.001
  const matters = input.gainThatMatters ?? 0
  return {
    gainThatMatters:
      input.gainStandardDeviation !== null && !(matters >= 0 && matters <= 100_000)
        ? 'Enter a gain from 0 to 100,000. With 0, every gain counts.'
        : undefined,
    narrowWidth:
      input.claim === 'GainOrLoss' ? spreadError(input.narrowWidth ?? Number(defaults.narrowWidth)) : undefined,
    size: sizeError(input.size, smallestSize(input)),
    gain:
      spreadError(input.gain, minimum) &&
      `Enter a gain from ${minimum} to 100,000. If lower is better, enter the improvement.`,
    standardDeviation: spreadError(input.standardDeviation),
    gainStandardDeviation:
      input.gainStandardDeviation === null ? undefined : spreadError(input.gainStandardDeviation, minimum),
    level:
      input.level >= 0.000001 && input.level < 0.5 ? undefined : 'Enter a level from 0.000001 up to, but below, 0.5.',
    // Use the same conversion as the input. 99.9 / 100 rounds just above the literal 0.999.
    targetPercent:
      input.target > input.level && input.target <= 99.9 / 100
        ? undefined
        : 'Enter a target above the significance level, up to 99.9%.',
  }
}
