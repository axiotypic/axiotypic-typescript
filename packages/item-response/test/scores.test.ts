// Checks scores for uneven and extreme tests, where the answer is known or a fine grid can find it.
import { describe, expect, test } from 'vitest'
import { AbilityPrior, ItemBank, type ScoreMethod } from '../src/index.ts'
import { BentNormal } from '../src/bent-normal.ts'
import { makeBentPrior } from './saved-banks.ts'
import { createRandom, expectNear, METHODS, nameItems } from './support.ts'

const standardBank = ItemBank.fromDifficulty(['ball', 'dog', 'milk'], [0.7, 1.3, 2.9], [-1.7, 0.3, 2.1])

/** Gets the logarithm of the chance of some answers, straight from its definition. */
function getLogLikelihood(bank: ItemBank, answers: readonly number[], ability: number): number {
  return bank.items.reduce((sum, { discrimination, difficulty }, i) => {
    const logOdds = discrimination * (ability - difficulty)
    return sum - Math.log1p(Math.exp(answers[i] === 1 ? -logOdds : logOdds))
  }, 0)
}

describe('the highest point', () => {
  test('is at least as high as any on a fine grid', () => {
    const random = createRandom(20261230)
    for (let trial = 0; trial < 60; trial++) {
      const items = nameItems(1 + Math.floor(8 * random()))
      const answers = items.map(() => Math.round(random()))
      const curves = Array.from({ length: 1 + Math.floor(3 * random()) }, () => ({
        weight: 0.1 + random(),
        mean: -3 + 6 * random(),
        deviation: 0.2 + random(),
      }))
      const bank = ItemBank.fromDifficulty(
        items,
        items.map(() => Math.exp(-1.5 + 3 * random())),
        items.map(() => -6 + 12 * random()),
      ).withPrior(
        AbilityPrior.mixture(
          curves.map(({ weight }) => weight),
          curves.map(({ mean }) => mean),
          curves.map(({ deviation }) => deviation),
        ),
      )
      const getLogPrior = (ability: number): number =>
        Math.log(
          curves.reduce(
            (sum, { weight, mean, deviation }) =>
              sum + (weight / deviation) * Math.exp(-(((ability - mean) / deviation) ** 2) / 2),
            0,
          ),
        )
      const heights: Partial<Record<ScoreMethod, (ability: number) => number>> = {
        PosteriorMode: (ability) => getLogLikelihood(bank, answers, ability) + getLogPrior(ability),
        WeightedLikelihood: (ability) =>
          getLogLikelihood(bank, answers, ability) + Math.log(bank.information(ability)) / 2,
        ...(new Set(answers).size === 2
          ? { MaximumLikelihood: (ability: number) => getLogLikelihood(bank, answers, ability) }
          : {}),
      }
      for (const method of METHODS) {
        const getHeight = heights[method]
        if (getHeight === undefined) continue
        const score = bank.scorePerson(items, answers, method).value
        const grid = Array.from({ length: 4001 }, (_, i) => getHeight((i - 2000) / 50))
        expect(getHeight(score), `${method} in trial ${trial}`).toBeGreaterThanOrEqual(Math.max(...grid) - 1e-9)
      }
    }
  })

  test('is the higher of two peaks that are close together', () => {
    // The lower peak is at 1.13. Between it and the higher one, the posterior dips and rises within one step.
    const bank = ItemBank.fromDifficulty(['a', 'b'], [0.01, 0.01], [0, 0]).withPrior(
      AbilityPrior.mixture([1, 4.41], [0, 2.5], [1, 2]),
    )
    expectNear(bank.scorePerson(['a', 'b'], [1, 0], 'PosteriorMode').value, 1.95574, 1e-4)
  })

  test.each([
    {
      logWeights: [1.5208357737962324, 1.7910539534832601, 1.5563095666264695],
      means: [-2.07251611844288, 1.398387667210022, -1.2667255074562158],
      deviations: [0.3276177710621604, 0.21270175868234517, 0.2582642007429662],
      highest: 1,
    },
    { logWeights: [0, 0], means: [-5, 4], deviations: [0.3, 0.2], highest: 1 },
    { logWeights: [0, 0], means: [-4, 5], deviations: [0.21, 0.37], highest: 0 },
  ])('can be at the end of a step, for means of $means', ({ logWeights, means, deviations, highest }) => {
    // Without answers the walk starts at the peak of each curve. The slope one step away then equals its limit exactly.
    const bank = standardBank.withPrior(AbilityPrior.mixture(logWeights.map(Math.exp), means, deviations))
    expectNear(bank.scorePerson([], [], 'PosteriorMode').value, means[highest], 1e-9)
  })
})

