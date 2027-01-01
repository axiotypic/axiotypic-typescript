// Checks scores against the plan of the .NET library, mpmath, the R package catR and SciPy. None of them uses its code.
// The tolerances are those of the .NET tests.
import { describe, expect, test } from 'vitest'
import catR from '../../../test-data/axiotypic-dotnet/catr.json' with { type: 'json' }
import references from '../../../test-data/axiotypic-dotnet/scores.json' with { type: 'json' }
import shapes from '../../../test-data/axiotypic-dotnet/shape.json' with { type: 'json' }
import { AbilityPrior, type AbilityScore, ItemBank, type ScoreMethod } from '../src/index.ts'
import { makeBentPrior } from './saved-banks.ts'
import { expectNear, METHODS, nameItems } from './support.ts'

const PLAN_TOLERANCE = 1e-7
const SCORES_TOLERANCE = 1e-9
const CATR_TOLERANCE = 1e-8
const SHAPE_TOLERANCE = 1e-7

type Expected = Readonly<Record<string, unknown>>

/** Gets the field that the reference files have for a method. */
function getExpected(scores: Expected, method: ScoreMethod): readonly number[] | undefined {
  return scores[method.charAt(0).toLowerCase() + method.slice(1)] as readonly number[] | undefined
}

function expectScore(score: AbilityScore, expected: readonly number[], tolerance: number): void {
  expectNear(score.value, expected[0], tolerance)
  expectNear(score.standardError, expected[1], tolerance)
}

describe('the plan of the .NET library', () => {
  const items = ['first', 'second', 'third', 'fourth']
  const answers = [1, 1, 0, 0]
  const twoParameter = ItemBank.fromDifficulty(
    items,
    [1.1272401, 1.43811229, 1.80261498, 1.1200827],
    [-0.98524221, -0.2900615, 0.35011921, 0.93254584],
  )
  const rasch = ItemBank.fromDifficulty(
    items,
    items.map(() => 1.34455639),
    [-0.88328557, -0.30179478, 0.40588634, 0.83256565],
  )

  test('has this score for the two-parameter model', () => {
    expectScore(twoParameter.scorePerson(items, answers), [-0.03998884, 0.63488196], PLAN_TOLERANCE)
    expectNear(twoParameter.information(0), 1.71009733, PLAN_TOLERANCE)
  })

  test('has this score for the Rasch model', () => {
    expectScore(rasch.scorePerson(items, answers), [0.00968669, 0.64999157], PLAN_TOLERANCE)
    expectNear(rasch.information(0), 1.51293089, PLAN_TOLERANCE)
  })

  test('has this score for a mix of two groups', () => {
    const bank = twoParameter.withPrior(AbilityPrior.mixture([1, 1], [-0.8, 0.8], [0.6, 0.6]))
    expectScore(bank.scorePerson(items, answers), [-0.05055651, 0.71010622], PLAN_TOLERANCE)
  })

  test('has this difficulty for an item of a Rasch list', () => {
    const bank = ItemBank.fromRasch(['first'], [-1.18762725], 0, 1.34455639)
    expectNear(bank.items[0]?.difficulty, -0.88328557, PLAN_TOLERANCE)
  })
})

describe.each(references.cases)('the case $name', ({ name, discrimination, difficulty, answers, prior, scores }) => {
  const items = nameItems(discrimination.length)
  const bank = ItemBank.fromDifficulty(items, discrimination, difficulty).withPrior(
    AbilityPrior.mixture(
      prior.map(([weight = NaN]) => weight),
      prior.map(([, mean = NaN]) => mean),
      prior.map(([, , deviation = NaN]) => deviation),
    ),
  )
  const ofCatR = catR.cases.find((entry) => entry.name === name)

  test.each(METHODS)('matches with %s', (method) => {
    const score = bank.scorePerson(items, answers, method)
    expect(score).toMatchObject({ method, answerCount: answers.length })
    const expected = getExpected(scores, method)
    if (expected === undefined) {
      // Only maximum likelihood can have no finite score, and only if every answer is the same.
      expect([method, new Set(answers).size]).toEqual(['MaximumLikelihood', 1])
      expect(score).toMatchObject({ value: NaN, standardError: NaN, hasValue: false })
      return
    }
    expect(score.hasValue).toBe(true)
    expectScore(score, expected, SCORES_TOLERANCE)
    const other = ofCatR && getExpected(ofCatR, method)
    if (other !== undefined) expectScore(score, other, CATR_TOLERANCE)
  })
})

test('the references cover each kind of case', () => {
  expect(references.cases).toHaveLength(14)
  expect(catR.cases).toHaveLength(6)
  expect(references.cases.filter(({ scores }) => !('maximumLikelihood' in scores))).not.toHaveLength(0)
})

describe.each([
  ['Rasch', shapes.rasch],
  ['two-parameter', shapes.twoParameter],
])('a %s fit with an estimated shape', (_, { discrimination, difficulty, bends, scores, scoreErrors }) => {
  test('gives the same scores', () => {
    const items = nameItems(discrimination.length)
    const bank = ItemBank.fromDifficulty(items, discrimination, difficulty).withPrior(
      makeBentPrior(bends[0] ?? NaN, bends[1] ?? NaN),
    )
    expect(scores).toHaveLength(12)
    for (const [person, value] of scores.entries()) {
      const answers = Array.from(shapes.answers[person] ?? '', Number)
      expectScore(bank.scorePerson(items, answers), [value, scoreErrors[person] ?? NaN], SHAPE_TOLERANCE)
    }
  })
})

describe('the average errors over every pattern of 15 answers', () => {
  const { test: items, averages } = references
  const names = nameItems(items.discrimination.length)
  const bank = ItemBank.fromDifficulty(names, items.discrimination, items.difficulty)
  const chances = bank.items.map((item) => item.probability(averages.ability))

  test.each(METHODS)('match with %s', { timeout: 60_000 }, (method) => {
    let total = 0
    let without = 0
    let first = 0
    let second = 0
    for (let pattern = 0; pattern < 2 ** names.length; pattern++) {
      const answers = names.map((_, i) => (pattern >> i) & 1)
      const weight = answers.reduce((product, answer, i) => {
        const chance = chances[i] ?? NaN
        return product * (answer === 1 ? chance : 1 - chance)
      }, 1)
      const score = bank.scorePerson(names, answers, method)
      if (!score.hasValue) {
        without += weight
        continue
      }
      const error = score.value - averages.ability
      total += weight
      first += weight * error
      second += weight * error * error
    }
    const expected = {
      PosteriorMean: averages.posteriorMean,
      PosteriorMode: averages.posteriorMode,
      WeightedLikelihood: averages.weightedLikelihood,
      MaximumLikelihood: averages.maximumLikelihood,
    }[method]
    expectNear(first / total, expected.averageError, SCORES_TOLERANCE)
    expectNear(Math.sqrt(second / total), expected.typicalError, SCORES_TOLERANCE)
    expectNear(without, method === 'MaximumLikelihood' ? averages.withoutFiniteScore : 0, SCORES_TOLERANCE)
  })
})
