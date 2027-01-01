const squares = (values: number[], mean: number) => values.reduce((s, x) => s + (x - mean) ** 2, 0)
const sum = (values: Float64Array) => values.reduce((s, x) => s + x, 0)

// Independent check for the four reference studies only. Sum the posterior density on
// a grid of gains and noise levels, without using the sampler or its model function.
export function integrateGain(data: { changed: number[]; usual: number[] | null }, step: 0.02 | 0.04) {
  const { changed, usual } = data
  const n = changed.length
  const mean = (values: number[]) => values.reduce((s, x) => s + x, 0) / n
  const a = mean(changed)
  const b = usual ? mean(usual) : 0
  const within = squares(changed, a) + (usual ? squares(usual, b) : 0)
  const contrast = a - b
  const bins = new Float64Array(40 / step)
  const noiseStep = 5 * step

  // For equal groups the mean difference and midpoint are independent given the noise.
  // Integrate out the center. Its normal prior adds 400 to the midpoint variance.
  for (let noise = noiseStep / 2; noise < 40; noise += noiseStep) {
    const variance = noise ** 2
    const contrastVariance = ((usual ? 2 : 1) * variance) / n
    const midpointVariance = 400 + variance / (2 * n)
    const midpoint = usual ? Math.log(midpointVariance) + ((a + b) / 2) ** 2 / midpointVariance : 0
    // The within-group residuals account for n - 1 powers of noise per group.
    // The contrast adds one. Constant factors cancel when normalizing the bins.
    const exponent = usual ? 2 * n - 1 : n
    const logWeight = -exponent * Math.log(noise / 10) - (within / variance + variance / 400 + midpoint) / 2
    for (let i = 0; i < bins.length; i++) {
      const gain = (i + 0.5) * step - 20
      const penalty = gain ** 2 / 25 + (contrast - gain) ** 2 / contrastVariance
      bins[i] = (bins[i] ?? 0) + Math.exp(logWeight - penalty / 2)
    }
  }

  const total = sum(bins)
  function quantile(p: number) {
    let left = p * total
    for (const [index, mass] of bins.entries()) {
      if (mass > 0 && left <= mass) return (index + left / mass) * step - 20
      left -= mass
    }
    throw new Error('The reference grid has no quantile.')
  }
  return { probability: sum(bins.subarray(bins.length / 2)) / total, width: quantile(0.975) - quantile(0.025) }
}
