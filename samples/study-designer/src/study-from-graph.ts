import { type Analysis, causalLevel, smallestEffect } from './analysis.ts'
import { type Study, variable } from './graph.ts'
import { defaults, minimumRegressionAmount } from './inputs.ts'
import { rounded } from './linear-model.ts'
import { spreadError } from './precision.ts'

// Keep six decimal places, or six significant digits for small amounts, as in CausalPage.CreateStudy.
function roundPoints(value: number) {
  const decimals = Math.min(15, Math.max(6, 5 - Math.floor(Math.log10(value))))
  // Scaling by 10 can turn a near miss into a tie. Scaling by 2 is exact, and the
  // remaining factor of 5 is odd, so a binary fraction of one half stays a half.
  if ((value * 2 ** decimals) % 1 === 0.5) return rounded(value, 10 ** decimals)
  return Number(value.toFixed(decimals))
}

export function studyFromGraph(study: Study, result: Analysis, values: typeof defaults) {
  const { current, effect, cause, outcome, people, targetPercent } = result
  const { spread } = current
  if (!current.valid || spread === null || !Number.isFinite(spread) || spread <= 0) return null
  if (effect === null || !(Math.abs(effect) > smallestEffect)) return null

  const scale = Number(values.standardDeviation)
  const magnitude = Math.abs(effect)
  const points =
    spreadError(scale) || spreadError(magnitude * scale, minimumRegressionAmount)
      ? Number(defaults.standardDeviation)
      : scale
  const gain = roundPoints(magnitude * points)
  const name = (id: number) => variable(study, id).name
  return {
    ...values,
    analysis: 'PValue',
    design: 'Regression',
    regression: {
      cause: name(cause),
      outcome: name(outcome),
      adjusted: current.adjusted.map(name),
      spread,
      lowersOutcome: effect < 0,
    },
    gain: String(gain),
    standardDeviation: String(points),
    gainStandardDeviation: String(Math.max(minimumRegressionAmount, roundPoints(gain / 2))),
    claim: 'GainOnly',
    level: String(causalLevel),
    size: String(people),
    targetPercent: String(targetPercent),
  } satisfies typeof defaults
}
