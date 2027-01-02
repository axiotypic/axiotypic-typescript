import type { Plan } from '../precision.ts'
import { studyStream } from './philox.ts'

export interface Population {
  design: Plan['design']
  seed: number | bigint
  standardDeviation: number
  gain: number
  gainStandardDeviation: number | null
}

export type Assumption = 'zero' | 'fixed' | 'uncertain'

// Restart the same replicate stream for each assumption, as in StudySimulation.Start.
// Only an uncertain gain uses a draw before the scores. Draw the usual group first.
export function drawStudy(input: Population, size: number, index: number, assumption: Assumption) {
  const { analysisSeed, normal } = studyStream(input.seed, size, index)
  let truth = assumption === 'zero' ? 0 : input.gain
  if (assumption === 'uncertain') {
    if (input.gainStandardDeviation === null) throw new RangeError('Supply the spread of plausible gains.')
    truth += input.gainStandardDeviation * normal()
  }
  const group = (mean: number) => Array.from({ length: size }, () => mean + input.standardDeviation * normal())
  const usual = input.design === 'TwoSample' ? group(-truth / 2) : null
  const changed = group(usual ? truth / 2 : truth)
  return { analysisSeed, truth, data: { changed, usual } }
}
