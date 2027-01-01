import { estimateAbility } from './ability-estimator.ts'
import { AbilityLikelihood } from './ability-likelihood.ts'
import { AbilityPrior } from './ability-prior.ts'
import { type AbilityScore, createScore, type ScoreMethod } from './ability-score.ts'
import { BankItem, NORMAL_METRIC, requireFinite } from './bank-item.ts'

const MINIMUM_DISCRIMINATION = 0.001
const MAXIMUM_DISCRIMINATION = 100
const MAXIMUM_DIFFICULTY = 1000

export const DISCRIMINATION_LIMITS = 'from 0.001 to 100'
export const DIFFICULTY_LIMITS = 'from -1,000 to 1,000'

const METHODS: ReadonlySet<ScoreMethod> = new Set([
  'PosteriorMean',
  'PosteriorMode',
  'WeightedLikelihood',
  'MaximumLikelihood',
])

/**
 * Test items with known values, which turn a person's answers into a score.
 *
 * The log odds of a yes are `discrimination (ability - difficulty)`. Published lists write this in several ways, and
 * there is a method for each. A bank never changes.
 *
 * @example
 * ```ts
 * const bank = ItemBank.fromDifficulty(['ball', 'milk', 'think'], [1.2, 1.8, 1.3], [-1.6, -0.7, 1.7])
 * const score = bank.scorePerson(['ball', 'milk', 'think'], [1, 1, 0])
 * score.value // About 0.29
 * score.standardError // About 0.75
 * ```
 */
export class ItemBank {
  /** The items, in the order that you gave them. */
  readonly items: readonly BankItem[]

  /** The spread of ability that a score starts from. */
  readonly prior: AbilityPrior

  readonly #byName: ReadonlyMap<string, BankItem>

  private constructor(items: readonly BankItem[], byName: ReadonlyMap<string, BankItem>, prior: AbilityPrior) {
    this.items = items
    this.prior = prior
    this.#byName = byName
  }

  /**
   * Creates a bank from a list with log odds of `discrimination (ability - difficulty)`.
   *
   * @param items - The names of the items, which must differ. Upper and lower case count as different.
   * @param discrimination - A number from 0.001 to 100 for each item.
   * @param difficulty - A number from -1,000 to 1,000 for each item.
   * @throws RangeError - There are no items, a name is empty or repeated, the lists differ in length, or a value is
   * outside its limits.
   */
  static fromDifficulty(
    items: Iterable<string>,
    discrimination: Iterable<number>,
    difficulty: Iterable<number>,
  ): ItemBank {
    return ItemBank.#create(items, discrimination, 'discrimination', difficulty, 'difficulty', (a, b) => [a, b])
  }

