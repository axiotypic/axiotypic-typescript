import { getQuantile } from '@axiotypic/statistics'
import { passes, rankDiagnostics } from './diagnostics.ts'
import { sample, type Study } from './sampler.ts'

function summarize(gains: Float64Array) {
  const probability = gains.reduce((n, gain) => n + Number(gain > 0), 0) / gains.length
  const width = getQuantile(gains, 0.975) - getQuantile(gains, 0.025)
  return { probability, width }
}

// Only a failed sampling check gives no answer. Let invalid inputs and sampler errors reach the caller.
export function fit(study: Study) {
  const begin = performance.now()
  const { gains, parameters, chains } = sample(study)
  const sampled = performance.now()
  const answer = passes(parameters.map(rankDiagnostics), chains) ? summarize(gains) : null
  const sum = (key: keyof (typeof chains)[number]) => chains.reduce((total, chain) => total + chain[key], 0)
  return {
    answer,
    warmupMs: sum('warmupMs'),
    drawMs: sum('drawMs'),
    summaryMs: performance.now() - sampled,
    fitMs: performance.now() - begin,
    steps: sum('steps'),
    warmupSteps: sum('warmupSteps'),
    divergences: sum('divergences'),
    depthHits: sum('depthHits'),
    drawBytes: parameters.length * gains.byteLength,
  }
}
