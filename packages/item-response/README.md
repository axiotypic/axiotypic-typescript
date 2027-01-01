# @axiotypic/item-response

Turns a person's answers to a test, a questionnaire or a checklist into a score with an error. You give the values of
the items, such as those of a published list. This package doesn't estimate them. The scores are those of
[Axiotypic.Statistics.ItemResponse](https://github.com/axiotypic/axiotypic-dotnet), the .NET library. The package has no
dependencies.

An **item** is one question, task or word. Two numbers describe it:

- **Difficulty** is the ability at which a person has an even chance of a yes, or of a correct answer.
- **Discrimination** says how quickly that chance changes with ability.

Ability is on a scale where the population has a mean of 0 and a standard deviation of 1. To compare people who
answered different items, use item values on the same scale and the same scoring method.

## Score some answers

Zoe was asked three of these eight words:

```ts
import { ItemBank } from '@axiotypic/item-response'

const words = ['ball', 'dog', 'milk', 'car', 'jump', 'tree', 'think', 'because']
const discrimination = [1.2, 1.5, 1.8, 2.0, 1.6, 1.4, 1.9, 1.3]
const difficulty = [-1.6, -1.2, -0.7, -0.3, 0.2, 0.6, 1.1, 1.7]
const bank = ItemBank.fromDifficulty(words, discrimination, difficulty)

const zoe = bank.scorePerson(['milk', 'jump', 'think'], [1, 1, 0])
zoe.value // 0.44
zoe.standardError // 0.64
zoe.getInterval() // From -0.81 to 1.69, at 95%
```

An answer is 1 for a yes and 0 for a no. Leave out an item that the person wasn't asked. The names must match exactly,
with the same upper and lower case.

## Match the form of your list

Published lists write the same model in several ways. The wrong choice gives scores that look plausible and are wrong,
so read how the source defines its numbers.

| The list says that the log odds of a yes are | Use |
| --- | --- |
| `discrimination (ability - difficulty)` | `ItemBank.fromDifficulty` |
| `slope ability + intercept` | `ItemBank.fromIntercept` |
| `1.702 discrimination (ability - difficulty)`, or it uses a normal curve | `ItemBank.fromNormalMetric` |
| `ability - difficulty`, as in a Rasch model | `ItemBank.fromRasch` |

If the factor is 1.7 and not 1.702, multiply each discrimination by 1.7 yourself and call `fromDifficulty`.

A Rasch list has its own spread of ability, so `fromRasch` also needs the mean and the standard deviation of ability in
the population. Find them in the source of the list. A guess changes every score.

```ts
const rasch = ItemBank.fromRasch(['ball', 'dog'], [-2.1, 0.4], 0.5, 1.3)
rasch.items[0] // A discrimination of 1.3 and a difficulty of -2
```

## Choose a score

The third argument of `scorePerson` is the method. These errors are for people with an ability of 2, far above the
average, on an invented test of 15 items:

| Method | What it is | Average error | Typical error |
| --- | --- | --- | --- |
| `'PosteriorMean'`, the default | The mean of what the prior and the answers say together | −0.46 | 0.60 |
| `'PosteriorMode'` | The most likely ability from the prior and the answers | −0.50 | 0.62 |
| `'WeightedLikelihood'` | The most likely ability from the answers, corrected for bias | −0.01 | 0.65 |
| `'MaximumLikelihood'` | The most likely ability from the answers | 0.03 | 0.60 |

The average error shows a pull in one direction. The typical error is the square root of the mean squared error. The
tests add up all 32,768 patterns of answers. Other tests give other numbers.

- **The first two pull people toward the average** when the prior is a single normal curve. This can make differences
  between groups look too small.
- **Maximum likelihood can have no score.** This happens if someone says yes to everything, or no to everything. The
  last row leaves out those two patterns, which together have a probability of about 7% in this example.

| Answers | `'PosteriorMean'` | `'PosteriorMode'` | `'WeightedLikelihood'` | `'MaximumLikelihood'` |
| --- | --- | --- | --- | --- |
| None | The mean and the standard deviation of the prior | The highest point of the prior | No score | No score |
| All the same | A score | A score | A score | No score |

Without a score, `hasValue` is `false`, and `value`, `standardError` and both ends of the interval are `NaN`.

## Know what the error leaves out

- **The error treats the values of the items as exact.** Values that came from a few hundred people are uncertain, and
  the true error is then larger.
- **The interval is approximate.** It is a normal curve around the score. For people far from the average, it holds the
  true ability less often than its level says. It can also fail if the prior mixes groups that lie far apart and the
  items can't tell them apart.
- **The error can't tell a skipped item from one that wasn't asked.** If people skip what they find hard, leaving out
  those items makes them look more able.
- **The model itself can be wrong.** It has no guessing and no answers with more than two grades. It also assumes that
  one ability explains all the answers.

## Use the spread of one group

A bank starts from a normal curve with a mean of 0 and a standard deviation of 1. `withPrior` makes a copy that starts
from another curve, or from a mix of several. Only the first two methods use it.

```ts
import { AbilityPrior } from '@axiotypic/item-response'

const older = bank.withPrior(AbilityPrior.normal(0.8, 0.6))
older.scorePerson(['milk', 'jump', 'think'], [1, 1, 0]).value // 0.78, with an error of 0.49

// 300 people in one group and 200 in another
const both = bank.withPrior(AbilityPrior.mixture([300, 200], [-0.4, 0.8], [0.9, 0.6]))
```

Two people with the same answers get different scores from different priors. Use one prior for everyone you compare.

## See where a test measures well

Information says how much the items tell about a person at each ability. One over its square root is about the error of
a score without a prior, for someone who answers every item.

```ts
bank.information(0) // 3.45, so an error of about 0.54
bank.information(2) // 1.32, so an error of about 0.87
```

Each of `bank.items` also has `probability` and `information`.

## Read a bank that .NET saved

`readItemBank` reads the bytes of a file that `ItemBank.Save` wrote, with its prior. That can be a prior with an
estimated shape, which you can't create here.

```ts
import { readItemBank } from '@axiotypic/item-response'

const response = await fetch('/words.bank')
const saved = readItemBank(new Uint8Array(await response.arrayBuffer()))
```

It checks the file layout, hash and item values. If something is wrong, it throws an `ItemBankFormatError`. The message
starts with a word such as `Damaged` or `UnknownVersion`. The hash finds accidental damage.
It doesn't show who wrote the file. The
[rules for saved
files](https://github.com/axiotypic/axiotypic-dotnet/blob/main/docs/saved-files.md#the-fields-of-an-item-bank) list the
fields.

## Limits

| Value | Limits |
| --- | --- |
| Discrimination in the bank, and the standard deviation of ability in a Rasch list | 0.001 to 100 |
| Difficulty in the bank, and the mean of a prior | −1,000 to 1,000 |
| Standard deviation of a prior | 0.01 to 10 |

A value outside its limits throws a `RangeError`. So does a list that is too short, a repeated name or an item that
isn't in the bank. The message gives the position and never the value or the name. A negative discrimination usually
means that the answers were coded the wrong way round.

## Accuracy

The tests compare all four scores with values that mpmath calculated to 30 digits, within 1e-9, and with the R package
catR, within 1e-8. They compare scores from an estimated shape with SciPy, within 1e-7. In a
[separate comparison of 12,000 random banks](https://github.com/axiotypic/axiotypic-typescript/pull/50), no score or
error differed from that of .NET by more than 1e-12. For errors this is the relative difference.

On a desktop computer, the default score takes about 0.01 ms for 8 items and 0.4 ms for 680.

## Size

After minification and gzip, `ItemBank` and `AbilityPrior` add about 5 KB to an app. `readItemBank` adds about 4 KB more.

## Differences from .NET

- **One person at a time.** `scorePerson` is the only way to score. There is no table of answers or of scores.
- **No fits, checks or simulation.** The .NET library can estimate the values of items, check them and simulate people.
- **Saved files.** This package reads a bank but doesn't write one. It doesn't read a saved fit. It reads a file in
  memory, so it has no setting for the largest size. The header can list arrays in any order. .NET requires the
  order of the arrays in the file.
- **Errors.** A message gives the position of an item and not its name.