/** Compares a score with the highest point of a grid from another program. */
function expectHighest(score: number, expected: number): void {
  expectNear(score, expected, 1e-4)
}

describe('a highest point that is easy to miss', () => {
  test('can be where two lower curves of the prior add up', () => {
    const prior = AbilityPrior.mixture([0.94, 0.29, 0.77], [2.62, -2.85, -1.73], [1.69, 0.95, 1.63])
    expectHighest(standardBank.withPrior(prior).scorePerson([], [], 'PosteriorMode').value, -2.4411)
  })

  test('can be near the hard item if someone says yes to everything', () => {
    const bank = ItemBank.fromDifficulty(['easy', 'hard'], [2.9, 0.33], [-3.6, 3.3])
    expectHighest(bank.scorePerson(['easy', 'hard'], [1, 1], 'WeightedLikelihood').value, 6.6291)
  })

  test('can be barely higher than another one', () => {
    // Each item gives a peak. The steeper item has the higher one, by 0.0005 in the logarithm.
    for (const [slope, expected] of [
      [0.9995, -6.8933],
      [1.0005, -1.1061],
    ] as const) {
      const bank = ItemBank.fromDifficulty(['a', 'b'], [1, slope], [-8, 0])
      expectHighest(bank.scorePerson(['a', 'b'], [1, 0], 'WeightedLikelihood').value, expected)
    }
  })

  test('can be on the other side of a dip in a shape', () => {
    expectHighest(standardBank.withPrior(makeBentPrior(0.03, 1.5)).scorePerson([], [], 'PosteriorMode').value, 0.7293)
    const bank = ItemBank.fromDifficulty(['a', 'b', 'c'], [0.3, 3, 10], [1, -10, 1]).withPrior(makeBentPrior(10, 1))
    expectHighest(bank.scorePerson(['a', 'b', 'c'], [1, 0, 0], 'PosteriorMode').value, -1.7326)
  })
})

test('the posterior mean has every digit for a steep item and a wide prior', () => {
  const bank = ItemBank.fromDifficulty(['a'], [100], [3]).withPrior(AbilityPrior.normal(0, 10))
  let total = 0
  let first = 0
  for (let i = -400_000; i <= 400_000; i++) {
    const ability = i / 4000
    const density = Math.exp(getLogLikelihood(bank, [1], ability) - (ability / 10) ** 2 / 2)
    total += density
    first += density * ability
  }
  expectNear(bank.scorePerson(['a'], [1]).value, first / total, 1e-11)
})

test('a person can have more answers than one product has room for', () => {
  // At the difficulty each answer has a chance of a half, and that to the power of 1,100 is too small for a number.
  const items = nameItems(1100)
  const bank = ItemBank.fromDifficulty(
    items,
    items.map(() => 1),
    items.map(() => 0),
  )
  const answers = items.map((_, i) => i % 2)
  const score = bank.scorePerson(items, answers)
  expectNear(score.value, 0, 1e-12)
  expectNear(bank.scorePerson(items, answers, 'PosteriorMode').standardError, 1 / Math.sqrt(1 + 1100 / 4), 1e-12)
  expectNear(score.standardError, 1 / Math.sqrt(1 + 1100 / 4), 1e-3)
})

