import { describe, expect, test } from 'vitest'
import { NormalDistribution } from '../../statistics/src/index.ts'
import { AbilityPrior, ItemBank } from '../src/index.ts'
import { expectNear } from './support.ts'

const names = ['ball', 'dog', 'milk']
const discrimination = [0.7, 1.3, 2.9]
const difficulty = [-1.7, 0.3, 2.1]
const bank = ItemBank.fromDifficulty(names, discrimination, difficulty)

function expectSameItems(other: ItemBank): void {
  expect(other.items.map(({ name }) => name)).toEqual(names)
  for (const [i, item] of other.items.entries()) {
    expectNear(item.discrimination / (discrimination[i] ?? NaN), 1, 1e-12)
    expectNear(item.difficulty / (difficulty[i] ?? NaN), 1, 1e-12)
  }
}

describe('a bank', () => {
  test('keeps its items in order and starts from the standard normal curve', () => {
    expect(bank.items.map((item) => [item.name, item.discrimination, item.difficulty])).toEqual([
      ['ball', 0.7, -1.7],
      ['dog', 1.3, 0.3],
      ['milk', 2.9, 2.1],
    ])
    expect(bank.prior).toBe(AbilityPrior.standardNormal)
  })

  test('with intercepts keeps its values', () => {
    expectSameItems(
      ItemBank.fromIntercept(
        names,
        discrimination,
        bank.items.map(({ intercept }) => intercept),
      ),
    )
    // An easy item has a positive intercept.
    expectNear(bank.items[0]?.intercept, 0.7 * 1.7, 1e-15)
  })

  test('in the normal metric keeps its values', () => {
    expectSameItems(
      ItemBank.fromNormalMetric(
        names,
        bank.items.map((item) => item.normalMetricDiscrimination),
        difficulty,
      ),
    )
    expect(ItemBank.fromNormalMetric(['ball'], [1], [0]).items[0]?.discrimination).toBe(1.702)
  })

  test('from a Rasch list gives the same chances', () => {
    const [mean, deviation, ability] = [0.4, 1.3, 0.9]
    const rasch = ItemBank.fromRasch(names, difficulty, mean, deviation)
    for (const [i, item] of rasch.items.entries()) {
      expect(item.discrimination).toBe(deviation)
      const logOdds = mean + deviation * ability - (difficulty[i] ?? NaN)
      expectNear(item.probability(ability), 1 / (1 + Math.exp(-logOdds)), 1e-15)
    }
  })

  test('at its limits keeps its values in each form', () => {
    for (const slope of [0.001, 0.003, 0.07, 0.7, 1.1, 1.702, 3, 49, 99.9, 100]) {
      for (const place of [-1000, 1000]) {
        const [item] = ItemBank.fromDifficulty(['a'], [slope], [place]).items
        const [fromIntercept] = ItemBank.fromIntercept(['a'], [slope], [item?.intercept ?? NaN]).items
        const [normal] = ItemBank.fromNormalMetric(['a'], [item?.normalMetricDiscrimination ?? NaN], [place]).items
        const [rasch] = ItemBank.fromRasch(['a'], [place * slope + 0.1], 0.1, slope).items
        expectNear(fromIntercept?.difficulty, place, 1e-9)
        expectNear((normal?.discrimination ?? NaN) / slope, 1, 1e-15)
        expectNear(rasch?.difficulty, place, 1e-9)
      }
    }
    // This is 100 / 1.702 rounded up, which gives a little more than 100.
    expect(ItemBank.fromNormalMetric(['a'], [58.754406580493544], [0]).items[0]?.discrimination).toBe(100)
    expect(() => ItemBank.fromIntercept(['a'], [1], [1000.000001])).toThrow(RangeError)
    expect(() => ItemBank.fromDifficulty(['a'], [1], [1000.0000000001])).toThrow(RangeError)
  })

  test('with another prior leaves the first one alone', () => {
    const prior = AbilityPrior.normal(1, 0.5)
    const other = bank.withPrior(prior)
    expect(other.prior).toBe(prior)
    expect(other.items).toBe(bank.items)
    expect(bank.prior).toBe(AbilityPrior.standardNormal)
    expect(other.scorePerson(['dog'], [1]).value).toBeGreaterThan(bank.scorePerson(['dog'], [1]).value)
  })

  test('adds up the information of its items', () => {
    const expected = bank.items.reduce((sum, item) => sum + item.information(1), 0)
    expect(bank.information(1)).toBe(expected)
  })
})

