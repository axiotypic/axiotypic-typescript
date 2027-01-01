import { AbilityPrior, type Curve, DEVIATION_LIMITS, isDeviation, isMean, MEAN_LIMITS } from './ability-prior.ts'
import { BentNormal } from './bent-normal.ts'
import { DIFFICULTY_LIMITS, DISCRIMINATION_LIMITS, isDifficulty, isDiscrimination, ItemBank } from './item-bank.ts'
import { ItemBankFormatError, type SavedField } from './saved-field.ts'
import { readSavedFile, type SavedFormat } from './saved-file.ts'

export { ItemBankFormatError }

const FORMAT: SavedFormat = { name: 'axiotypic.item-bank', version: 1, arrayCount: 2 }

// How far a number may be from another way to work it out. Rounding stays far below this.
const ROUNDING = 1e-9

/**
 * Reads an item bank from the bytes of a file that `ItemBank.Save` in .NET wrote, with its prior.
 *
 * @throws ItemBankFormatError - The file is damaged, or it isn't version 1 of an item bank. The message says what is
 * wrong and where, without the data.
 */
export function readItemBank(bytes: Uint8Array): ItemBank {
  const file = readSavedFile(bytes, FORMAT)
  const { content } = file
  content.allow('format', 'version', 'model', 'items', 'discrimination', 'difficulty', 'prior')
  const model = content.get('model')
  if (model.getText() !== 'twoParameterLogistic') throw model.unknown('UnknownType', 'model')

  const names = readNames(content.get('items'))
  const readNumbers = (name: string, isValid: (value: number) => boolean, limits: string): readonly number[] => {
    const reference = content.get(name)
    const numbers = file.getNumbers(reference, names.length)
    if (!numbers.every(isValid)) throw reference.invalid(`numbers ${limits}`)
    return numbers
  }
  const discrimination = readNumbers('discrimination', isDiscrimination, DISCRIMINATION_LIMITS)
  const difficulty = readNumbers('difficulty', isDifficulty, DIFFICULTY_LIMITS)
  return ItemBank.fromDifficulty(names, discrimination, difficulty).withPrior(readPrior(content.get('prior')))
}

function readNames(field: SavedField): readonly string[] {
  const names = new Set<string>()
  for (const item of field.getItems()) {
    const name = item.getText()
    if (name === '') throw item.invalid('a name')
    if (names.has(name)) throw new ItemBankFormatError('RepeatedKey. Two items have the same name.')
    names.add(name)
  }
  if (names.size === 0) throw field.invalid('at least one item')
  return [...names]
}

function readPrior(field: SavedField): AbilityPrior {
  const kind = field.get('kind')
  switch (kind.getText()) {
    case 'normal': {
      field.allow('kind', 'mean', 'standardDeviation')
      const { mean, standardDeviation } = readCurve(field)
      return AbilityPrior.normal(mean, standardDeviation)
    }
    case 'mixture':
      field.allow('kind', 'curves')
      return readMixture(field.get('curves'))
    case 'bentNormal':
      field.allow('kind', 'tilt', 'split', 'center', 'scale')
      return readBentNormal(field)
    default:
      throw kind.unknown('UnknownType', 'kind of prior')
  }
}

function readCurve(field: SavedField): Pick<Curve, 'mean' | 'standardDeviation'> {
  return {
    mean: field.get('mean').getNumber(`a mean ${MEAN_LIMITS}`, isMean),
    standardDeviation: field
      .get('standardDeviation')
      .getNumber(`a standard deviation ${DEVIATION_LIMITS}`, isDeviation),
  }
}

function readMixture(field: SavedField): AbilityPrior {
  const curves = field.getItems().map((item): Curve => {
    item.allow('weight', 'logWeight', 'mean', 'standardDeviation')
    const weight = item.get('weight').getNumber('a number from 0 to 1', (value) => value >= 0 && value <= 1)
    const logWeight = item
      .get('logWeight')
      .getNumber('the natural logarithm of the weight', (value) => isLogarithm(value, weight))
    const { mean, standardDeviation } = readCurve(item)
    return { weight, logWeight, mean, standardDeviation }
  })
  if (curves.length < 2) throw field.invalid('at least two curves')
  if (
    !areClose(
      curves.reduce((total, { weight }) => total + weight, 0),
      1,
    )
  ) {
    throw field.invalid('weights that add up to 1')
  }
  return AbilityPrior.fromCurves(curves)
}

/**
 * Checks that a number is the natural logarithm of a weight. A score uses only the logarithm, so the difference must be
 * small beside the weight, however small that is. The smallest weights have few digits, so there it can also be a few
 * units.
 */
function isLogarithm(log: number, weight: number): boolean {
  return Math.abs(Math.exp(log) - weight) <= ROUNDING * weight + 4 * Number.MIN_VALUE
}

function readBentNormal(field: SavedField): AbilityPrior {
  const [tilt, split] = [field.get('tilt').getNumber(), field.get('split').getNumber()]
  // The split sets how many steps it takes to add up the curve, so this check comes first.
  if (!(Math.abs(tilt) <= 10 && split >= -10 && split <= 6)) {
    throw field.invalid('a tilt from -10 to 10 and a split from -10 to 6')
  }
  const shape = new BentNormal(tilt, split)
  const [center, scale] = [field.get('center').getNumber(), field.get('scale').getNumber()]
  if (!areClose(center, -shape.mean / shape.standardDeviation) || !areClose(scale, 1 / shape.standardDeviation)) {
    throw field.invalid('the center and scale that give a mean of 0 and a standard deviation of 1')
  }
  return AbilityPrior.fromShape(shape, center, scale)
}

function areClose(first: number, second: number): boolean {
  return Math.abs(first - second) <= ROUNDING
}
