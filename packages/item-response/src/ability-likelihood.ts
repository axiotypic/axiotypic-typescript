// Each factor is from 1 to 2, so the product of this many is far below the largest number.
const FACTORS_PER_LOGARITHM = 512

/**
 * The likelihood of one person's answers at any ability, with what the scores need from it.
 *
 * Each answer has a signed slope `s`, which is the discrimination for a yes and its negative for a no. With
 * `z = s (ability - difficulty)`, the chance of the answer is `1 / (1 + exp(-z))`.
 */
export class AbilityLikelihood {
  readonly count: number
  readonly yesCount: number

  /** The sum of the squares of the discriminations. Four times the information is never larger. */
  readonly sumOfSquares: number

  /** The largest discrimination, or 0 without answers. */
  readonly steepest: number

  /** The smallest difficulty, or `Infinity` without answers. */
  readonly easiest: number

  /** The largest difficulty, or `-Infinity` without answers. */
  readonly hardest: number

  readonly #answers: readonly { readonly slope: number; readonly difficulty: number }[]

  /** @param answers - Each item, with whether the answer is a yes. */
  constructor(answers: ReadonlyMap<{ readonly discrimination: number; readonly difficulty: number }, boolean>) {
    this.#answers = Array.from(answers, ([{ discrimination, difficulty }, isYes]) => ({
      slope: isYes ? discrimination : -discrimination,
      difficulty,
    }))
    this.count = this.#answers.length
    this.yesCount = this.#answers.filter(({ slope }) => slope > 0).length
    this.sumOfSquares = this.#answers.reduce((sum, { slope }) => sum + slope * slope, 0)
    this.steepest = this.#answers.reduce((largest, { slope }) => Math.max(largest, Math.abs(slope)), 0)
    this.easiest = this.#answers.reduce((smallest, { difficulty }) => Math.min(smallest, difficulty), Infinity)
    this.hardest = this.#answers.reduce((largest, { difficulty }) => Math.max(largest, difficulty), -Infinity)
  }

  /** Whether some ability makes the answers most likely, so that the likelihood has a highest point. */
  get hasPeak(): boolean {
    return this.yesCount > 0 && this.yesCount < this.count
  }

  /** Gets the logarithm of the likelihood. */
  getLogLikelihood(ability: number): number {
    // The log chance of an answer is min(z, 0) - log(1 + exp(-|z|)). One logarithm of a product replaces many.
    let sum = 0
    let product = 1
    let factors = 0
    for (const { slope, difficulty } of this.#answers) {
      const z = slope * (ability - difficulty)
      sum += Math.min(z, 0)
      product *= 1 + Math.exp(-Math.abs(z))
      factors++
      if (factors === FACTORS_PER_LOGARITHM) {
        sum -= Math.log(product)
        product = 1
        factors = 0
      }
    }
    return sum - Math.log(product)
  }

  /** Gets the slope of the log likelihood, which always falls as ability rises. */
  getSlope(ability: number): number {
    let sum = 0
    for (const { slope, difficulty } of this.#answers) sum += slope / (1 + Math.exp(slope * (ability - difficulty)))
    return sum
  }

  /**
   * Gets the logarithm of what raises the slope of the log likelihood over what lowers it. It has the sign of the
   * slope, so its one zero is the highest point of the likelihood.
   *
   * The slope is the sum of `discrimination (answer - chance of a yes)`. Far from its difficulty an item has a chance
   * of almost 0 or 1, and rounding would lose the difference. So this takes each chance as exactly 1 above the
   * difficulty and 0 below it, and adds up those terms without rounding. They often cancel. What is left of each chance
   * then decides the sign, even if it is too small for a number.
   */
  getLogSlopeRatio(ability: number): number {
    let sum = 0
    let lost = 0
    let nearestBelow = Infinity
    let nearestAbove = Infinity
    for (const { slope, difficulty } of this.#answers) {
      const isBelow = difficulty <= ability
      const distance = Math.abs(slope * (ability - difficulty))
      if (isBelow) nearestBelow = Math.min(nearestBelow, distance)
      else nearestAbove = Math.min(nearestAbove, distance)

      // Here a yes to an item above the ability, or a no to one below it, leaves its whole slope.
      if (isBelow !== slope > 0) {
        const next = sum + slope
        lost += Math.abs(sum) >= Math.abs(slope) ? sum - next + slope : slope - next + sum
        sum = next
      }
    }

    // An item below the ability has a chance of a yes just under 1, which raises the slope. One above it lowers it.
    let raising = 0
    let lowering = 0
    for (const { slope, difficulty } of this.#answers) {
      const distance = Math.abs(slope * (ability - difficulty))
      const size = Math.abs(slope) / (1 + Math.exp(-distance))
      if (difficulty <= ability) raising += size * Math.exp(nearestBelow - distance)
      else lowering += size * Math.exp(nearestAbove - distance)
    }

    const whole = sum + lost
    return getLogSum(Math.max(whole, 0), raising, nearestBelow) - getLogSum(Math.max(-whole, 0), lowering, nearestAbove)
  }

  /**
   * Gets a step from an ability, as `PeakSearch` needs it, over which the information stays below a multiple of its
   * value at the start.
   *
   * The information of an item changes at most by the factor `exp(discrimination h)` over a distance `h`. So over a
   * step of 1 over the largest discrimination it grows at most `e` times.
   *
   * @param information - The information at the start.
   * @param multiple - What multiple of the information the second derivative can reach.
   * @param other - What else the second derivative can reach.
   */
  getStep(information: number, multiple: number, other: number): number {
    return Math.min(1 / this.steepest, 0.5 / Math.sqrt(Math.E * multiple * information + other))
  }

  /**
   * Gets a limit for the third derivative of the log likelihood, over any step from `getStep`.
   *
   * @param information - The information at the start of the step.
   */
  getLargestThirdDerivative(information: number): number {
    return Math.E * this.steepest * information
  }

  /** Gets the information, which is minus the second derivative of the log likelihood. */
  getInformation(ability: number): number {
    return Math.exp(this.getLogInformation(ability).value)
  }

  /**
   * Gets the logarithm of the information, which exists even if the information is too small for a number.
   *
   * @param ability - Where to work it out.
   * @param direction - With 0, this is the information at the ability itself. With 1 it is a limit for every larger
   * ability, and with -1 for every smaller one. An item whose difficulty lies on that side then counts with the most
   * information it can give.
   * @returns The logarithm and its first two derivatives. The derivatives have no meaning for a limit.
   */
  getLogInformation(ability: number, direction: -1 | 0 | 1 = 0): LogInformation {
    const getDistance = (slope: number, difficulty: number): number => {
      const offset = ability - difficulty
      return offset * direction < 0 ? 0 : Math.abs(slope * offset)
    }
    let nearest = Infinity
    for (const { slope, difficulty } of this.#answers) nearest = Math.min(nearest, getDistance(slope, difficulty))

    let sum = 0
    let first = 0
    let second = 0
    for (const { slope, difficulty } of this.#answers) {
      const distance = getDistance(slope, difficulty)
      const odds = Math.exp(-distance)
      const square = slope * slope
      const part = (square * Math.exp(nearest - distance)) / ((1 + odds) * (1 + odds))
      sum += part

      // The logarithm of the information of one item has the slope -a tanh(z / 2) and the second derivative
      // -2a² exp(-z) / (1 + exp(-z))². Moving away from the difficulty loses information, on either side.
      const size = (Math.abs(slope) * (1 - odds)) / (1 + odds)
      const change = ability < difficulty ? size : -size
      first += part * change
      second += part * (change * change - (2 * square * odds) / ((1 + odds) * (1 + odds)))
    }
    first /= sum
    return { value: Math.log(sum) - nearest, slope: first, curvature: second / sum - first * first }
  }

  /**
   * Gets a range that holds the highest point of the likelihood. At that point the average chance of a yes, weighted by
   * discrimination, equals the same average of the answers. Some item is then at or above that chance, and some item at
   * or below it.
   */
  getPeakRange(): readonly [lower: number, upper: number] {
    let yes = 0
    let no = 0
    for (const { slope } of this.#answers) {
      if (slope > 0) yes += slope
      else no -= slope
    }
    const logOdds = Math.log(yes / no)
    const abilities = this.#answers.map(({ slope, difficulty }) => difficulty + logOdds / Math.abs(slope))
    return [abilities.reduce((a, b) => Math.min(a, b)), abilities.reduce((a, b) => Math.max(a, b))]
  }
}

/** The logarithm of the information at an ability, and its first two derivatives. */
interface LogInformation {
  readonly value: number
  readonly slope: number
  readonly curvature: number
}

/** Gets the logarithm of `whole + part exp(-nearest)`. */
function getLogSum(whole: number, part: number, nearest: number): number {
  return whole > 0 ? Math.log(whole + part * Math.exp(-nearest)) : Math.log(part) - nearest
}
