import { NormalDistribution } from '@axiotypic/statistics'
import type { fit } from './fit.ts'

type Answer = NonNullable<ReturnType<typeof fit>['answer']>

export interface Outcome {
  truth: number
  answer: Answer | null
}

export interface Rules {
  claimAbove: number
  narrowWidth: number
}

interface Outcomes {
  zero: Outcome[]
  fixed: Outcome[]
  uncertain: Outcome[] | null
}

const z = new NormalDistribution().quantile(0.975)

// ProportionInterval.Wilson at 95%. The equivalent product for the lower
// endpoint avoids subtracting nearly equal quantities for rare successes.
function wilson(met: number, studies: number) {
  const square = z * z
  const p = met / studies
  const center = met + square / 2
  const spread = z * Math.sqrt(p * (studies - met) + square / 4)
  return {
    lower: met === 0 ? 0 : p * (met / (center + spread)),
    upper: met === studies ? 1 : (center + spread) / (studies + square),
  }
}

function share(outcomes: Outcome[], goal: (answer: Answer) => boolean, needsGain = false) {
  let met = 0
  let possible = 0
  for (const { truth, answer } of outcomes) {
    if (needsGain && truth <= 0) continue
    if (answer === null) possible++
    else if (goal(answer)) met++
  }
  // Keep every study in the denominator. A missing answer may or may not meet
  // the goal, so use the outer Wilson limits across those two possibilities.
  const studies = outcomes.length
  const lowest = met / studies
  const highest = (met + possible) / studies
  return {
    met,
    lowest,
    highest,
    middle: (lowest + highest) / 2,
    lower: wilson(met, studies).lower,
    upper: wilson(met + possible, studies).upper,
  }
}

// Count each assumption separately. Only success depends on the true gain.
export function countGoals(outcomes: Outcome[], rules: Rules) {
  const claims = (a: Answer) => a.probability > rules.claimAbove
  const narrow = (a: Answer) => a.width <= rules.narrowWidth
  return {
    withoutAnswer: outcomes.filter((r) => r.answer === null).length,
    claims: share(outcomes, claims),
    narrow: share(outcomes, narrow),
    narrowClaims: share(outcomes, (a) => claims(a) && narrow(a)),
    success: share(outcomes, claims, true),
  }
}

export function summarizeSize(size: number, rules: Rules, { zero, fixed, uncertain }: Outcomes) {
  const baseline = countGoals(zero, rules)
  const expected = countGoals(fixed, rules)
  const plausible = uncertain ? countGoals(uncertain, rules) : null
  return {
    size,
    studies: zero.length + fixed.length + (uncertain?.length ?? 0),
    withoutAnswer: baseline.withoutAnswer + expected.withoutAnswer + (plausible?.withoutAnswer ?? 0),
    falseClaims: baseline.claims,
    claims: expected.claims,
    narrowClaims: expected.narrowClaims,
    narrow: expected.narrow,
    success: plausible?.success ?? null,
    uncertainNarrowClaims: plausible?.narrowClaims ?? null,
  }
}
