# @axiotypic/statistics

Summarizes readings, fits a straight line to them, and calculates with the normal, Student t, beta and gamma distributions.
The results are those of [Axiotypic.Statistics](https://github.com/axiotypic/axiotypic-dotnet), the .NET library, and match
it closely. The package has no dependencies.

```ts
import { fitLine, getQuantile, summarize } from '@axiotypic/statistics'

const times = [31, 24, 45, 28, 39, 26]
summarize(times) // A mean of 32.2, a standard deviation of 8.18, a median of 29.5, and more
getQuantile(times, 0.9) // 42

const days = [0, 30, 61, 91, 122, 152]
const scores = [41, 45, 44, 50, 49, 55]
const line = fitLine(days, scores)
line.slope // 0.0824 a day
line.getSlopeInterval() // From 0.0401 to 0.125, at 95%
```

## Summaries

`summarize` gives these for a sample, and `getQuantile` gives any other quantile:

| Property | What it is |
| --- | --- |
| `count` | The number of values, which includes the missing ones |
| `mean` | The sum over the count |
| `variance`, `standardDeviation` | Those of a sample, which divide by one less than the count |
| `minimum`, `maximum` | The smallest and the largest value |
| `lowerQuartile`, `median`, `upperQuartile` | The quantiles at 0.25, 0.5 and 0.75 |

A quantile between two values is on the straight line from one to the other. This is the default in .NET, NumPy and R.

## Trends

`fitLine` fits `y = intercept + slope x` by least squares. It gives the `slope` and the `intercept`, the standard error
of each, the `residualStandardDeviation` and the `degreesOfFreedom`. `getSlopeInterval` and `getInterceptInterval` give
confidence intervals, at 95% if you give no level.

The intervals are right only if each reading varies around the line on its own, by a similar amount, and about as a
normal distribution does. In simulations of 10,000 sets of readings like that, 95% of the intervals held the true slope.

### Don't fit a line to a running total

A running total, such as the number of books that someone has read so far, contains every total before it. The readings
don't vary on their own, so the line looks far more certain than it is. Use the new count in each period instead:

```ts
import { StudentTDistribution, summarize } from '@axiotypic/statistics'

const totals = [120, 131, 138, 149, 155, 167] // At the end of each month
const gains = totals.slice(1).map((total, i) => total - totals[i]!) // 11, 7, 11, 6, 12
const { count, mean, standardDeviation } = summarize(gains) // A mean of 9.4 a month

const error = standardDeviation / Math.sqrt(count)
new StudentTDistribution(count - 1, mean, error).getInterval(0.95) // From 6.0 to 12.8
```

This needs periods of the same length, and at least two new counts that are different.

In a simulation with a constant true rate, this is how often each 95% interval held it:

| New counts | Mean of the new counts | Line through the running total |
| --- | --- | --- |
| 6 months, 1 a month | 93% | 62% |
| 24 months, 1 a month | 94% | 26% |
| 6 months, 8 a month | 95% | 63% |
| 12 months, 8 a month | 95% | 40% |
| 24 months, 8 a month | 95% | 26% |

Each figure comes from 10,000 samples of counts from a Poisson distribution, and the tests repeat them.

### The first reading of a running total

The first total often includes what came before the recording began. The 120 books in the example took much longer than
a month to read. Use that total only as the place to start from, as the example does. Never count it as the gain of the
first month, and don't put a total of 0 before it.

## Missing values and short samples

A missing value is `null` or `NaN`. This package doesn't leave it out for you, because that can bias a result.

| Input | Result |
| --- | --- |
| A missing value | Everything but the `count` or the `degreesOfFreedom` is `NaN` |
| An infinite value | The variance and the standard deviation are `NaN`, and so is every number for a line but the `degreesOfFreedom` |
| No values | A `RangeError` |
| One value | `NaN` for the variance and the standard deviation |
| A line through fewer than two points | A `RangeError` |
| A line through two points | A slope and an intercept, with `NaN` for the standard errors and the intervals |
| A line where every `x` is the same | A `RangeError` |
| Different numbers of `x` and `y` | A `RangeError` |

To leave out missing values, filter them first. For a line, take out the whole point.

## Distributions

```ts
import { BetaDistribution, NormalDistribution, StudentTDistribution } from '@axiotypic/statistics'

const time = new NormalDistribution(50, 10)
time.probabilityBetween(40, 60) // 0.683
time.upperProbability(70) // 0.0228
time.quantile(0.95) // 66.4

// The critical value of a two-sided t-test at 5%, with 10 degrees of freedom
new StudentTDistribution(10).upperQuantile(0.025) // 2.23

// The share of successes after 7 in 10 trials, from a uniform prior
new BetaDistribution(8, 4).getInterval(0.95) // From 0.390 to 0.891
```

| Class | Parameters |
| --- | --- |
| `NormalDistribution` | The mean and the standard deviation, which are 0 and 1 if you give none |
| `StudentTDistribution` | The degrees of freedom, from 0.01 to 1e15, then a location and a scale, which are 0 and 1 if you give none |
| `BetaDistribution` | The two shapes, each from 0.005 to 5e14 |
| `GammaDistribution` | The shape, from 0.005 to 5e14, and the rate, which is 1 over the scale |

Each one has its `mean`, `variance`, `standardDeviation`, `minimum` and `maximum`, and these functions:

| Function | What it gives |
| --- | --- |
| `density`, `logDensity` | The density at a value, or its natural logarithm |
| `cumulativeProbability`, `upperProbability` | The probability of a value at or below another, or above it |
| `logCumulativeProbability`, `logUpperProbability` | The natural logarithm of each probability |
| `probabilityBetween` | The probability of a value between two others |
| `quantile`, `upperQuantile` | The value with a probability at or below it, or above it |
| `getInterval` | The range that holds a value with a probability, with the same probability on each side |

For a small probability above a value, use `upperProbability` and `upperQuantile`. `1 - cumulativeProbability(x)` loses
digits, and can be 0. Where a density or a probability is itself too small for a number, use its logarithm.

An argument of a distribution that is `NaN` gives `NaN`. A parameter, probability or level that isn't valid throws a
`RangeError`. The message never contains the value.

## Accuracy

Summaries and lines come from exact sums, and only the result is rounded. The tests compare them with the certified results
of [NIST](https://www.itl.nist.gov/div898/strd/), with SciPy, and with results recorded from .NET. In 68,000 random samples,
with values of every size, no error was larger than 1.5 times the rounding of a `number`. On a desktop computer, a line
through 1,000 points takes about 0.3 ms, and one through 100,000 points about 40 ms.

The tests compare each distribution with values that mpmath calculated with at least 50 digits, for probabilities from
1e-300, and with results recorded from .NET. They run in Node.js, Chromium, Firefox and WebKit.

In 7,000 random cases, with parameters over the whole of each range, no relative error was larger than this:

| Result | Probability of 1e-10 or more | Probability from 1e-300 |
| --- | --- | --- |
| Probability or density | 3e-14 | 1e-12 |
| Quantile | 3e-13 | 3e-13 |

For the normal distribution, none was larger than 1e-15. A quantile is least accurate where the probability hardly changes
with the value, such as with 0.01 degrees of freedom.

## Size

After minification and gzip, `summarize` alone adds 0.9 KB to an app, `StudentTDistribution` 4.2 KB, and `fitLine` 5.1 KB,
because its intervals need that distribution. The whole package adds 7.1 KB.

## Differences from .NET

- **Summaries.** `summarize` is `Describe`, with the variance and without the skewness and the kurtosis. Quantiles have
  only the default method.
- **Lines.** `fitLine` is `LinearRegression.Fit`. It has no p-value, correlation, one-sided interval or line through the
  origin.
- **Rounding.** .NET rounds as it adds, so its last digits can differ. Where values nearly cancel, more can: the mean of
  `1e16`, `1` and `-1e16` is 1/3 here and 0 in .NET.
- **Logarithms of probabilities.** .NET has none for these distributions.
- **Random values and fitting.** This package has no `Sample` or `FromInterval`.