describe('an item', () => {
  const [, dog] = bank.items

  test('gives its chance and its information', () => {
    const chance = 1 / (1 + Math.exp(-1.3 * 0.7))
    expectNear(dog?.probability(1), chance, 1e-15)
    expectNear(dog?.information(1), 1.3 * 1.3 * chance * (1 - chance), 1e-15)
    expect(dog?.probability(0.3)).toBe(0.5)
    expectNear(dog?.information(0.3), (1.3 * 1.3) / 4, 1e-15)
    expect([dog?.information(-1e300), dog?.information(1e300)]).toEqual([0, 0])
  })

  test('keeps the digits of very small values', () => {
    const [easy] = ItemBank.fromDifficulty(['a'], [1], [0]).items
    expectNear((easy?.probability(-710) ?? NaN) / Math.exp(-710), 1, 1e-12)
    expect([easy?.probability(-1e300), easy?.probability(1e300)]).toEqual([0, 1])
    // Here the chance of a no is far smaller than the rounding of the chance of a yes.
    expectNear((dog?.information(60.3) ?? NaN) / (1.3 * 1.3 * Math.exp(-1.3 * 60)), 1, 1e-12)
  })
})

describe('a bank refuses', () => {
  test.each([
    ['no items', () => ItemBank.fromDifficulty([], [], [])],
    ['an empty Rasch list', () => ItemBank.fromRasch([], [], 0, 1)],
    ['a repeated name', () => ItemBank.fromDifficulty(['a', 'a'], [1, 1], [0, 0])],
    ['an empty name', () => ItemBank.fromDifficulty(['a', ''], [1, 1], [0, 0])],
    ['too many discriminations', () => ItemBank.fromDifficulty(['a'], [1, 1], [0])],
    ['too few difficulties', () => ItemBank.fromDifficulty(['a'], [1], [])],
    ['too few slopes', () => ItemBank.fromIntercept(['a'], [], [0])],
    ['too few intercepts', () => ItemBank.fromIntercept(['a'], [1], [])],
    ['too few Rasch difficulties', () => ItemBank.fromRasch(['a'], [], 0, 1)],
    ['a mean that is not finite', () => ItemBank.fromRasch(['a'], [0], NaN, 1)],
  ])('%s', (_, create) => {
    expect(create).toThrow(RangeError)
  })

  test.each([0, 0.000999, 100.001, NaN, Infinity])('a discrimination of %d', (value) => {
    expect(() => ItemBank.fromDifficulty(['a'], [value], [0])).toThrow('from 0.001 to 100')
    expect(() => ItemBank.fromIntercept(['a'], [value], [0])).toThrow('The slope at index 0')
    expect(() => ItemBank.fromNormalMetric(['a'], [value / 1.702], [0])).toThrow('from 0.001 to 100')
    expect(() => ItemBank.fromRasch(['a'], [0], 0, value)).toThrow('The standard deviation of ability')
  })

  test.each([-1000.001, 1000.001, NaN, -Infinity])('a difficulty of %d', (value) => {
    expect(() => ItemBank.fromDifficulty(['a'], [1], [value])).toThrow('from -1,000 to 1,000')
    expect(() => ItemBank.fromIntercept(['a'], [0.5], [value / 2])).toThrow('The intercept at index 0')
    expect(() => ItemBank.fromNormalMetric(['a'], [1], [value])).toThrow('from -1,000 to 1,000')
    expect(() => ItemBank.fromRasch(['a'], [value * 2], 0, 2)).toThrow('from -1,000 to 1,000')
  })

  test('a negative discrimination, with the likely mistake', () => {
    expect(() => ItemBank.fromDifficulty(['ball', 'dog'], [1, -1.2], [0, 0])).toThrow(
      'The discrimination at index 1 is negative. The answers may be coded the wrong way round.',
    )
  })

  test('an ability that is not finite', () => {
    for (const ability of [NaN, Infinity]) {
      expect(() => bank.information(ability)).toThrow('The ability must be a finite number.')
      expect(() => bank.items[0]?.probability(ability)).toThrow(RangeError)
      expect(() => bank.items[0]?.information(ability)).toThrow(RangeError)
    }
  })

  test.each([
    ['an item that it lacks', ['cat'], [1], 'The item at index 0 is not in the bank.'],
    ['another case of a name', ['dog', 'Dog'], [1, 1], 'The item at index 1 is not in the bank.'],
    ['an item that comes twice', ['dog', 'dog'], [1, 1], 'The item at index 1 comes twice.'],
    ['an answer of 2', ['dog'], [2], 'The answer at index 0 must be 1 for a yes or 0 for a no.'],
    ['a missing answer', ['dog'], [NaN], 'The answer at index 0 must be 1 for a yes or 0 for a no.'],
    ['more answers than items', ['dog'], [1, 0], 'There must be as many answers as items.'],
  ])('%s', (_, items, answers, message) => {
    expect(() => bank.scorePerson(items, answers)).toThrow(new RangeError(message))
  })

  test('a method that it does not know', () => {
    // @ts-expect-error The types refuse this method too.
    expect(() => bank.scorePerson(['dog'], [1], 'Mean')).toThrow('The method is not known.')
  })
})