describe('a prior with an estimated shape', () => {
  test('gives the scores that a fine grid does', () => {
    const random = createRandom(20261231)
    for (let trial = 0; trial < 30; trial++) {
      const items = nameItems(1 + Math.floor(8 * random()))
      const answers = items.map(() => Math.round(random()))
      const [tilt, split] = [-10 + 20 * random(), -10 + 16 * random()]
      const shape = new BentNormal(tilt, split)
      const bank = ItemBank.fromDifficulty(
        items,
        items.map(() => Math.exp(-1.5 + 3 * random())),
        items.map(() => -4 + 8 * random()),
      ).withPrior(makeBentPrior(tilt, split))

      const getHeight = (ability: number): number => {
        const z = shape.mean + shape.standardDeviation * ability
        return (
          getLogLikelihood(bank, answers, ability) -
          (z * z) / 2 +
          tilt * Math.tanh(z) +
          split * (Math.abs(z) + Math.log1p(Math.exp(-2 * Math.abs(z))))
        )
      }
      // The curve can have a second hump 12 standard deviations away.
      const abilities = Array.from({ length: 6001 }, (_, i) => (i - 3000) / 100)
      const heights = abilities.map(getHeight)
      const highest = Math.max(...heights)
      const densities = heights.map((height) => Math.exp(height - highest))
      const average = (getValue: (ability: number) => number): number =>
        abilities.reduce((sum, ability, i) => sum + getValue(ability) * (densities[i] ?? NaN), 0) /
        densities.reduce((a, b) => a + b)
      const mean = average((ability) => ability)

      const score = bank.scorePerson(items, answers)
      expectNear(score.value, mean, 1e-9)
      expectNear(score.standardError, Math.sqrt(average((ability) => (ability - mean) ** 2)), 1e-9)

      const mode = bank.scorePerson(items, answers, 'PosteriorMode')
      expect(getHeight(mode.value), `the mode in trial ${trial}`).toBeGreaterThanOrEqual(highest - 1e-10)
      const width = 1e-4
      const curvature =
        (getHeight(mode.value + width) - 2 * getHeight(mode.value) + getHeight(mode.value - width)) / width ** 2
      expectNear(mode.standardError * Math.sqrt(-curvature), 1, 1e-4)
    }
  })

  test('gives the scores of the normal curve if nothing bends it', () => {
    const bent = standardBank.withPrior(makeBentPrior(0, 0))
    for (const method of METHODS) {
      const [expected, actual] = [standardBank, bent].map((bank) => bank.scorePerson(['ball', 'dog'], [1, 0], method))
      expectNear(actual?.value, expected?.value, 1e-12)
      expectNear(actual?.standardError, expected?.standardError, 1e-12)
    }
  })

  test('has a mean of 0 and a standard deviation of 1, which a person without answers gets', () => {
    const prior = makeBentPrior(-3, 5)
    const score = standardBank.withPrior(prior).scorePerson([], [])
    expectNear(score.value, 0, 1e-12)
    expectNear(score.standardError, 1, 1e-12)
  })
})

describe('a person without answers', () => {
  const bank = standardBank.withPrior(AbilityPrior.mixture([1, 3], [-1, 1], [0.5, 0.5]))

  test('gets the mean and the standard deviation of the prior', () => {
    const score = bank.scorePerson([], [])
    expect(score).toMatchObject({ answerCount: 0, hasValue: true })
    expectNear(score.value, 0.5, 1e-15)
    // The variance is 0.25 within the curves and 0.75 between them.
    expectNear(score.standardError, 1, 1e-15)
  })

  test('gets the highest point of the prior', () => {
    const { value } = bank.scorePerson([], [], 'PosteriorMode')
    expect(value).toBeGreaterThan(0.99)
    expect(value).toBeLessThan(1)
    const normal = bank.withPrior(AbilityPrior.normal(0.3, 0.7)).scorePerson([], [], 'PosteriorMode')
    expect(normal.value).toBe(0.3)
    expectNear(normal.standardError, 0.7, 1e-15)
  })

  test.each(['WeightedLikelihood', 'MaximumLikelihood'] as const)('has no finite score with %s', (method) => {
    const score = bank.scorePerson([], [], method)
    expect(score).toMatchObject({ value: NaN, standardError: NaN, answerCount: 0, hasValue: false })
    expect(score.getInterval()).toEqual({ lower: NaN, upper: NaN })
  })
})

