// The 15-point Kronrod rule includes all seven points of the Gauss rule. Each row gives the distance
// from the center on [-1, 1] and the two weights, for both signs. The center occurs only once.
// See Integrate.GaussKronrod in axiotypic-dotnet and QUADPACK's DQK15.
const RULE = [
  [0, 0.20948214108472782, 0.4179591836734694],
  [0.20778495500789848, 0.20443294007529889, 0],
  [0.4058451513773972, 0.19035057806478542, 0.3818300505051189],
  [0.5860872354676911, 0.1690047266392679, 0],
  [0.7415311855993945, 0.14065325971552592, 0.27970539148927664],
  [0.8648644233597691, 0.10479001032225019, 0],
  [0.9491079123427585, 0.06309209262997856, 0.1294849661688697],
  [0.9914553711208126, 0.022935322010529224, 0],
] as const

function integratePart(f: (x: number) => number, a: number, b: number) {
  const mid = (a + b) / 2
  const half = (b - a) / 2
  let fine = 0
  let coarse = 0
  const samples: [number, number][] = []
  for (const [node, kronrod, gauss] of RULE) {
    const left = f(mid - node * half)
    const right = node === 0 ? 0 : f(mid + node * half)
    samples.push([left, kronrod])
    if (node !== 0) samples.push([right, kronrod])
    fine += kronrod * (left + right)
    coarse += gauss * (left + right)
  }

  // QUADPACK scales the difference between the two estimates by the mean absolute deviation.
  const mean = fine / 2
  let deviation = 0
  for (const [value, weight] of samples) deviation += weight * Math.abs(value - mean)
  const ratio = deviation === 0 ? 0 : Math.min(1, (200 * Math.abs(fine - coarse)) / deviation)
  const error = Math.max(deviation * ratio * Math.sqrt(ratio), 50 * Number.EPSILON * fine)
  return { a, b, value: half * fine, error: half * error }
}

/** Integrate a weighted probability over [0, 1]. Split the interval with the largest estimated error first. */
export function averageProbability(f: (x: number) => number, breakpoints: number[]): number {
  const interior = new Set(breakpoints.filter((x) => x > 0 && x < 1))
  const parts: ReturnType<typeof integratePart>[] = []
  let start = 0
  for (const end of [...interior, 1].toSorted((a, b) => a - b)) {
    parts.push(integratePart(f, start, end))
    start = end
  }
  for (;;) {
    let value = 0
    let error = 0
    for (const part of parts) {
      value += part.value
      error += part.error
    }
    const worst = parts.reduce((x, y) => (x.error > y.error ? x : y))
    const { a, b } = worst
    const mid = (a + b) / 2
    if (error <= 1e-11 * value || parts.length >= 1024 || mid === a || mid === b) return value
    parts[parts.indexOf(worst)] = integratePart(f, a, mid)
    parts.push(integratePart(f, mid, b))
  }
}
