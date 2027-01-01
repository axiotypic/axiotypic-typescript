// What turns a discrimination for a normal curve into one for a logistic curve.
export const NORMAL_METRIC = 1.702

/**
 * An item and its two values in the two-parameter logistic model.
 *
 * The log odds of a yes are `discrimination (ability - difficulty)`, for a population with a mean ability of 0 and a
 * standard deviation of 1.
 */
export class BankItem {
  readonly name: string

  /** How sharply the item separates people whose ability is near the difficulty. */
  readonly discrimination: number

  /** The ability that gives an even chance of a yes. */
  readonly difficulty: number

  constructor(name: string, discrimination: number, difficulty: number) {
    this.name = name
    this.discrimination = discrimination
    this.difficulty = difficulty
  }

  /** The intercept, for log odds written as `slope ability + intercept`. The slope is the discrimination. */
  get intercept(): number {
    return -this.discrimination * this.difficulty
  }

  /** The discrimination divided by 1.702, for a list that leaves that factor out. */
  get normalMetricDiscrimination(): number {
    return this.discrimination / NORMAL_METRIC
  }

  /**
   * Gets the chance of a yes from a person with this ability.
   *
   * @throws RangeError - The ability isn't a finite number.
   */
  probability(ability: number): number {
    const logOdds = this.discrimination * (requireFinite(ability, 'ability') - this.difficulty)
    // With negative log odds, exp(-logOdds) can be too large for a number when the chance itself isn't too small.
    return logOdds < 0 ? Math.exp(logOdds) / (1 + Math.exp(logOdds)) : 1 / (1 + Math.exp(-logOdds))
  }

  /**
   * Gets the information that the item gives at an ability, which is the square of the discrimination times the chance
   * of a yes and the chance of a no. It is largest at the difficulty.
   *
   * @throws RangeError - The ability isn't a finite number.
   */
  information(ability: number): number {
    // This uses the size of the log odds, because a chance near 1 has lost the digits of the other chance.
    const logOdds = this.discrimination * (requireFinite(ability, 'ability') - this.difficulty)
    const odds = Math.exp(-Math.abs(logOdds))
    return (this.discrimination * this.discrimination * odds) / ((1 + odds) * (1 + odds))
  }
}

/** Gets an argument that is finite. */
export function requireFinite(value: number, name: string): number {
  if (Number.isFinite(value)) return value
  throw new RangeError(`The ${name} must be a finite number.`)
}