test('the order of the answers does not change the default score', () => {
  const score = bank.scorePerson(['milk', 'ball'], [0, 1])
  const other = bank.scorePerson(['ball', 'milk'], [1, 0])
  expectNear(score.value, other.value, 1e-15)
  expect(score).toMatchObject({ method: 'PosteriorMean', answerCount: 2, hasValue: true })
})

describe('an interval', () => {
  test.each([1e-12, 0.01, 0.3, 0.5, 0.68, 0.9, 0.95, 0.9544, 0.9546, 0.99, 0.999999, 1 - 2 ** -53])(
    'at a level of %d comes from the normal distribution',
    (level) => {
      const score = bank.scorePerson(['dog'], [1])
      const { lower, upper } = score.getInterval(level)
      const width = score.standardError * new NormalDistribution().getInterval(level).upper
      expectNear((upper - lower) / 2 / width, 1, level < 1e-6 ? 1e-3 : 1e-13)
      expectNear((upper + lower) / 2, score.value, 1e-15)
    },
  )

  test('has a level of 0.95 if you give none', () => {
    const score = bank.scorePerson(['dog'], [1])
    expect(score.getInterval()).toEqual(score.getInterval(0.95))
  })

  test.each([0, 1, -0.1, 1.1, NaN])('refuses a level of %d', (level) => {
    expect(() => bank.scorePerson(['dog'], [1]).getInterval(level)).toThrow(RangeError)
  })
})

describe('a prior', () => {
  test('that mixes curves has their mean and spread', () => {
    // The variance is the average of the variances, 0.4, plus the variance of the means, 0.75.
    const prior = AbilityPrior.mixture([1, 3], [-1, 1], [Math.sqrt(0.7), Math.sqrt(0.3)])
    expectNear(prior.mean, 0.5, 1e-15)
    expectNear(prior.standardDeviation, Math.sqrt(1.15), 1e-15)
  })

  test('does not depend on the size of the weights', () => {
    expectNear(AbilityPrior.mixture([1e-300, 3e-300], [-1, 1], [1, 1]).mean, 0.5, 1e-15)
    expectNear(AbilityPrior.mixture([5e307, 1.5e308], [-1, 1], [1, 1]).mean, 0.5, 1e-15)
  })

  test('that is a normal curve keeps its values', () => {
    expect(AbilityPrior.normal(0.25, 1.5)).toMatchObject({ mean: 0.25, standardDeviation: 1.5 })
    expect(AbilityPrior.standardNormal).toMatchObject({ mean: 0, standardDeviation: 1 })
  })

  test.each([1000.1, -1000.1, NaN])('refuses a mean of %d', (mean) => {
    expect(() => AbilityPrior.normal(mean, 1)).toThrow('The mean must be from -1,000 to 1,000.')
    expect(() => AbilityPrior.mixture([1, 1], [0, mean], [1, 1])).toThrow('The mean at index 1')
  })

  test.each([0, 0.0099, 10.1, -1, NaN])('refuses a standard deviation of %d', (deviation) => {
    expect(() => AbilityPrior.normal(0, deviation)).toThrow('The standard deviation must be from 0.01 to 10.')
    expect(() => AbilityPrior.mixture([1, 1], [0, 0], [1, deviation])).toThrow('The standard deviation at index 1')
  })

  test.each([0, -1, NaN, Infinity])('refuses a weight of %d', (weight) => {
    expect(() => AbilityPrior.mixture([1, weight], [0, 0], [1, 1])).toThrow('The weight at index 1')
  })

  test('refuses lists that do not fit together', () => {
    expect(() => AbilityPrior.mixture([], [], [])).toThrow('at least one curve')
    expect(() => AbilityPrior.mixture([1, 1], [0], [1, 1])).toThrow('as many means')
    expect(() => AbilityPrior.mixture([1, 1], [0, 0], [1])).toThrow('as many standard deviations')
  })
})
