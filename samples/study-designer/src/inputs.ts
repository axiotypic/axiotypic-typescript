import { type Design, type Plan, sizeError, spreadError } from './precision.ts'

export const designs = { TwoSample: 'Two equal groups', OneSample: 'One group', Paired: 'Paired changes' }
export const units = { TwoSample: 'People per group', OneSample: 'People', Paired: 'Pairs' }
export const claims = { GainOnly: 'Gain only (one-sided)', GainOrLoss: 'Gain or loss (two-sided)' }

export interface StudyInputs extends Plan {
  gain: number
  gainStandardDeviation: number | null
  claim: keyof typeof claims
  level: number
  target: number
}

export const defaults = {
  design: 'TwoSample' as Design,
  gain: '',
  uncertain: true,
  gainStandardDeviation: '3',
  standardDeviation: '10',
  size: '64',
  claim: 'GainOnly' as keyof typeof claims,
  level: '0.025',
  targetPercent: '80',
}

export function readInputs(values: typeof defaults): StudyInputs {
  return {
    design: values.design,
    claim: values.claim,
    gain: Number(values.gain),
    standardDeviation: Number(values.standardDeviation),
    gainStandardDeviation: values.uncertain ? Number(values.gainStandardDeviation) : null,
    size: Number(values.size),
    level: Number(values.level),
    target: Number(values.targetPercent) / 100,
  }
}

export function problems(input: StudyInputs) {
  return {
    size: sizeError(input.size),
    gain: spreadError(input.gain) && 'Enter a gain from 0.001 to 100,000. If lower is better, enter the improvement.',
    standardDeviation: spreadError(input.standardDeviation),
    gainStandardDeviation: input.gainStandardDeviation === null ? undefined : spreadError(input.gainStandardDeviation),
    level:
      input.level >= 0.000001 && input.level < 0.5 ? undefined : 'Enter a level from 0.000001 up to, but below, 0.5.',
    // Use the same conversion as the input. 99.9 / 100 rounds just above the literal 0.999.
    targetPercent:
      input.target > input.level && input.target <= 99.9 / 100
        ? undefined
        : 'Enter a target above the significance level, up to 99.9%.',
  }
}