  /**
   * Creates a bank from a list with log odds of `slope ability + intercept`.
   *
   * @param items - The names of the items, which must differ.
   * @param slope - A number from 0.001 to 100 for each item.
   * @param intercept - A number for each item. An easy item has a positive one.
   * @throws RangeError - The lists aren't valid, or a value is outside the limits of `fromDifficulty` after the
   * conversion.
   */
  static fromIntercept(items: Iterable<string>, slope: Iterable<number>, intercept: Iterable<number>): ItemBank {
    return ItemBank.#create(items, slope, 'slope', intercept, 'intercept', (a, d) => [
      a,
      settle(-d / a, -MAXIMUM_DIFFICULTY, MAXIMUM_DIFFICULTY),
    ])
  }

  /**
   * Creates a bank from a list with log odds of `1.702 discrimination (ability - difficulty)`. Such a list follows the
   * normal curve, and is often said to be in the normal metric.
   *
   * @param items - The names of the items, which must differ.
   * @param discrimination - A number for each item.
   * @param difficulty - A number from -1,000 to 1,000 for each item.
   * @throws RangeError - The lists aren't valid, or a value is outside the limits of `fromDifficulty` after the
   * conversion.
   */
  static fromNormalMetric(
    items: Iterable<string>,
    discrimination: Iterable<number>,
    difficulty: Iterable<number>,
  ): ItemBank {
    return ItemBank.#create(items, discrimination, 'discrimination', difficulty, 'difficulty', (a, b) => [
      settle(a * NORMAL_METRIC, MINIMUM_DISCRIMINATION, MAXIMUM_DISCRIMINATION),
      b,
    ])
  }

  /**
   * Creates a bank from a Rasch list, with log odds of `ability - difficulty` and its own mean and standard deviation
   * of ability. The bank has a mean of 0 and a standard deviation of 1, so its scores and difficulties are not those of
   * the list.
   *
   * @param items - The names of the items, which must differ.
   * @param difficulty - A number for each item.
   * @param abilityMean - The mean ability in the list, which is 0 in many of them.
   * @param abilityStandardDeviation - The standard deviation of ability in the list, from 0.001 to 100.
   * @throws RangeError - The lists or the numbers aren't valid, or a difficulty is outside the limits of
   * `fromDifficulty` after the conversion.
   */
  static fromRasch(
    items: Iterable<string>,
    difficulty: Iterable<number>,
    abilityMean: number,
    abilityStandardDeviation: number,
  ): ItemBank {
    requireFinite(abilityMean, 'mean of ability')
    if (!isDiscrimination(abilityStandardDeviation)) {
      throw new RangeError(`The standard deviation of ability must be ${DISCRIMINATION_LIMITS}.`)
    }
    const names = Array.from(items)
    const slopes = names.map(() => abilityStandardDeviation)
    return ItemBank.#create(names, slopes, 'discrimination', difficulty, 'difficulty', (a, b) => [
      a,
      settle((b - abilityMean) / a, -MAXIMUM_DIFFICULTY, MAXIMUM_DIFFICULTY),
    ])
  }

  static #create(
    items: Iterable<string>,
    first: Iterable<number>,
    firstName: string,
    second: Iterable<number>,
    secondName: string,
    convert: (first: number, second: number) => readonly [discrimination: number, difficulty: number],
  ): ItemBank {
    const [names, firsts, seconds] = [Array.from(items), Array.from(first), Array.from(second)]
    if (names.length === 0) throw new RangeError('A bank needs at least one item.')
    if (firsts.length !== names.length) throw new RangeError(`There must be a ${firstName} for each item.`)
    if (seconds.length !== names.length) throw new RangeError(`There must be a ${secondName} for each item.`)

    const byName = new Map<string, BankItem>()
    for (const [index, name] of names.entries()) {
      const [discrimination, difficulty] = convert(firsts[index] ?? NaN, seconds[index] ?? NaN)
      if (discrimination < 0) {
        throw new RangeError(
          `The ${firstName} at index ${index} is negative. The answers may be coded the wrong way round.`,
        )
      }
      if (!isDiscrimination(discrimination)) {
        throw new RangeError(`The ${firstName} at index ${index} must give a discrimination ${DISCRIMINATION_LIMITS}.`)
      }
      if (!isDifficulty(difficulty)) {
        throw new RangeError(`The ${secondName} at index ${index} must give a difficulty ${DIFFICULTY_LIMITS}.`)
      }
      if (name === '') throw new RangeError(`The name at index ${index} is empty.`)
      if (byName.has(name)) throw new RangeError(`The name at index ${index} is already in the bank.`)
      byName.set(name, new BankItem(name, discrimination, difficulty))
    }
    return new ItemBank([...byName.values()], byName, AbilityPrior.standardNormal)
  }

  /** Creates a copy of the bank that starts from another spread of ability. Use one prior for everyone you compare. */
  withPrior(prior: AbilityPrior): ItemBank {
    return new ItemBank(this.items, this.#byName, prior)
  }

  /**
   * Gets how much the items together tell about a person with this ability. One over its square root is about the error
   * of a score without a prior, for someone who answers every item.
   *
   * @throws RangeError - The ability isn't a finite number.
   */
  information(ability: number): number {
    return this.items.reduce((total, item) => total + item.information(ability), 0)
  }

  /**
   * Scores one person. Leave out an item that they were not asked.
   *
   * @param items - The names of the items that the person answered, in any order. It can be empty.
   * @param answers - The answer to each of those items, which is 1 for a yes and 0 for a no.
   * @param method - How to score, which is `PosteriorMean` if you give none.
   * @throws RangeError - The lists differ in length, an item isn't in the bank or comes twice, an answer isn't 0 or 1,
   * or the method isn't known.
   */
  scorePerson(items: Iterable<string>, answers: Iterable<number>, method: ScoreMethod = 'PosteriorMean'): AbilityScore {
    if (!METHODS.has(method)) throw new RangeError('The method is not known.')
    const [names, values] = [Array.from(items), Array.from(answers)]
    if (values.length !== names.length) throw new RangeError('There must be as many answers as items.')

    const answered = new Map<BankItem, boolean>()
    for (const [index, name] of names.entries()) {
      const item = this.#byName.get(name)
      if (item === undefined) throw new RangeError(`The item at index ${index} is not in the bank.`)
      if (answered.has(item)) throw new RangeError(`The item at index ${index} comes twice.`)
      const answer = values[index]
      if (answer !== 0 && answer !== 1) {
        throw new RangeError(`The answer at index ${index} must be 1 for a yes or 0 for a no.`)
      }
      answered.set(item, answer === 1)
    }

    const { value, error } = estimateAbility(new AbilityLikelihood(answered), this.prior, method)
    return createScore(value, error, method, answered.size)
  }
}

export function isDiscrimination(value: number): boolean {
  return value >= MINIMUM_DISCRIMINATION && value <= MAXIMUM_DISCRIMINATION
}

export function isDifficulty(value: number): boolean {
  return Math.abs(value) <= MAXIMUM_DIFFICULTY
}

/** Puts a converted value back on its limit, if only rounding moved it past. */
function settle(value: number, minimum: number, maximum: number): number {
  const nearest = Math.min(Math.max(value, minimum), maximum)
  return Math.abs(value - nearest) <= 1e-12 * Math.abs(nearest) ? nearest : value
}
