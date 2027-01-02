# @axiotypic/statistics

Summarizes readings, fits straight lines, estimates growth rates and plans t-tests. It also calculates with the
normal, Student t, noncentral t, beta and gamma distributions. The results closely match those of
[Axiotypic.Statistics](https://github.com/axiotypic/axiotypic-dotnet), the .NET library. The
package has no dependencies.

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
| `variance` | The sum of squared distances from the mean divided by one less than the count |
| `standardDeviation` | The square root of the variance |
| `minimum`, `maximum` | The smallest and the largest value |
| `lowerQuartile`, `median`, `upperQuartile` | The quantiles at 0.25, 0.5 and 0.75 |

A quantile between two values is on the straight line from one to the other. This is the default in .NET, NumPy and R.

## Trends

`fitLine` fits `y = intercept + slope x` by least squares. It gives the `slope` and the `intercept`, the standard error
of each, the `residualStandardDeviation` and the `degreesOfFreedom`. `getSlopeInterval` and `getInterceptInterval` give
confidence intervals, at 95% if you give no level.

The intervals are right only if each reading varies around the line on its own, by a similar amount, and about as a
normal distribution does. In simulations of 10,000 sets of readings like that, 95% of the intervals held the true slope.
For a running total, use the [growth rate](#growth-of-a-running-total) instead.

## Growth of a running total

`estimateGrowthRate` estimates how fast a running total grows, such as the number of words that a child knows. Give it
the gain between each reading and the one before, and the time between them:

```ts
import { estimateGrowthRate } from '@axiotypic/statistics'

const months = [0, 1, 2.5, 3, 5, 6, 7.5]
const words = [120, 124, 135, 137, 150, 158, 163]
const gains = words.slice(1).map((total, i) => total - words[i]!) // 4, 11, 2, 13, 8, 5
const times = months.slice(1).map((month, i) => month - months[i]!) // 1, 1.5, 0.5, 2, 1, 1.5

const growth = estimateGrowthRate(gains, times)
growth.rate // 5.7 new words a month
growth.getInterval() // From 3.5 to 8.0, at 95%
```

The `rate` is the sum of the gains over the sum of the times. It is an average over the whole period, so it doesn't show
whether the growth speeds up or slows down. The result also has the `standardError`, the `dispersion` and the
`degreesOfFreedom`.

### The first reading of a running total

The first total often includes what came before the recording began. The child in the example knew 120 words before the
first reading. Use that total only as the place to start from, as the example does. Never count it as a gain, and don't
put a total of 0 before it.

### Don't fit a line to a running total

A running total contains every total before it. The readings don't vary on their own, so a line looks far more certain
than it is, and more readings make it worse. In a simulation with a constant true rate, this is how often each 95%
interval held it:

| Gains | Variance of a gain | `estimateGrowthRate` | Line through the running total |
| --- | --- | --- | --- |
| 6 | Its mean | 99% | 63% |
| 12 | Its mean | 98% | 39% |
| 24 | Its mean | 97% | 27% |
| 6 | Three times its mean | 94% | 61% |
| 12 | Three times its mean | 94% | 39% |
| 24 | Three times its mean | 94% | 26% |

The rate is six a month, and the readings are half a month to two months apart. These figures are from the .NET library,
and the tests here repeat them with 10,000 samples each.

### What the interval allows for

The interval is right only if the gains are independent, the true rate stays the same, and the variance of a gain is a
fixed multiple of its mean. The `dispersion` is the estimate of that multiple. It is 1 for counts from a Poisson
distribution. A few gains can look steadier than that by chance, so it is never less than 1.

**The interval is approximate, and it misses the true rate too often if the gains add up to only a few.** It is then
mostly too low. With steady gains that add up to about 3, a 95% interval held the true rate in 85–89% of samples. With
uneven gains that add up to about 15, it held it in 88%.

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
| Different numbers of `x` and `y`, or of gains and times | A `RangeError` |
| A growth rate with fewer than two gains | A `RangeError` |
| A growth rate where every gain is 0 | A rate of 0, with `NaN` for everything but the `degreesOfFreedom` |
| A gain that is missing, negative, above `Number.MAX_SAFE_INTEGER` or not a whole number | A `RangeError` |
| A time that is missing, infinite, negative or 0 | A `RangeError` |

To leave out missing values, filter them first. For a line, take out the whole point. For a growth rate, take out the
reading before you work out the gains, so that the next gain covers the longer time. If a total can fall,
`estimateGrowthRate` doesn't suit it, and leaving out the falls would make the rate too high.

## Plan a t-test

Suppose scores in two groups have a standard deviation of 10 points. A gain of 5 points would matter.
How many people does each group need for an 80% chance of detecting that gain?

```ts
import { PlannedTTest } from '@axiotypic/statistics'

const plan = PlannedTTest.twoSample(10, 'Greater', 0.025)
plan.getPower(63, 5) // 0.7952
plan.getPower(64, 5) // 0.8015
plan.findSize(0.8, 5).size // 64 per group, 128 in total
plan.findEffect(64, 0.8) // 4.991 points
```

Choose the effect and standard deviation before the study. The calculations assume independent observations
from normal populations. For pairs, these assumptions apply to the differences within pairs.

| Method | Standard deviation to give | What size counts |
| --- | --- | --- |
| `PlannedTTest.oneSample` | Of the values compared with a fixed reference | Observations |
| `PlannedTTest.paired` | Of the differences within pairs | Pairs |
| `PlannedTTest.twoSample` | The same in both groups | Observations in each of two equal groups |

The second argument selects the direction. `'Greater'` looks for a positive difference, `'Less'` a negative
difference and `'TwoSided'` either sign. For two groups the difference is the first mean minus the second.
The third argument is the significance level, the chance of a significant result when the true difference
is zero. The defaults are `'TwoSided'` and `0.05`.

`getPower(size, effect)` gives the probability of a significant result. `getResult(size, effect)` also gives
the standard error, degrees of freedom and two measures of error among significant results. For example,
with 20 people per group, a true difference of 2 points and a two-sided test at 5%:

```ts
const result = PlannedTTest.twoSample(10).getResult(20, 2)
result.power // 0.0946
result.wrongSignRate // 0.0527, about 1 in 19 significant estimates has the wrong sign
result.exaggeration // 3.77, the average absolute significant estimate is about 7.54 points
```

Both error measures are `NaN` when the true effect is zero.

`findEffect(size, target)` gives the smallest detectable effect in the original units. It returns a negative
value for `'Less'` and a positive value otherwise. `findSize(target, effect, largestSize)` searches up to
`largestSize`, which defaults to 1,000,000. Check the result's `status` before using its `size`.

| Status | Size | Probability |
| --- | --- | --- |
| `Found` | First whole size that reaches the target | Power at that size |
| `LargestSizeTooSmall` | `null`. A larger study could reach the target. | Power at the search limit |
| `OutOfReach` | `null`. The effect is zero or points the wrong way for a one-sided test. | Power at the search limit |

The standard deviation must be positive and finite. The effect must be finite. Sizes are whole numbers from
2 to 2,147,483,647. The level must be at least `1e-12` and below 0.5. Target power must be above the level
and below 1. Invalid arguments throw a `RangeError`.

### When the effect is uncertain

The calculation above assumes the true gain is 5 points. Suppose instead that plausible gains follow a
normal distribution with a mean of 5 points and a standard deviation of 3 points. The 3 describes uncertainty
about the true gain. Scores within each group still have a standard deviation of 10.

**Assurance** is the chance that the gain is real and the test finds it. The calculation averages power
over the possible gains and counts a true loss as a failure, even if the test reports a significant gain.

```ts
import { NormalDistribution, PlannedTTest } from '@axiotypic/statistics'

const plan = PlannedTTest.twoSample(10, 'Greater', 0.025)
const gains = new NormalDistribution(5, 3)
plan.getProbabilityOfSuccess(64, gains) // 0.6669
plan.getProbabilityOfSuccess(147, gains) // 0.7994
plan.findSize(0.8, gains).size // 148 per group, 296 in total
plan.findSize(0.8, gains, 147).status // 'LargestSizeTooSmall'
plan.findSize(0.98, gains).status // 'OutOfReach'
```

The chance of a positive gain is 95.221%. This is the `ceiling` for assurance. A larger search can find
the size needed for 80%, but no study can reach 98%. Target assurance must be above 0 and below 1.

Use `getProbabilityOfSuccess(size, effects, relevant)` or `findSize(target, effects, largestSize, relevant)`
to count only effects beyond a threshold. For example, pass `1` to count true gains above one point.
The threshold defaults to zero. It must be finite and nonnegative for `'Greater'` or nonpositive for `'Less'`.
The search reports assurance at the selected size or, if there is none, at the search limit.

A two-sided test counts either direction for power. To count only gains for assurance, use a separate
`'Greater'` plan at half the level, as above for a two-sided test at 0.05. Asking a `'TwoSided'` plan for
assurance throws a `RangeError`.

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
| `NoncentralStudentTDistribution` | The degrees of freedom, from 0.01 to 1e15, and the noncentrality, from -1e15 to 1e15 |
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

Distribution methods return `NaN` for an argument of `NaN`, except that `getInterval` requires a level strictly
between 0 and 1. Invalid parameters, probabilities or levels throw a `RangeError`. The message never contains the value.

### Power of a t-test

Power is the chance that a test detects a difference of a given size. Suppose two groups have 64 people each.
The true difference in their means is half a population standard deviation. The standard error of the difference
is `√(2 / 64)` in the same units. Dividing the difference by this standard error gives the noncentrality.

```ts
import { NoncentralStudentTDistribution, StudentTDistribution } from '@axiotypic/statistics'

const degrees = 64 + 64 - 2
const cutoff = new StudentTDistribution(degrees).upperQuantile(0.025)
const t = new NoncentralStudentTDistribution(degrees, 0.5 / Math.sqrt(2 / 64))
const power = t.upperProbability(cutoff) + t.cumulativeProbability(-cutoff) // About 0.8015
```

The two-sided test puts half of its 5% level in each tail. The central t gives the cutoff under no difference.
The noncentral t gives the chance of crossing it in either direction when the difference is real. Both account
for the fact that the test estimates the standard deviation from the samples.

## Accuracy

Summaries and lines use exact sums and products and round the results to the nearest `number`. Growth rates use exact
totals and keep 128 extra bits in the sum for dispersion. The ends of a confidence interval also depend on the t
distribution, with the errors below. The tests compare summaries and lines with
the certified results of [NIST](https://www.itl.nist.gov/div898/strd/), with SciPy, and with results recorded from .NET.
They compare growth rates with the `quasipoisson` family of `glm` in R.

On a desktop computer, a line through 1,000 points takes about 0.3 ms, and one through 100,000 points about 40 ms.
A growth rate takes about twice as long.

The tests run in Node.js, Chromium, Firefox and WebKit. For the noncentral t they use
[reference values][noncentral] from the .NET repository. The tests compare both tails at 630 points, down to a
probability of `4.6e-286`. The noncentrality in these cases ranges from -300 to 10 million. A large value can cost
digits when the test statistic is close to it.

[noncentral]: https://github.com/axiotypic/axiotypic-dotnet/blob/f3b15824ac9f51049fdee57c57fc55aed99a697f69abec79599bc099a353cfea/numerics/test/Axiotypic.Numerics.Tests/ReferenceValues/noncentral_t.py

For the other distributions, the tests compare results with values that mpmath calculated with at least 50 digits,
for probabilities from 1e-300, and with results recorded from .NET.

In 7,000 random cases, with parameters over the whole of each range, no relative error was larger than this:

| Result | Probability of 1e-10 or more | Probability from 1e-300 |
| --- | --- | --- |
| Probability or density | 3e-14 | 1e-12 |
| Quantile | 3e-13 | 3e-13 |

For the normal distribution, none was larger than 1e-15. A quantile is least accurate where the probability hardly
changes with the value, such as with 0.01 degrees of freedom. The search for a positive quantile stops at
`2 ** -1022`, so a smaller beta or gamma quantile can give 0.

## Size

After minification with Vite and compression with gzip, `summarize` alone takes about 1.1 KB, `StudentTDistribution`
4.3 KB and `NoncentralStudentTDistribution` 5.8 KB. Each of `fitLine` and `estimateGrowthRate` takes 5.3 KB because
its intervals need the central t distribution. `PlannedTTest` takes 9.4 KB. The whole package takes 11.6 KB.

## Differences from .NET

- **Summaries.** `summarize` is `Describe`, with the variance and without the skewness and the kurtosis. Quantiles have
  only the default method.
- **Lines.** `fitLine` is `LinearRegression.Fit`. It has no p-value, correlation, one-sided interval or line through the
  origin.
- **Growth rates.** `estimateGrowthRate` is `GrowthRate.Estimate`. If the standard error is too large for a number, the
  upper end of the interval is `Infinity`, but .NET can give a finite one.
- **Planned t-tests.** The .NET library also plans for interval widths and a known standard error.
- **Rounding.** .NET rounds as it adds, so its last digits can differ. Where values nearly cancel, more can: the mean of
  `1e16`, `1` and `-1e16` is 1/3 here and 0 in .NET.
- **Logarithms of probabilities.** .NET has none for these distributions.
- **Random values and fitting.** This package has no `Sample` or `FromInterval`.