describe('items with a known score', () => {
  test('have the same score for the same total if they are equally steep', () => {
    // At the highest point the chances of a yes add up to the number of yes answers, whichever items those were.
    const items = ['a', 'b', 'c', 'd']
    for (const [slope, difficulty] of [
      [50, [-3, -2, 2, 4]],
      [0.7, [-300, -200, 200, 400]],
      [1.3, [-1, 0.5, 0.6, 2]],
    ] as const) {
      const bank = ItemBank.fromDifficulty(
        items,
        items.map(() => slope),
        difficulty,
      )
      const patterns = Array.from({ length: 16 }, (_, pattern) => items.map((_item, i) => (pattern >> i) & 1))
      for (const total of [1, 2, 3]) {
        const scores = patterns
          .filter((answers) => answers.reduce((a, b) => a + b) === total)
          .map((answers) => bank.scorePerson(items, answers, 'MaximumLikelihood'))
        for (const { value, standardError } of scores) {
          expectNear(value, scores[0]?.value, 1e-9)
          expectNear(standardError / (scores[0]?.standardError ?? NaN), 1, 1e-6)
        }
      }
    }
  })

  test('are equal', () => {
    // The most likely chance of a yes is the share of yes answers. For three of three, the weighted likelihood is
    // highest where the chance is (3 + ½) / (3 + 1).
    const bank = ItemBank.fromDifficulty(['a', 'b', 'c'], [2, 2, 2], [0.5, 0.5, 0.5])
    const getValue = (answers: readonly number[], method: ScoreMethod): number =>
      bank.scorePerson(['a', 'b', 'c'], answers, method).value
    expectNear(getValue([1, 0, 1], 'MaximumLikelihood'), 0.5 + Math.log(2) / 2, 1e-11)
    expectNear(getValue([1, 1, 1], 'WeightedLikelihood'), 0.5 + Math.log(7) / 2, 1e-11)
  })

  test('are steep and far apart', () => {
    // Two yes answers of four put the score between the second and the third item. The information is 2 · 50² ·
    // exp(-100).
    const bank = ItemBank.fromDifficulty(['a', 'b', 'c', 'd'], [50, 50, 50, 50], [-3, -2, 2, 4])
    const score = bank.scorePerson(['a', 'b', 'c', 'd'], [0, 0, 1, 1], 'MaximumLikelihood')
    expectNear(score.value, 0, 1e-11)
    expectNear(Math.log(score.standardError), (100 - Math.log(5000)) / 2, 1e-9)
  })

  test('are so far apart that the slope of the likelihood is too small for a number', () => {
    // The slopes exp(-(x + 900)) and 2 exp(-2 (1000 - x)) are equal at the highest point.
    const bank = ItemBank.fromDifficulty(['low', 'high'], [1, 2], [-900, 1000])
    const score = bank.scorePerson(['low', 'high'], [1, 0], 'MaximumLikelihood')
    const expected = (1100 - Math.log(2)) / 3
    expectNear(score.value, expected, 1e-9)
    expectNear(Math.log(score.standardError), (expected + 900 - Math.log(3)) / 2, 1e-9)
  })

  test('have an error that is too large for a number', () => {
    const bank = ItemBank.fromDifficulty(['low', 'high'], [10, 10], [-900, 1000])
    const score = bank.scorePerson(['low', 'high'], [1, 0], 'MaximumLikelihood')
    expectNear(score.value, 50, 1e-9)
    expect(score).toMatchObject({ standardError: Infinity, hasValue: true })
    expect(score.getInterval()).toEqual({ lower: -Infinity, upper: Infinity })
  })
})

test.each(['PosteriorMean', 'PosteriorMode'] as const)(
  'answers can outweigh a weight that is too small for a number, with %s',
  (method) => {
    // The second weight is exp(-921) of the first, and the answer is exp(-1000) as likely under the first curve.
    const bank = ItemBank.fromDifficulty(['a'], [100], [0]).withPrior(
      AbilityPrior.mixture([1e200, 1e-200], [-10, 1], [0.01, 0.01]),
    )
    const score = bank.scorePerson(['a'], [1], method)
    expectNear(score.value, 1, 1e-6)
    expectNear(score.standardError, 0.01, 1e-6)
  },
)

test('a posterior that is flat at the top has an infinite or a very large error at its mode', () => {
  // Two equal curves whose means are two standard deviations apart merge into one.
  const bank = standardBank.withPrior(AbilityPrior.mixture([1, 1], [-1, 1], [1, 1]))
  const score = bank.scorePerson([], [], 'PosteriorMode')
  expectNear(score.value, 0, 1e-4)
  expect(score.standardError).toBeGreaterThan(1e3)
})

test.each([
  [0.001, 0.01],
  [0.001, 10],
  [100, 0.01],
  [100, 10],
])('scores are finite at the limits, with a discrimination of %d and a deviation of %d', (slope, deviation) => {
  const items = ['low', 'middle', 'high']
  const bank = ItemBank.fromDifficulty(items, [slope, slope, slope], [-1000, 0, 1000]).withPrior(
    AbilityPrior.mixture([1, 1], [-1000, 1000], [deviation, deviation]),
  )
  for (const answers of [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 1],
  ]) {
    for (const method of METHODS) {
      if (method === 'MaximumLikelihood' && new Set(answers).size === 1) continue
      const score = bank.scorePerson(items, answers, method)
      expect(Number.isFinite(score.value), `${method} for ${answers.join()}`).toBe(true)
      expect(score.standardError).toBeGreaterThan(0)
    }
  }
})
