import type { defaults } from './inputs.ts'
import { simulationProblems, type SimulationPlan } from './simulation.ts'

export interface SimulationRequest {
  plan: SimulationPlan & { seed: number }
  sizes: number[]
  target: number
}

export function readSimulation(values: typeof defaults) {
  if (values.design === 'Regression') throw new RangeError('Choose a group design for simulation.')
  const parts = values.sizes
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const sizes = [...new Set(parts.map((part) => (/^\d+$/.test(part) ? Number(part) : NaN)))].toSorted((a, b) => a - b)
  const plan: SimulationRequest['plan'] = {
    design: values.design,
    gain: Number(values.gain),
    standardDeviation: Number(values.standardDeviation),
    gainStandardDeviation: values.uncertain ? Number(values.gainStandardDeviation) : null,
    priorMean: values.priorMean.trim() ? Number(values.priorMean) : NaN,
    priorStandardDeviation: Number(values.priorStandardDeviation),
    claimAbove: Number(values.claimAbove),
    narrowWidth: Number(values.narrowWidth),
    studies: Number(values.studies),
    seed: values.seed.trim() ? Number(values.seed) : NaN,
  }
  const target = Number(values.targetPercent) / 100
  const errors = {
    ...simulationProblems(plan, sizes),
    // The Windows form limits seeds to nonnegative signed 32-bit integers.
    seed:
      Number.isInteger(plan.seed) && plan.seed >= 0 && plan.seed <= 2147483647
        ? undefined
        : 'Enter a whole number from 0 to 2,147,483,647.',
    targetPercent: target >= 0.01 && target <= 99.9 / 100 ? undefined : 'Enter a target from 1 to 99.9%.',
  }
  const request = Object.values(errors).some(Boolean) ? null : { plan, sizes, target }
  return { request, errors }
}
